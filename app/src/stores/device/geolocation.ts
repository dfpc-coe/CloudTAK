import { Geolocation } from '@capacitor/geolocation';
import type { Position } from '@capacitor/geolocation';
import { BackgroundGeolocation } from '@capgo/background-geolocation';
import type {
    CallbackError as BackgroundGeolocationError,
    Location as BackgroundLocation,
    LocationLogEntry
} from '@capgo/background-geolocation';
import { isNativePlatform } from '../../utils/capacitor.ts';
import { PermissionQuery, normalizePermissionState } from './shared.ts';
import type { BrowserPermissionState, DevicePermissionContext } from './types.ts';

/**
 * When set, the native layer POSTs each fix to `url` directly, independent of
 * the WebView - iOS suspends the WebContent process in the background, so
 * bridge-delivered fixes stop flowing while native delivery keeps working.
 */
export type NativeDeliveryOptions = {
    url: string;
    headers?: Record<string, string>;
    /** Minimum ms between native POSTs (and the Android update interval). */
    minIntervalMs?: number;
};

export class GeolocationPermission {
    constructor(private readonly context: DevicePermissionContext) {}

    private watchActive = false;
    private watchGeneration = 0;
    private lastLocationTimestamp = 0;
    private locationCallback: ((position: Position) => void) | null = null;
    private nativeDelivery?: NativeDeliveryOptions;
    private restartTimer: ReturnType<typeof setTimeout> | null = null;
    private restartAttempts = 0;
    private starting: Promise<void> | null = null;
    private draining: Promise<number> | null = null;

    private static readonly RESTART_BASE_MS = 2000;
    private static readonly RESTART_MAX_MS = 60000;

    // The background watcher only emits fixes newer than its own start time,
    // so the first position can take seconds to arrive. A one-shot fix seeds
    // the initial position instead.
    private static readonly SEED_TIMEOUT_MS = 10000;
    private static readonly SEED_MAX_AGE_MS = 30000;

    private static readonly LOG_PAGE_SIZE = 1000;

    static supportsLocationRequests(): boolean {
        return isNativePlatform() || (typeof navigator !== 'undefined' && 'geolocation' in navigator);
    }

    async refreshStatus(): Promise<void> {
        if (isNativePlatform()) {
            try {
                const status = await Geolocation.checkPermissions();
                this.context.setPermissionStatus('location', normalizePermissionState(status.location ?? status.coarseLocation));
            } catch (err) {
                console.warn('Failed to query native geolocation permission status', err);
                this.context.setPermissionStatus('location', 'unknown');
            }
            await this.refreshBackgroundStatus();
            return;
        }

        this.context.setPermissionStatus('backgroundLocation', 'unsupported');

        if (!GeolocationPermission.supportsLocationRequests()) {
            this.context.setPermissionStatus('location', 'unsupported');
            return;
        }

        const status = await PermissionQuery.queryPermissionStatus('geolocation', 'Failed to query geolocation permission status');
        this.context.setPermissionStatus('location', status ? status.state : 'unknown');
    }

    // Only the background plugin distinguishes iOS "Always" from
    // "While Using App" - @capacitor/geolocation reports both as granted.
    private async refreshBackgroundStatus(): Promise<void> {
        try {
            const status = await BackgroundGeolocation.checkPermissions();
            let state: BrowserPermissionState;
            if (status.backgroundLocation === 'when_in_use') {
                state = 'when_in_use';
            } else if (status.backgroundLocation === 'always') {
                state = 'granted';
            } else {
                state = normalizePermissionState(status.backgroundLocation);
            }
            this.context.setPermissionStatus('backgroundLocation', state);
        } catch (err) {
            console.warn('Failed to query background location permission status', err);
            this.context.setPermissionStatus('backgroundLocation', 'unknown');
        }
    }

    // The only place location permission is prompted for - nothing on the
    // boot path may trigger a system dialog.
    async request(onGranted?: () => void): Promise<void> {
        if (isNativePlatform()) {
            let granted = false;
            try {
                const status = await Geolocation.requestPermissions();
                const state = normalizePermissionState(status.location ?? status.coarseLocation);
                this.context.setPermissionStatus('location', state);
                granted = state === 'granted';
            } catch (err) {
                console.warn('Failed to request native geolocation permission', err);
            } finally {
                await this.refreshStatus();
            }

            if (!granted) return;
            onGranted?.();
            return;
        }

        if (!GeolocationPermission.supportsLocationRequests()) {
            this.context.setPermissionStatus('location', 'unsupported');
            return;
        }

        try {
            await Geolocation.getCurrentPosition({ enableHighAccuracy: true, timeout: 10000, maximumAge: 0 });
            await this.refreshStatus();
            // Browsers without the Permissions API cannot report state, but a
            // successful fix proves the grant.
            if (this.context.permissions.location === 'unknown') {
                this.context.setPermissionStatus('location', 'granted');
            }
            onGranted?.();
        } catch (err) {
            await this.refreshStatus();
            throw err;
        }
    }

    // Only called after the foreground grant and its own disclosure: iOS
    // ignores the Always escalation while the foreground prompt is pending,
    // and Play requires a disclosure immediately before the background request.
    async requestBackground(): Promise<void> {
        if (!isNativePlatform()) return;
        if (this.context.permissions.location !== 'granted') return;

        try {
            await BackgroundGeolocation.requestPermissions({ permissions: ['backgroundLocation'] });
        } catch (err) {
            console.warn('Failed to request background location permission', err);
        } finally {
            await this.refreshStatus();
        }
    }

    canStartWatch(): boolean {
        return ['granted', 'when_in_use'].includes(this.context.permissions.location);
    }

    async initializeSubscription(onGranted?: () => void): Promise<void> {
        if (isNativePlatform()) {
            await this.refreshStatus();
            return;
        }

        if (!('geolocation' in navigator)) {
            console.error('Browser does not appear to support Geolocation');
            this.context.setPermissionStatus('location', 'unsupported');
            return;
        }

        const status = await PermissionQuery.queryPermissionStatus('geolocation', 'Failed to subscribe to geolocation permission changes');
        if (status) {
            this.context.setPermissionStatus('location', status.state);
            status.onchange = () => {
                this.context.setPermissionStatus('location', status.state);
                if (status.state === 'granted') onGranted?.();
            };
        }
    }

    async startWatch(onLocation: (position: Position) => void, native?: NativeDeliveryOptions): Promise<void> {
        if (!GeolocationPermission.supportsLocationRequests()) return;
        if (!this.canStartWatch()) {
            console.warn('Location watch not started: permission has not been granted');
            return;
        }
        if (this.starting) return this.starting;

        this.starting = this.doStartWatch(onLocation, native).finally(() => {
            this.starting = null;
        });
        return this.starting;
    }

    private async doStartWatch(onLocation: (position: Position) => void, native?: NativeDeliveryOptions): Promise<void> {
        await this.stopWatch();

        this.locationCallback = onLocation;
        this.nativeDelivery = native;
        this.lastLocationTimestamp = 0;
        const generation = ++this.watchGeneration;

        const handler = (position: Position | null, err?: unknown) => {
            if (generation !== this.watchGeneration || !this.locationCallback) return;
            if (err) {
                // Errors arrive through the watcher callback rather than as a
                // rejected start(), so a watcher that failed to start (e.g.
                // ALREADY_STARTED after a WebView reload) would otherwise stay
                // silently dead
                console.error('Location Error', err);
                this.scheduleRestart();
                return;
            }
            if (!position) return;
            // The seeded fix can resolve after a watcher fix has landed
            if (position.timestamp < this.lastLocationTimestamp) return;
            this.lastLocationTimestamp = position.timestamp;
            this.restartAttempts = 0;
            this.locationCallback(position);
        };

        try {
            // Single watcher on every platform: on native the plugin delivers
            // foreground fixes too, and on web it falls back to
            // navigator.geolocation.watchPosition.
            await this.startBackgroundWatch(handler, native);

            void this.seedImmediateFix(handler, generation);
        } catch (err) {
            console.error('Failed to start location watch', err);
        }
    }

    // Started alongside the watcher, not awaited: the watcher must not wait on a
    // fix that can take seconds or never arrive.
    private async seedImmediateFix(
        handler: (position: Position | null, err?: unknown) => void,
        generation: number
    ): Promise<void> {
        if (!this.canStartWatch()) return;

        try {
            const position = await Geolocation.getCurrentPosition({
                enableHighAccuracy: true,
                timeout: GeolocationPermission.SEED_TIMEOUT_MS,
                maximumAge: GeolocationPermission.SEED_MAX_AGE_MS
            });

            if (generation !== this.watchGeneration) return;
            handler(position);
        } catch (err) {
            console.warn('No immediate GPS fix available, waiting on location watch', err);
        }
    }

    private scheduleRestart(): void {
        if (this.restartTimer) return;
        if (!this.canStartWatch()) return;

        const delay = Math.min(
            GeolocationPermission.RESTART_BASE_MS * 2 ** this.restartAttempts,
            GeolocationPermission.RESTART_MAX_MS
        );
        this.restartAttempts++;

        this.restartTimer = setTimeout(() => {
            this.restartTimer = null;
            const callback = this.locationCallback;
            if (!callback) return;
            void this.startWatch(callback, this.nativeDelivery);
        }, delay);
    }

    async stopWatch(): Promise<void> {
        this.watchGeneration++;

        if (this.restartTimer) {
            clearTimeout(this.restartTimer);
            this.restartTimer = null;
        }

        // Always stop natively, not just when this JS context started the
        // watcher: the plugin instance outlives WebView reloads, and a
        // watcher orphaned by one rejects the next start() as ALREADY_STARTED
        this.watchActive = false;
        try {
            await BackgroundGeolocation.stop();
        } catch (err) {
            console.warn('Failed to clear location watch', err);
        }

        this.locationCallback = null;
    }

    private async startBackgroundWatch(
        handler: (position: Position | null, err?: unknown) => void,
        native?: NativeDeliveryOptions
    ): Promise<void> {
        await BackgroundGeolocation.start({
            backgroundTitle: 'CloudTAK GPS active',
            backgroundMessage: 'CloudTAK is sharing your location.',
            requestPermissions: false,
            // Reject fixes cached from before the watcher started - stale
            // positions are seeded explicitly by seedImmediateFix() instead,
            // which bounds their age.
            stale: false,
            // A distance filter would suppress fixes while stationary, staling
            // the user out on the TAK server - rely on minIntervalMs for rate
            // limiting instead so parked devices still emit heartbeats.
            distanceFilter: 0,
            // Native code also appends every fix to an on-device log, so the
            // track walked while the WebView was suspended can be copied into
            // IndexedDB by drainLocationLog() once the app is foregrounded.
            locationLog: isNativePlatform(),
            ...(native ? {
                url: native.url,
                headers: native.headers,
                minIntervalMs: native.minIntervalMs
            } : {})
        }, (location?: BackgroundLocation, err?: BackgroundGeolocationError) => {
            handler(location ? GeolocationPermission.backgroundLocationToPosition(location) : null, err);
        });
        this.watchActive = true;
    }

    /**
     * Point native POST delivery at a rotated auth token. Best-effort: the
     * watch restarts with fresh headers on the next app boot regardless.
     */
    static async updateNativeHeaders(headers: Record<string, string>): Promise<void> {
        if (!isNativePlatform()) return;
        try {
            await BackgroundGeolocation.updateHeaders({ headers });
        } catch (err) {
            console.warn('Failed to update native location delivery headers', err);
        }
    }

    /**
     * Hand every fix in the native location log to `sink`, oldest first, and
     * remove each page from the log once the sink has accepted it. A page
     * whose sink rejects stays in the log for the next drain, so the sink
     * must tolerate seeing a fix twice.
     *
     * @returns the number of fixes handed to the sink
     */
    async drainLocationLog(sink: (positions: Position[]) => Promise<void>): Promise<number> {
        if (!isNativePlatform()) return 0;
        if (this.draining) return this.draining;

        this.draining = this.doDrainLocationLog(sink).finally(() => {
            this.draining = null;
        });
        return this.draining;
    }

    private async doDrainLocationLog(sink: (positions: Position[]) => Promise<void>): Promise<number> {
        const limit = GeolocationPermission.LOG_PAGE_SIZE;
        let drained = 0;
        let afterId: number | undefined;

        for (;;) {
            const { entries } = await BackgroundGeolocation.getLocationLog({
                limit,
                ...(afterId !== undefined ? { afterId } : {})
            });
            if (!entries.length) break;

            const upToId = entries[entries.length - 1].id;

            // A point in time needs a time - the log cannot supply one later
            const positions = entries
                .filter((entry: LocationLogEntry) => typeof entry.time === 'number')
                .map((entry: LocationLogEntry) => GeolocationPermission.backgroundLocationToPosition(entry));

            if (positions.length) await sink(positions);
            await BackgroundGeolocation.clearLocationLog({ upToId });

            drained += positions.length;
            afterId = upToId;

            if (entries.length < limit) break;
        }

        return drained;
    }

    async openNativeSettings(): Promise<void> {
        await BackgroundGeolocation.openSettings();
    }

    private static backgroundLocationToPosition(location: BackgroundLocation): Position {
        return {
            timestamp: location.time ?? Date.now(),
            coords: {
                latitude: location.latitude,
                longitude: location.longitude,
                accuracy: location.accuracy,
                altitude: location.altitude,
                altitudeAccuracy: location.altitudeAccuracy,
                speed: location.speed,
                heading: location.bearing,
                magneticHeading: null,
                trueHeading: location.bearing,
                headingAccuracy: null,
                course: location.bearing
            }
        };
    }
}

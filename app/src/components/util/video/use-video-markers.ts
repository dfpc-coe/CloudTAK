/**
 * The map's markers in a video's picture: follows the feed's telemetry and asks
 * the database which points the camera sees
 */
import { ref, shallowRef, onUnmounted } from 'vue';
import { camera } from './camera.ts';
import type { Telemetry } from './klv.ts';
import type { ViewedPoint } from './marker-layout.ts';
import { useMapStore } from '../../../stores/map.ts';
import OverlayManager from '../../../base/overlay.ts';
import { FeatureVisibility, GENERAL_SOURCE_ID } from '../../../stores/modules/feature-visibility.ts';

/** A feed quiet for this long no longer says what the camera sees */
const TELEMETRY_STALE_MS = 10000;
/** Markers move even while the camera does not */
const REFRESH_MS = 500;
/** Never hold telemetry back longer than this to match the delay of the video */
const MAX_DELAY_MS = 2000;

/** True if the marker, or a folder it is in, has been hidden from the map */
function isHidden(point: ViewedPoint, source: string): boolean {
    if (FeatureVisibility.isFeatureHidden(point.id)) return true;
    const parts = point.path.split('/').filter(Boolean);
    return parts.some((_, i) => FeatureVisibility.isPathHidden(source, `/${parts.slice(0, i + 1).join('/')}/`));
}

export function useVideoMarkers(video: () => HTMLVideoElement | undefined) {
    const mapStore = useMapStore();

    /** The feed says enough to place markers */
    const available = ref(false);
    const shown = ref(false);
    const points = shallowRef<ViewedPoint[]>([]);

    let telemetry: Telemetry | undefined;
    let stale: ReturnType<typeof setTimeout> | undefined;
    let refresher: ReturnType<typeof setInterval> | undefined;
    let pending = new Set<ReturnType<typeof setTimeout>>();
    let delay = 0;
    let measuring = false;
    let asking = false;

    function aspect(): number | undefined {
        const element = video();
        return element?.videoWidth ? element.videoWidth / element.videoHeight : undefined;
    }

    /** How long a frame takes from arriving to being shown, where the browser tells */
    function measureDelay(): void {
        const element = video();
        if (!shown.value || !element?.requestVideoFrameCallback) {
            measuring = false;
            return;
        }
        measuring = true;
        element.requestVideoFrameCallback((_now, frame) => {
            if (frame.receiveTime !== undefined) {
                const latest = Math.min(Math.max(frame.expectedDisplayTime - frame.receiveTime, 0), MAX_DELAY_MS);
                delay = delay ? delay * 0.9 + latest * 0.1 : latest;
            }
            measureDelay();
        });
    }

    async function refresh(): Promise<void> {
        if (!shown.value || !telemetry || asking) return;
        asking = true;
        try {
            const overlays = OverlayManager.loaded.filter((o) => !o._destroyed && o.visible);
            const general = overlays.some((o) => String(o.id) === GENERAL_SOURCE_ID);
            const missions = new Map(overlays
                .filter((o) => o.mode === 'mission' && o.mode_id)
                .map((o) => [o.mode_id!, String(o.id)]));

            const seen = await mapStore.worker.db.inView(telemetry, aspect(), Array.from(missions.keys()));

            if (!shown.value || !telemetry) return;
            points.value = seen.filter((point) => {
                if (!point.mission) return general && !isHidden(point, GENERAL_SOURCE_ID);
                return !isHidden(point, missions.get(point.mission)!);
            });
        } catch (err) {
            console.warn('Failed to find the markers in view', err);
        } finally {
            asking = false;
        }
    }

    function apply(next: Telemetry): void {
        telemetry = next;
        available.value = true;
        void refresh();
    }

    function onTelemetry(next: Telemetry): void {
        if (!camera(next, aspect())) return;

        clearTimeout(stale);
        stale = setTimeout(clear, TELEMETRY_STALE_MS);
        if (shown.value && !measuring) measureDelay();

        // The video plays a little behind the telemetry that came with it
        if (!telemetry || !delay) {
            apply(next);
            return;
        }
        const timer = setTimeout(() => {
            pending.delete(timer);
            apply(next);
        }, delay);
        pending.add(timer);
    }

    function setShown(value: boolean): void {
        shown.value = value;
        clearInterval(refresher);
        points.value = [];
        if (!value) return;
        refresher = setInterval(() => void refresh(), REFRESH_MS);
        if (!measuring) measureDelay();
        void refresh();
    }

    /** The telemetry is gone. The viewer's choice to see markers stays */
    function clear(): void {
        clearTimeout(stale);
        for (const timer of pending) clearTimeout(timer);
        pending = new Set();
        telemetry = undefined;
        available.value = false;
        points.value = [];
    }

    onUnmounted(() => {
        setShown(false);
        clear();
    });

    return { available, shown, points, onTelemetry, setShown, clear };
}

import { FirebaseMessaging, Importance, Visibility } from '@capacitor-firebase/messaging';
import type { PluginListenerHandle } from '@capacitor/core';
import { isNativePlatform, isAndroidPlatform } from '../../utils/capacitor.ts';
import { PermissionQuery, normalizePermissionState } from './shared.ts';
import type { DevicePermissionContext } from './types.ts';

export type PushNotificationData = {
    /** In-app deep link path (e.g. `/cot/<uid>`) supplied by the server */
    url?: string;

    /** `routine` or `critical` - mirrors the server-side PagingPriority */
    priority?: string;
};

export type PushNotificationMessage = {
    title: string;
    body: string;
    data: PushNotificationData;
};

// Channel ids must match the `channel_id` values sent by the server
const ANDROID_CHANNELS = [{
    id: 'cloudtak_default',
    name: 'Notifications',
    description: 'Routine CloudTAK notifications',
    importance: Importance.Default,
    visibility: Visibility.Private,
    vibration: true,
}, {
    id: 'cloudtak_critical',
    name: 'Critical Alerts',
    description: 'Urgent CloudTAK alerts',
    importance: Importance.Max,
    visibility: Visibility.Public,
    vibration: true,
    lights: true,
}];

export class BrowserNotificationPermission {
    private static supportsNotifications(): boolean {
        return 'Notification' in window;
    }

    private messagingToken: string | null = null;
    private tokenListener: PluginListenerHandle | null = null;
    private actionListener: PluginListenerHandle | null = null;
    private receivedListener: PluginListenerHandle | null = null;
    private channelsCreated = false;
    private readonly tokenSubscribers = new Set<(token: string | null) => void>();
    private readonly actionSubscribers = new Set<(data: PushNotificationData) => void>();
    private readonly receivedSubscribers = new Set<(message: PushNotificationMessage) => void>();

    constructor(private readonly context: DevicePermissionContext) {}

    private setMessagingToken(token: string | null): void {
        this.messagingToken = token;
        for (const listener of this.tokenSubscribers) {
            try {
                listener(token);
            } catch (err) {
                console.warn('Push notification token subscriber failed', err);
            }
        }
    }

    /**
     * Subscribe to FCM token changes (initial registration and rotations).
     * Returns a function that removes the subscription.
     */
    onToken(listener: (token: string | null) => void): () => void {
        this.tokenSubscribers.add(listener);
        return () => {
            this.tokenSubscribers.delete(listener);
        };
    }

    /**
     * Subscribe to push notification taps; the listener receives the data payload.
     * Returns a function that removes the subscription.
     */
    onNotificationAction(listener: (data: PushNotificationData) => void): () => void {
        this.actionSubscribers.add(listener);
        return () => {
            this.actionSubscribers.delete(listener);
        };
    }

    private emitNotificationAction(data: PushNotificationData): void {
        for (const listener of this.actionSubscribers) {
            try {
                listener(data);
            } catch (err) {
                console.warn('Push notification action subscriber failed', err);
            }
        }
    }

    /**
     * Subscribe to push notifications delivered while the app is in the foreground,
     * where Android does not display them in the system tray.
     * Returns a function that removes the subscription.
     */
    onNotificationReceived(listener: (message: PushNotificationMessage) => void): () => void {
        this.receivedSubscribers.add(listener);
        return () => {
            this.receivedSubscribers.delete(listener);
        };
    }

    private emitNotificationReceived(message: PushNotificationMessage): void {
        for (const listener of this.receivedSubscribers) {
            try {
                listener(message);
            } catch (err) {
                console.warn('Push notification received subscriber failed', err);
            }
        }
    }

    private async createAndroidChannels(): Promise<void> {
        if (!isAndroidPlatform() || this.channelsCreated) return;

        for (const channel of ANDROID_CHANNELS) {
            await FirebaseMessaging.createChannel(channel);
        }

        this.channelsCreated = true;
    }

    async refreshStatus(): Promise<void> {
        if (isNativePlatform()) {
            await this.refreshNativeStatus();
            return;
        }

        if (!BrowserNotificationPermission.supportsNotifications()) {
            this.context.setPermissionStatus('notification', 'unsupported');
            return;
        }

        const status = await PermissionQuery.queryPermissionStatus('notifications', 'Failed to query notification permission status');
        if (status) {
            this.context.setPermissionStatus('notification', status.state);
            return;
        }

        this.context.setPermissionStatus('notification', normalizePermissionState(Notification.permission));
    }

    async request(): Promise<void> {
        if (isNativePlatform()) {
            try {
                const status = await FirebaseMessaging.requestPermissions();
                this.context.setPermissionStatus('notification', normalizePermissionState(status.receive));

                if (status.receive === 'granted') {
                    await this.refreshMessagingToken();
                }
            } finally {
                await this.refreshStatus();
            }

            return;
        }

        if (!BrowserNotificationPermission.supportsNotifications()) {
            this.context.setPermissionStatus('notification', 'unsupported');
            return;
        }

        try {
            const status = await Notification.requestPermission();
            this.context.setPermissionStatus('notification', normalizePermissionState(status));
        } finally {
            await this.refreshStatus();
        }
    }

    async initializeSubscription(): Promise<void> {
        if (isNativePlatform()) {
            await this.refreshStatus();
            await this.initializeNativeMessaging();
            return;
        }

        if (!BrowserNotificationPermission.supportsNotifications()) {
            console.error('Browser does not appear to support Notifications');
            this.context.setPermissionStatus('notification', 'unsupported');
            return;
        }

        const status = await PermissionQuery.queryPermissionStatus('notifications', 'Failed to subscribe to notification permission changes');
        if (status) {
            this.context.setPermissionStatus('notification', status.state);
            status.onchange = () => {
                this.context.setPermissionStatus('notification', status.state);
            };
        } else {
            await this.refreshStatus();
        }
    }

    getMessagingToken(): string | null {
        return this.messagingToken;
    }

    async refreshMessagingToken(): Promise<string | null> {
        if (!isNativePlatform()) {
            this.setMessagingToken(null);
            return null;
        }

        try {
            const support = await FirebaseMessaging.isSupported();
            if (!support.isSupported) {
                this.setMessagingToken(null);
                return null;
            }

            const status = await FirebaseMessaging.checkPermissions();
            if (status.receive !== 'granted') {
                this.setMessagingToken(null);
                return null;
            }

            const result = await FirebaseMessaging.getToken();
            this.setMessagingToken(result.token || null);
            return this.messagingToken;
        } catch (err) {
            console.warn('Failed to refresh native notification token', err);
            this.setMessagingToken(null);
            return null;
        }
    }

    async deleteMessagingToken(): Promise<void> {
        if (!isNativePlatform()) return;

        try {
            await FirebaseMessaging.deleteToken();
        } catch (err) {
            console.warn('Failed to delete native notification token', err);
        } finally {
            this.setMessagingToken(null);
        }
    }

    private async refreshNativeStatus(): Promise<void> {
        try {
            const support = await FirebaseMessaging.isSupported();
            if (!support.isSupported) {
                this.context.setPermissionStatus('notification', 'unsupported');
                return;
            }

            const status = await FirebaseMessaging.checkPermissions();
            this.context.setPermissionStatus('notification', normalizePermissionState(status.receive));
        } catch (err) {
            console.warn('Failed to query native notification permission status', err);
            this.context.setPermissionStatus('notification', 'unknown');
        }
    }

    private async initializeNativeMessaging(): Promise<void> {
        try {
            await this.createAndroidChannels();
        } catch (err) {
            console.warn('Failed to create native notification channels', err);
        }

        try {
            if (!this.tokenListener) {
                this.tokenListener = await FirebaseMessaging.addListener('tokenReceived', (event) => {
                    this.setMessagingToken(event.token);
                });
            }

            if (!this.actionListener) {
                this.actionListener = await FirebaseMessaging.addListener('notificationActionPerformed', (event) => {
                    this.emitNotificationAction((event.notification?.data || {}) as PushNotificationData);
                });
            }

            if (isAndroidPlatform() && !this.receivedListener) {
                this.receivedListener = await FirebaseMessaging.addListener('notificationReceived', (event) => {
                    this.emitNotificationReceived({
                        title: event.notification?.title || '',
                        body: event.notification?.body || '',
                        data: (event.notification?.data || {}) as PushNotificationData,
                    });
                });
            }

            if (this.context.permissions.notification === 'granted') {
                await this.refreshMessagingToken();
            }
        } catch (err) {
            console.warn('Failed to initialize native notification messaging', err);
        }
    }
}

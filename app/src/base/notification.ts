import { db, NotificationType } from '../database.ts'
import type { DBNotification } from '../database.ts';
import { v4 as randomUUID } from 'uuid';
import BaseInterface from './interface.ts';
import ProfileConfig from './profile.ts';
import type { Profile } from '../types.ts';

export { NotificationType };

export type NotificationProfileKey = Extract<keyof Profile, `notification_${string}`>;

export const NotificationProfileKeys: Record<NotificationType, NotificationProfileKey> = {
    [NotificationType.Contact]: 'notification_contact',
    [NotificationType.Import]: 'notification_import',
    [NotificationType.Alert]: 'notification_alert',
    [NotificationType.Medical]: 'notification_medical',
    [NotificationType.Mission]: 'notification_mission',
    [NotificationType.Chat]: 'notification_chat',
};

export default class TAKNotification extends BaseInterface {
    static readonly listCacheKey = 'notification';

    id: string;
    type: NotificationType;
    name: string;
    body: string;
    url: string;
    created: string;
    toast: boolean;
    read: boolean;

    constructor(
        id: string,
        type: NotificationType,
        name: string,
        body: string,
        url: string,
        opts?: {
            read?: boolean,
            toast?: boolean,
            created?: string
        }
    ) {
        super();

        this.id = id;
        this.type = type;
        this.name = name;
        this.body = body;
        this.url = url;
        this.created = opts?.created || new Date().toISOString();
        this.toast = opts?.toast || false;
        this.read = opts?.read || false;
    }

    /**
     * Return a Notification instance if one already exists in the local DB,
     */
    static async from(id: string): Promise<TAKNotification | null> {
        const exists = await db.notification.get(id);

        if (!exists) return null;

        return new TAKNotification(exists.id, exists.type, exists.name, exists.body, exists.url, exists);
    }

    private row(): DBNotification {
        return {
            id: this.id,
            type: this.type,
            name: this.name,
            body: this.body,
            url: this.url,
            created: this.created,
            toast: this.toast,
            read: this.read
        };
    }

    static async create(
        type: NotificationType,
        name: string,
        body: string,
        url: string,
        toast?: boolean
    ): Promise<TAKNotification | null> {
        if (!await TAKNotification.enabled(type)) return null;

        const notification = new TAKNotification(randomUUID(), type, name, body, url, { toast });

        await db.notification.add(notification.row());

        return notification;
    }

    /**
     * Whether the user's Profile allows notifications of the given type
     */
    static async enabled(type: NotificationType): Promise<boolean> {
        const config = await ProfileConfig.get(NotificationProfileKeys[type]);
        return config?.value !== false;
    }

    static async update(id: string, opts: {
        read?: boolean,
        toast?: boolean
    }): Promise<void> {
        const n = await TAKNotification.from(id);
        await n?.update(opts);
    }

    async update(opts: {
        read?: boolean
        toast?: boolean
    }): Promise<void> {
        await db.notification.put({
            ...this.row(),
            toast: opts.toast ?? this.toast,
            read: opts.read ?? this.read
        });
    }

    async popup(): Promise<void> {
        if ('Notification' in self && Notification && Notification.permission !== 'denied') {
            const n = new Notification(this.name, {
                body: this.body
            });

            n.onclick = (event) => {
                event.preventDefault(); // prevent the browser from focusing the Notification's tab
            };
        }
    }

    static async clear(): Promise<void> {
        await db.notification.clear();
    }

    static async delete(id: string): Promise<void> {
        await db.notification.delete(id);
    }

    async delete(): Promise<void> {
        await db.notification.delete(this.id);
    }

    static async existsByUrl(url: string): Promise<boolean> {
        const count = await db.notification.where('url').equals(url).count();
        return count > 0;
    }

    static async countByType(type: NotificationType): Promise<number> {
        return await db.notification.where('type').equals(type).count();
    }

    static async count(): Promise<number> {
        return await db.notification.count();
    }

    static async list(): Promise<DBNotification[]> {
        return await db.notification.toCollection().sortBy('created');
    }

    /**
     * Notifications are generated locally and have no server-side collection to
     * pull from - syncing only stamps the cache so hydrated() reports a value.
     */
    static async sync(): Promise<void> {
        await db.cache.put({
            key: this.listCacheKey,
            updated: Date.now()
        });
    }
}

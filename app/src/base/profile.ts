import { db, liveQuery } from '../database.ts'
import type { DBProfileConfig } from '../database.ts';
import { server } from '../std.ts';
import type { Profile } from '../types.ts';
import type { Subscription } from 'dexie';
import { coalesce, type BaseInterface_SyncOptions } from './interface.ts';

const SYNC_CACHE_KEY = 'profile';

export default class ProfileConfig<K extends keyof Profile = keyof Profile> {
    key: K;
    value: Profile[K];
    _sub?: Subscription;

    constructor(
        key: K,
        value: Profile[K],
    ) {
        this.key = key;
        this.value = value;
    }

    subscribe(): void {
        if (this._sub) return;

        this._sub = liveQuery(() => db.profile.get(this.key)).subscribe((entry) => {
            if (entry) this.value = entry.value as Profile[K];
        });
    }

    subscribed(): boolean {
        return !!this._sub;
    }

    destroy(): void {
        if (this._sub) {
            this._sub.unsubscribe();
        }
    }

    static async get<K extends keyof Profile>(key: K): Promise<ProfileConfig<K> | undefined> {
        const entry = await db.profile.get(key);
        if (!entry) return undefined;
        return new ProfileConfig<K>(entry.key as K, entry.value as Profile[K]);
    }

    static async fetch(): Promise<Profile> {
        const { data, error } = await server.GET('/api/profile', {});
        if (error || !data) throw new Error('Failed to fetch profile');
        return data as unknown as Profile;
    }

    async commit(value: Profile[K]): Promise<void> {
        await db.profile.put({
            key: this.key,
            value
        });

        await server.PATCH('/api/profile', {
            body: { [this.key]: value } as Record<string, unknown>
        });
    }

    static async delete(key: string): Promise<void> {
        await db.profile.delete(key);
    }

    static async sync(opts: BaseInterface_SyncOptions & {
        refresh?: boolean,
    }  = {}): Promise<void> {
        if (!opts.refresh && await db.profile.count() > 0) return;

        await coalesce(SYNC_CACHE_KEY, {
            maxAge: opts.refresh ? opts.maxAge : Infinity
        }, async () => {
            await this.saveAll(await this.fetch());
            await db.cache.put({ key: SYNC_CACHE_KEY, updated: Date.now() });
        });
    }

    static async saveAll(profile: Profile): Promise<void> {
        const entries: DBProfileConfig[] = [];
        for (const key of Object.keys(profile)) {
            entries.push({
                key,
                value: profile[key as keyof Profile]
            });
        }
        await db.profile.bulkPut(entries);
    }
}

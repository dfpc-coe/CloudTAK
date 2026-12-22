/* eslint-disable @typescript-eslint/no-unused-vars */
import type { Observable } from 'dexie';
import { db, liveQuery } from '../database.ts';
import { exclusive } from '../utils/async.ts';

export interface BaseInterface_SyncOptions {
    /** Skip the sync when the cached copy was refreshed within this many milliseconds */
    maxAge?: number;
}

/**
 * Serialize the syncs of one `db.cache` key across tabs and workers. `fn`
 * stamps the key when it stores its result, so a caller that passes `maxAge`
 * reuses a copy another caller has just stored instead of fetching it again.
 */
export async function coalesce(key: string, opts: BaseInterface_SyncOptions, fn: () => Promise<void>): Promise<void> {
    await exclusive(`cloudtak-sync-${key}`, async () => {
        if (opts.maxAge !== undefined) {
            const cache = await db.cache.get(key);
            if (cache && Date.now() - cache.updated < opts.maxAge) return;
        }

        await fn();
    });
}

export interface BaseInterface_ListOptions {
    sync?: boolean;
}

export interface BaseInterface_FromOptions {
    sync?: boolean;
}

export default class BaseInterface {
    /**
     * A unique key used for caching the list of items in memory, the dexie cache database contains the key
     * and the date/time when the value was last synced with the database. This allows the library to determine
     * when to invalidate the cache and fetch fresh data from the database.
     */
    static readonly listCacheKey: string = 'default'

    /**
     * Returns the total number of items in the database
     */
    static async count(): Promise<number> {
        throw new Error('Method not implemented.');
    }

    /**
     * Returns the total number of items in the database and updates in real-time when the count changes
     */
    static liveCount<O>(
        this: { count(opts?: O): Promise<number> },
        opts?: O
    ): Observable<number> {
        return liveQuery(() => this.count(opts));
    }

    /**
     * Returns when the local cache was last populated for this manager.
     */
    static async hydrated(): Promise<Date | null> {
        const cache = await db.cache.get(this.listCacheKey);

        return cache ? new Date(cache.updated) : null;
    }

    /**
     * Returns a list of all items in the database
     *
     * If the sync option is set to true, the method will first trigger a sync to update the local database with the latest data from the server before returning the list of items.
     */
    static async list(
        opts?: BaseInterface_ListOptions
    ): Promise<unknown[]> {
        throw new Error('Method not implemented.');
    }

    /**
     * Returns a list of all items in the database and updates in real-time when the list changes
     */
    static liveList<O, R>(
        this: { list(opts?: O): Promise<R> },
        opts?: O
    ): Observable<R> {
        return liveQuery(() => this.list(opts));
    }

    /**
     * Trigger a sync to update the local database with the latest data from the server
     */
    static async sync(opts?: BaseInterface_SyncOptions): Promise<void> {
        throw new Error('Method not implemented.');
    }

    /**
     * Populate the local database on first use, or refresh it when `sync` is set.
     * Concurrent first-use callers, in any tab or worker, share a single sync.
     */
    static async hydrate(opts: BaseInterface_ListOptions = {}): Promise<void> {
        if (opts.sync) {
            await this.sync();
        } else if (!await this.hydrated()) {
            await this.sync({ maxAge: Infinity });
        }
    }

    /**
     * Returns a single item from the database by its unique identifier
     *
     * @param opts - Optional parameters, such as whether to trigger a sync before fetching
     */
    static async from(
        id: string,
        opts?: BaseInterface_FromOptions
    ): Promise<unknown> {
        throw new Error('Method not implemented.');
    }

    /**
     * Returns a single item from the database by its unique identifier and updates in real-time when the item changes
     */
    static liveFrom<R>(
        this: { from(id: string): Promise<R> },
        id: string
    ): Observable<R> {
        return liveQuery(() => this.from(id));
    }

    /**
     * Generates a new item, attempt to save it via the API and save it to the database
     */
    static async generate(data: unknown): Promise<unknown> {
        throw new Error('Method not implemented.');
    }

    /**
     * Updates an item in the database by its unique identifier and attempts to update it via the API
     */
    static async update(id: string, data: unknown): Promise<void> {
        throw new Error('Method not implemented.');
    }

    /**
     * Deletes an item from the database by its unique identifier and attempts to delete it via the API
     */
    static async delete(id?: unknown): Promise<void> {
        throw new Error('Method not implemented.');
    }
}

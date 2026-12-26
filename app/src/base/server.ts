import { db, liveQuery } from '../database.ts';
import type { Observable } from 'dexie';
import { server as apiServer } from '../std.ts';
import type { Server, Server_Update } from '../types.ts';
import type { DBServer } from '../database.ts';
import { coalesce, type BaseInterface_SyncOptions } from './interface.ts';

const SYNC_CACHE_KEY = 'server';

export default class ServerManager {
    static live(): Observable<Server | undefined> {
        return liveQuery(async () => {
             const s = await db.server.get('server');
             return s;
        });
    }

    static async get(): Promise<Server> {
        const server = await db.server.get('server');

        if (server) return server;

        return await ServerManager.sync({ maxAge: Infinity });
    }

    static async sync(opts: BaseInterface_SyncOptions = {}): Promise<Server> {
        await coalesce(SYNC_CACHE_KEY, opts, async () => {
            const res = await apiServer.GET('/api/server');

            if (res.error) throw new Error(res.error.message);

            const server = res.data as DBServer;
            server._id = 'server';

            await db.transaction('rw', db.server, db.cache, async () => {
                await db.server.put(server);
                await db.cache.put({ key: SYNC_CACHE_KEY, updated: Date.now() });
            });
        });

        const server = await db.server.get('server');
        if (!server) throw new Error('Failed to sync server');

        return server;
    }

    static async update(server: Server_Update): Promise<Server> {
        const res = await apiServer.PATCH('/api/server', {
            body: server
        });

        if (res.error) throw new Error(res.error.message);

        const s = res.data as DBServer;
        s._id = 'server';

        await db.server.put(s);

        return s;
    }

    static async create(server: Server_Update): Promise<Server> {
        // The backend exposes PATCH /api/server for both initial configuration
        // and subsequent updates.
        return await ServerManager.update(server);
    }
}



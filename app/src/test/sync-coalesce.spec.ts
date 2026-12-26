import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const GET = vi.fn();

vi.mock('../std.ts', () => ({
    server: { GET: (...args: unknown[]) => GET(...args) },
    stdurl: (url: string) => url,
    getRuntimeToken: async () => null,
}));

import { db } from '../database.ts';
import { exclusive } from '../utils/async.ts';
import { coalesce } from '../base/interface.ts';
import GroupManager from '../base/group.ts';
import ServerManager from '../base/server.ts';
import ProfileConfig from '../base/profile.ts';
import { syncOverlays } from '../base/overlay-sync.ts';

function respond(path: string): unknown {
    if (path === '/api/marti/group') {
        return { data: { data: [{ name: 'alpha', direction: 'IN', active: true }] } };
    } else if (path === '/api/server') {
        return { data: { status: 'configured' } };
    } else if (path === '/api/profile') {
        return { data: { username: 'user@example.com' } };
    } else if (path === '/api/profile/overlay') {
        return { data: { total: 1, items: [{ id: 1, name: 'one', tilejson: null }] } };
    }

    throw new Error(`Unexpected GET ${path}`);
}

function calls(path: string): number {
    return GET.mock.calls.filter(([p]) => p === path).length;
}

beforeEach(async () => {
    GET.mockReset();
    GET.mockImplementation(async (path: string) => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        return respond(path);
    });

    await Promise.all([
        db.cache.clear(),
        db.group.clear(),
        db.server.clear(),
        db.profile.clear(),
        db.overlay.clear(),
    ]);
});

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('exclusive', () => {
    it('runs callers under one name in turn and survives a failure', async () => {
        const order: string[] = [];

        const first = exclusive('test', async () => {
            order.push('first:start');
            await new Promise((resolve) => setTimeout(resolve, 5));
            order.push('first:end');
            throw new Error('boom');
        });

        const second = exclusive('test', async () => {
            order.push('second');
            return 2;
        });

        await expect(first).rejects.toThrow('boom');
        await expect(second).resolves.toBe(2);
        expect(order).toEqual(['first:start', 'first:end', 'second']);
    });

    it('uses the Web Locks API when it is available', async () => {
        const request = vi.fn((_name: string, fn: () => Promise<unknown>) => fn());
        vi.stubGlobal('navigator', { locks: { request } });

        await expect(exclusive('test', async () => 1)).resolves.toBe(1);
        expect(request).toHaveBeenCalledWith('test', expect.any(Function));
    });
});

describe('coalesce', () => {
    it('always runs without maxAge', async () => {
        const fn = vi.fn(async () => {
            await db.cache.put({ key: 'test', updated: Date.now() });
        });

        await coalesce('test', {}, fn);
        await coalesce('test', {}, fn);

        expect(fn).toHaveBeenCalledTimes(2);
    });

    it('skips a copy newer than maxAge and refreshes an older one', async () => {
        const fn = vi.fn(async () => {
            await db.cache.put({ key: 'test', updated: Date.now() });
        });

        await db.cache.put({ key: 'test', updated: Date.now() - 1000 });

        await coalesce('test', { maxAge: 5000 }, fn);
        expect(fn).not.toHaveBeenCalled();

        await coalesce('test', { maxAge: 500 }, fn);
        expect(fn).toHaveBeenCalledTimes(1);
    });
});

describe('first launch', () => {
    it('fetches groups once for concurrent list() callers', async () => {
        const [a, b] = await Promise.all([GroupManager.list(), GroupManager.list()]);

        expect(calls('/api/marti/group')).toBe(1);
        expect(a).toEqual(b);
        expect(a).toHaveLength(1);
    });

    it('lets the initial full sync reuse groups that start-up just loaded', async () => {
        await GroupManager.list();
        await GroupManager.sync({ maxAge: 30_000 });

        expect(calls('/api/marti/group')).toBe(1);
    });

    it('still refetches groups on a forced sync', async () => {
        await GroupManager.list();
        await GroupManager.sync();
        await GroupManager.list({ sync: true });

        expect(calls('/api/marti/group')).toBe(3);
    });

    it('fetches the server once for concurrent get() callers and the initial sync', async () => {
        const [a, b] = await Promise.all([
            ServerManager.get(),
            ServerManager.get(),
            ServerManager.sync({ maxAge: 30_000 })
        ]);

        expect(calls('/api/server')).toBe(1);
        expect(a.status).toBe('configured');
        expect(b.status).toBe('configured');

        await ServerManager.sync();
        expect(calls('/api/server')).toBe(2);
    });

    it('fetches the profile once for the first load and the initial sync', async () => {
        await Promise.all([
            ProfileConfig.sync(),
            ProfileConfig.sync({ refresh: true, maxAge: 30_000 })
        ]);

        expect(calls('/api/profile')).toBe(1);
        expect((await ProfileConfig.get('username'))?.value).toBe('user@example.com');

        await ProfileConfig.sync({ refresh: true });
        expect(calls('/api/profile')).toBe(2);
    });

    it('fetches overlays once for start-up and the initial sync', async () => {
        await Promise.all([
            syncOverlays({ maxAge: Infinity }),
            syncOverlays({ maxAge: 30_000 })
        ]);

        expect(calls('/api/profile/overlay')).toBe(1);
        expect(await db.overlay.count()).toBe(1);

        await syncOverlays();
        expect(calls('/api/profile/overlay')).toBe(2);
    });
});

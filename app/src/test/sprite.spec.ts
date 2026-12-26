import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

vi.mock('../std.ts', () => ({
    stdurl: (url: string) => url,
    getRuntimeToken: async () => null,
}));

import { db } from '../database.ts';
import Sprite from '../base/sprite.ts';

const fetchMock = vi.fn();

beforeEach(async () => {
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (url: string) => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        return url.endsWith('.json')
            ? new Response(JSON.stringify({ a: { x: 0, y: 0 } }))
            : new Response(new Blob(['png']));
    });
    vi.stubGlobal('fetch', fetchMock);

    await db.sprite.clear();
});

afterEach(() => {
    vi.unstubAllGlobals();
});

function locks() {
    let tail: Promise<unknown> = Promise.resolve();
    return {
        request: vi.fn((_name: string, fn: () => Promise<unknown>) => {
            const run = tail.then(fn);
            tail = run.catch(() => undefined);
            return run;
        })
    };
}

describe('Sprite.get', () => {
    it('fetches each sprite file once for concurrent callers', async () => {
        const [a, b] = await Promise.all([Sprite.get('default'), Sprite.get('default')]);

        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(a).toBe(b);
        expect(await db.sprite.count()).toBe(1);
    });

    it('serves later callers from Dexie', async () => {
        await Sprite.get('default');
        await Sprite.get('default');

        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('retries after a failed fetch', async () => {
        fetchMock.mockImplementationOnce(async () => new Response(null, { status: 500 }));

        await expect(Sprite.get('default')).rejects.toThrow(/Failed to load sprite/);
        await expect(Sprite.get('default')).resolves.toMatchObject({ id: 'default' });
    });

    it('skips the fetch when another context stored the sprite while waiting on the lock', async () => {
        const lock = locks();
        vi.stubGlobal('navigator', { locks: lock });

        const other = lock.request('cloudtak-sprite-default', async () => {
            await new Promise((resolve) => setTimeout(resolve, 5));
            await db.sprite.put({ id: 'default', updated: 1, json: {}, image: new ArrayBuffer(0) });
        });

        const row = await Sprite.get('default');
        await other;

        expect(lock.request).toHaveBeenCalledWith('cloudtak-sprite-default', expect.any(Function));
        expect(fetchMock).not.toHaveBeenCalled();
        expect(row.updated).toBe(1);
    });

    it('rewrites a spritesheet cached as a Blob as bytes', async () => {
        // The fake IndexedDB does not round-trip Blobs, so the legacy row is injected on read
        const legacy = { id: 'default', updated: 1, json: {}, image: new Blob(['png']) as unknown as ArrayBuffer };
        const read = vi.spyOn(db.sprite, 'get').mockResolvedValueOnce(legacy);

        const row = await Sprite.get('default');
        read.mockRestore();

        expect(row.image.byteLength).toBe(3);
        expect((await db.sprite.get('default'))?.image.byteLength).toBe(3);
        expect(fetchMock).not.toHaveBeenCalled();
    });
});

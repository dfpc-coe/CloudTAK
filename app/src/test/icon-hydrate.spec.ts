import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

const iconsets = [
    iconset('alpha'),
    iconset('bravo'),
];

const iconFetch = vi.fn();

vi.mock('../std.ts', () => ({
    server: {
        GET: async (path: string, opts?: { params?: { path?: Record<string, string>, query?: Record<string, unknown> } }) => {
            if (path === '/api/icon') {
                return { data: await iconFetch(String(opts?.params?.query?.iconset)) };
            } else if (path.endsWith('{:iconset}')) {
                return { data: iconsets.find((i) => i.uid === opts?.params?.path?.[':iconset']) };
            }

            return { data: { total: iconsets.length, items: iconsets } };
        }
    },
    stdurl: (url: string) => url,
    getRuntimeToken: async () => null,
    downloadUrl: vi.fn(),
}));

import { db } from '../database.ts';
import Icon from '../base/icon.ts';
import IconsetManager from '../base/iconset.ts';

function iconset(uid: string) {
    return {
        uid,
        created: '2026-01-01T00:00:00Z',
        updated: '2026-01-01T00:00:00Z',
        version: 1,
        name: uid,
        username: null,
        username_internal: false,
        default_group: null,
        default_friendly: null,
        default_hostile: null,
        default_neutral: null,
        default_unknown: null,
        skip_resize: false,
    };
}

function icons(uid: string) {
    return {
        total: 1,
        items: [{
            iconset: uid,
            name: `${uid}.png`,
            path: `${uid}/${uid}.png`,
            type2525b: null,
            updated: '2026-01-01T00:00:00Z',
            data: PNG
        }]
    };
}

async function count(uid: string): Promise<number> {
    return await db.icon.where('iconset').equals(uid).count();
}

beforeEach(async () => {
    iconFetch.mockReset();
    iconFetch.mockImplementation(async (uid: string) => icons(uid));

    await Promise.all([
        db.icon.clear(),
        db.iconset.clear(),
        db.cache.clear(),
        db.sprite.put({ id: 'default', updated: Date.now(), json: {}, image: new ArrayBuffer(0) })
    ]);
});

describe('Icon.hydrate', () => {
    it('fetches icons for iconset rows written without icons', async () => {
        await db.iconset.bulkPut(iconsets);

        const result = await Icon.hydrate();

        expect(result.added.sort()).toEqual(['alpha', 'bravo']);
        expect(await count('alpha')).toBe(1);
        expect(await count('bravo')).toBe(1);
    });

    it('syncs the remaining iconsets when one fails and retries it next time', async () => {
        iconFetch.mockImplementation(async (uid: string) => {
            if (uid === 'bravo') throw new Error('boom');
            return icons(uid);
        });

        expect((await Icon.hydrate()).failed).toEqual(['bravo']);
        expect(await count('alpha')).toBe(1);
        expect(await count('bravo')).toBe(0);

        iconFetch.mockImplementation(async (uid: string) => icons(uid));

        const result = await Icon.hydrate();
        expect(result.added).toEqual(['bravo']);
        expect(result.failed).toEqual([]);
        expect(await count('bravo')).toBe(1);
    });

    it('does not refetch iconsets that already have icons', async () => {
        await Icon.hydrate();
        iconFetch.mockClear();

        const result = await Icon.hydrate();
        expect(result.added).toEqual([]);
        expect(iconFetch).not.toHaveBeenCalled();
    });

    it('keeps the sync marker when IconsetManager rewrites the rows', async () => {
        await Icon.hydrate();
        await IconsetManager.sync();
        await IconsetManager.get('alpha');
        iconFetch.mockClear();

        expect(Icon.stale(await db.iconset.get('alpha'))).toBe(false);

        await Icon.hydrate();
        expect(iconFetch).not.toHaveBeenCalled();
    });
});

describe('Icon.key', () => {
    it('normalises path and key references to the cache key', () => {
        expect(Icon.key('alpha/Incident/Fire.png')).toBe('alpha:Incident/Fire');
        expect(Icon.key('alpha:Incident/Fire.svg')).toBe('alpha:Incident/Fire');
        expect(Icon.key('alpha:Incident/Fire')).toBe('alpha:Incident/Fire');
        expect(Icon.key('a-f-G')).toBe('a-f-G');
    });

    it('splits a reference into iconset and path', () => {
        expect(Icon.parse('alpha/Incident/Fire.png')).toEqual({ iconset: 'alpha', path: 'Incident/Fire' });
        expect(Icon.parse('a-f-G')).toBeUndefined();
        expect(Icon.parse('alpha:')).toBeUndefined();
    });
});

describe('Icon.migrate', () => {
    it('rewrites icons cached as Blobs as bytes and still serves them as Blobs', async () => {
        const bytes = { name: 'alpha:bytes', iconset: 'alpha', path: 'bytes', type2525b: null, updated: 'x', data: new Uint8Array([4, 5]).buffer, mime: 'image/png' };
        const legacy = { name: 'alpha:legacy', iconset: 'alpha', path: 'legacy', type2525b: null, updated: 'x', data: new Blob([new Uint8Array([1, 2, 3])], { type: 'image/svg+xml' }) };

        // Let a conversion started by an earlier hydrate settle
        await Icon.migrate();
        await db.cache.clear();

        // The fake IndexedDB does not round-trip Blobs, so the legacy row is injected on read
        await db.icon.bulkPut([bytes, { ...legacy, data: new ArrayBuffer(0) }]);
        const read = vi.spyOn(db.icon, 'bulkGet').mockResolvedValueOnce([bytes, legacy]);

        await Icon.migrate();
        read.mockRestore();

        const rows = await db.icon.orderBy('name').toArray();
        expect(rows.map((row) => row.mime)).toEqual(['image/png', 'image/svg+xml']);
        expect([...new Uint8Array(rows[1].data as ArrayBuffer)]).toEqual([1, 2, 3]);

        const icon = await Icon.get('alpha:legacy');
        expect(icon?.data).toBeInstanceOf(Blob);
        expect(icon?.data.type).toBe('image/svg+xml');

        const again = vi.spyOn(db.icon, 'bulkGet');
        await Icon.migrate();
        expect(again).not.toHaveBeenCalled();
        again.mockRestore();
    });

    it('stores synced icons as bytes', async () => {
        await db.iconset.bulkPut(iconsets);
        await Icon.hydrate();

        const [row] = await db.icon.where('iconset').equals('alpha').toArray();
        expect(row.data instanceof Blob).toBe(false);
        expect(row.mime).toBe('image/png');
        expect((await Icon.list('alpha'))[0].data.type).toBe('image/png');
    });
});


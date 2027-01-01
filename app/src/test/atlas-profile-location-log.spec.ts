import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const server = vi.hoisted(() => ({
    GET: vi.fn(),
    PUT: vi.fn(),
    DELETE: vi.fn(),
    PATCH: vi.fn(),
}));

vi.mock('../std.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../std.ts')>()),
    server,
}));

import { db, FeatureHistorySource } from '../database.ts';
import AtlasDatabase from '../workers/atlas-database.ts';
import AtlasProfile from '../workers/atlas-profile.ts';
import type { ProfileLocationFix } from '../workers/atlas-profile.ts';
import FeatureHistory, { DEVICE_HISTORY_RETENTION_MS, HISTORY_RETENTION_MS } from '../base/feature-history.ts';
import { historyUidFeatures } from '../stores/modules/history.ts';
import { LocationState } from '../utils/events.ts';
import type Atlas from '../workers/atlas.ts';
import type { Server } from '../types.ts';

const UID = 'ANDROID-CloudTAK-me@example.com';

function setup(): AtlasProfile {
    const atlas = {
        token: 'token',
        postMessage: vi.fn(async () => undefined),
    } as unknown as Atlas;

    const profile = new AtlasProfile(atlas);
    profile.username = 'me@example.com';
    profile.server = { version: '1.0.0' } as unknown as Server;
    profile.profile_loc_freq = { value: 5000 } as unknown as AtlasProfile['profile_loc_freq'];

    atlas.profile = profile as unknown as Atlas['profile'];
    atlas.db = new AtlasDatabase(atlas) as unknown as Atlas['db'];

    return profile;
}

function fix(timestamp: number, lng = 1, lat = 2): ProfileLocationFix {
    return { timestamp, coordinates: [lng, lat], accuracy: 4, altitude: 10, speed: 1.5, course: 90 };
}

beforeEach(async () => {
    await db.feature.clear();
    await db.breadcrumb.clear();
    await db.feature_history.clear();
});

describe('AtlasProfile.ingestLocationLog', () => {
    it('keeps logged fixes as device history points, thinned to the reporting frequency', async () => {
        const profile = setup();
        const base = Date.now() - 60000;

        // One fix a second for 11 seconds
        const fixes = Array.from({ length: 11 }, (_, i) => fix(base + i * 1000, i, i));

        expect(await profile.ingestLocationLog(fixes)).toBe(3);

        const rows = await FeatureHistory.list({ uid: UID });
        expect(rows.map((row) => row.time)).toEqual([base, base + 5000, base + 10000]);
        expect(rows[1]).toMatchObject({
            id: `${UID}@${new Date(base + 5000).toISOString()}`,
            source: FeatureHistorySource.Device,
            geometry: { type: 'Point', coordinates: [5, 5, 10] },
        });
        expect(rows[1].properties).toMatchObject({ ce: 4, speed: 1.5, course: 90 });
    });

    it('draws nothing and lists no trail until live breadcrumbs are on for the user', async () => {
        const profile = setup();
        const base = Date.now() - 60000;

        await profile.ingestLocationLog(Array.from({ length: 11 }, (_, i) => fix(base + i * 1000, i, i)));

        expect(await db.breadcrumb.get(`${UID}.track`)).toBeUndefined();
        expect((await FeatureHistory.spans()).has(UID)).toBe(false);

        const rows = await FeatureHistory.list({ uid: UID });
        expect(historyUidFeatures(UID, rows, undefined).size).toBe(0);

        await profile.atlas.db.breadcrumb.set(UID, true);
        const trail = await db.breadcrumb.get(`${UID}.track`);

        // Three points and the line through them
        expect(historyUidFeatures(UID, rows, trail).size).toBe(4);
        expect((await FeatureHistory.spans([UID])).get(UID)?.count).toBe(3);

        await profile.atlas.db.breadcrumb.set(UID, false);
        expect(historyUidFeatures(UID, rows, await db.breadcrumb.get(`${UID}.track`)).size).toBe(0);
    });

    it('survives the trail being removed or all history being cleared', async () => {
        const profile = setup();
        const base = Date.now() - 60000;

        await profile.atlas.db.breadcrumb.set(UID, true);
        await profile.ingestLocationLog(Array.from({ length: 11 }, (_, i) => fix(base + i * 1000)));

        await profile.atlas.db.breadcrumb.remove(UID);
        expect(await FeatureHistory.count(UID)).toBe(3);

        await profile.atlas.db.breadcrumb.clearAll();
        expect(await FeatureHistory.count(UID)).toBe(3);
    });

    it('skips fixes next to a point already recorded, so a log read twice adds nothing', async () => {
        const profile = setup();
        const base = Date.now() - 60000;
        const fixes = Array.from({ length: 11 }, (_, i) => fix(base + i * 1000));

        await profile.ingestLocationLog(fixes);
        expect(await profile.ingestLocationLog(fixes)).toBe(0);
        // Offset by a second, as a live breadcrumb of the same walk would be
        expect(await profile.ingestLocationLog(fixes.map((f) => ({ ...f, timestamp: f.timestamp + 1000 })))).toBe(0);
        // The next page of the log carries on from the last point kept
        expect(await profile.ingestLocationLog([fix(base + 11000), fix(base + 15000)])).toBe(1);

        expect(await FeatureHistory.count(UID)).toBe(4);
    });

    it('drops fixes older than the device retention and fixes without coordinates', async () => {
        const profile = setup();

        expect(await profile.ingestLocationLog([
            fix(Date.now() - DEVICE_HISTORY_RETENTION_MS - 60000),
            { timestamp: Date.now() - 1000, coordinates: [NaN, 2] },
        ])).toBe(0);
        expect(await FeatureHistory.count(UID)).toBe(0);
    });

    it('outlives the retention of drawn history when pruned', async () => {
        const profile = setup();
        const old = Date.now() - HISTORY_RETENTION_MS - 60000;

        await profile.ingestLocationLog([fix(old)]);
        await FeatureHistory.put([{
            ...(await FeatureHistory.list({ uid: UID }))[0],
            id: FeatureHistory.id(UID, old - 60000),
            time: old - 60000,
            source: FeatureHistorySource.Live,
        }]);

        expect(await FeatureHistory.prune()).toBe(1);
        expect((await FeatureHistory.list({ uid: UID })).map((row) => row.source)).toEqual([FeatureHistorySource.Device]);
    });

    it('ignores the log while a manual location is set, and refuses before the profile is loaded', async () => {
        const profile = setup();

        profile.location.source = LocationState.Preset;
        expect(await profile.ingestLocationLog([fix(Date.now() - 1000)])).toBe(0);

        profile.username = null;
        await expect(profile.ingestLocationLog([fix(Date.now() - 1000)])).rejects.toThrow();
    });
});

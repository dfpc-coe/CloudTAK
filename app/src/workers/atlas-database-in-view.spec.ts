import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../std.ts', () => ({ server: { GET: vi.fn() }, bearer: () => undefined, stdurl: (url: string) => url }));
const subscription = vi.hoisted(() => vi.fn());
vi.mock('../base/subscription.ts', () => ({ default: { from: subscription } }));

import AtlasDatabase from './atlas-database.ts';
import type { Telemetry } from '../components/util/video/klv.ts';

/** Looking north and down at 41 S 174 E */
const TELEMETRY: Telemetry = {
    sensor: [174, -41.01],
    centre: [174, -41],
    altitude: 500,
    centreElevation: 0,
    hfov: 30,
    vfov: 17,
};

function feature(id: string, coordinates: number[], properties: Record<string, unknown> = {}) {
    return { id, path: '/', geometry: { type: 'Point', coordinates }, properties: { callsign: id, ...properties } };
}

function setup(...features: Array<ReturnType<typeof feature> & { is_self?: boolean }>) {
    const atlas = { postMessage: vi.fn(), profile: {} };
    const database = new AtlasDatabase(atlas as never);
    for (const feat of features) database.cots.set(feat.id, feat as never);
    return database;
}

describe('AtlasDatabase: points around what a video sees', () => {
    it('returns the points around the picture, and no others', async () => {
        const database = setup(
            feature('centre', [174, -41]),
            feature('behind', [174, -41.02]),
            feature('away', [174.1, -41]),
            { ...feature('me', [174, -41]), is_self: true },
            feature('aircraft', [174, -41, 300], { type: 'a-f-A-M-F' }),
            { ...feature('line', [174, -41]), geometry: { type: 'LineString', coordinates: [[174, -41]] as never } },
        );

        const seen = await database.inView(TELEMETRY, 16 / 9, []);

        expect(seen.map((p) => p.id)).toEqual(['centre']);
        expect(seen[0]).toEqual({
            id: 'centre', callsign: 'centre', path: '/', mission: undefined, point: [174, -41],
            icon: undefined, color: '#00FF00'
        });
    });

    it('says how the map draws each point', async () => {
        const database = setup(
            feature('unit', [174, -41], { type: 'a-f-G-U-C' }),
            feature('member', [174.0001, -41], { type: 'a-f-G-U-C', group: { name: 'Cyan' } }),
            feature('spot', [174.0002, -41], { type: 'u-d-p', 'marker-color': '#FF0000' }),
        );

        const seen = await database.inView(TELEMETRY, 16 / 9, []);
        const look = Object.fromEntries(seen.map((p) => [p.id, { icon: p.icon, color: p.color }]));

        expect(look).toEqual({
            unit: { icon: 'a-f-G-U-C', color: '#00FF00' },
            member: { icon: undefined, color: '#00FFFF' },
            spot: { icon: undefined, color: '#FF0000' },
        });
    });

    it('looks where the alignment says the camera looks', async () => {
        // Ten degrees of correction puts this point, far to the right, in the middle
        const database = setup(feature('aside', [174.005, -41]));

        expect(await database.inView({ ...TELEMETRY, hfov: 5 }, 16 / 9, [])).toEqual([]);
        expect(await database.inView({ ...TELEMETRY, hfov: 5 }, 16 / 9, [], { right: -0.35, down: 0 }))
            .toMatchObject([{ id: 'aside' }]);
    });

    it('leaves out what is far behind the point looked at', async () => {
        // A shallow look, 2 km north from 200 m up: the far points are just under the skyline
        const shallow: Telemetry = { ...TELEMETRY, sensor: [174, -41.018], altitude: 200 };
        const database = setup(
            feature('looked-at', [174, -41]),
            feature('near', [174, -40.98]),     // 4 km
            feature('far', [174, -40.95]),      // 8 km
            feature('beyond', [174, -37.4]),    // 400 km, well over the horizon
        );

        const seen = await database.inView(shallow, 16 / 9, []);

        expect(seen.map((p) => p.id)).toEqual(['looked-at', 'near']);
    });

    it('reaches further the further the camera looks', async () => {
        // 10 km north from 1000 m up, so markers out to about 30 km
        const long: Telemetry = { ...TELEMETRY, sensor: [174, -41.09], altitude: 1000 };
        const database = setup(
            feature('behind-target', [174, -40.89]),    // 22 km
            feature('too-far', [174, -40.7]),           // 43 km
        );

        const seen = await database.inView(long, 16 / 9, []);

        expect(seen.map((p) => p.id)).toEqual(['behind-target']);
    });

    it('stops at the horizon of a low camera', async () => {
        // 20 m up and looking 10 km north: the horizon is 16 km off
        const low: Telemetry = { ...TELEMETRY, sensor: [174, -41.09], altitude: 20 };
        const database = setup(
            feature('this-side', [174, -40.96]),    // 14 km
            feature('over', [174, -40.91]),         // 20 km
        );

        const seen = await database.inView(low, 16 / 9, []);

        expect(seen.map((p) => p.id)).toEqual(['this-side']);
    });

    it('includes the markers of the Data Syncs asked for', async () => {
        subscription.mockResolvedValue({ feature: { list: async () => [feature('shared', [174, -41])] } });

        const seen = await setup().inView(TELEMETRY, 16 / 9, ['guid-1']);

        expect(seen).toMatchObject([{ id: 'shared', mission: 'guid-1' }]);
        expect(subscription).toHaveBeenCalledWith('guid-1', { subscribed: true });
    });

    it('forgets the markers of a Data Sync no longer asked for, and of all once the video stops asking', async () => {
        vi.useFakeTimers();
        subscription.mockClear();
        subscription.mockResolvedValue({ feature: { list: async () => [feature('shared', [174, -41])] } });
        const database = setup();

        await database.inView(TELEMETRY, 16 / 9, ['guid-1', 'guid-2']);
        await database.inView(TELEMETRY, 16 / 9, ['guid-1']);
        await database.inView(TELEMETRY, 16 / 9, ['guid-1', 'guid-2']);
        expect(subscription.mock.calls.map((call) => call[0])).toEqual(['guid-1', 'guid-2', 'guid-2']);

        vi.advanceTimersByTime(6000);
        vi.setSystemTime(0);
        await database.inView(TELEMETRY, 16 / 9, ['guid-1']);
        expect(subscription).toHaveBeenCalledTimes(4);
        vi.useRealTimers();
    });
});

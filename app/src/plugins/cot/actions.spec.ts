import { beforeEach, describe, expect, it, vi } from 'vitest';
import type COT from '../../base/cot.ts';
import type { Feature } from '../../types.ts';
import type { FeatureActionContext } from '../../stores/modules/feature-actions.ts';

const mapStore = vi.hoisted(() => ({
    locked: [] as string[],
    refresh: vi.fn(),
    worker: { db: { add: vi.fn(), remove: vi.fn() } }
}));

const router = vi.hoisted(() => ({
    push: vi.fn(),
    currentRoute: { value: { name: 'home-menu-cot', params: { uid: 'a' } as Record<string, string> } }
}));

const clipboard = vi.hoisted(() => ({
    copyFeatureToClipboard: vi.fn(),
    readFeatureFromClipboard: vi.fn()
}));

vi.mock('../../router.ts', () => ({ default: router }));
vi.mock('../../stores/map.ts', () => ({ useMapStore: () => mapStore }));
vi.mock('../../stores/device/clipboard.ts', () => clipboard);

import { isLocked, toggleLock, remove, copy, split, create, paste } from './actions.ts';

function context(cot: Partial<COT>, lngLat?: { lng: number; lat: number }): FeatureActionContext<'cot'> {
    return {
        surface: 'radial',
        subject: { kind: 'cot', cot: { id: 'a', path: '/', ...cot } as COT, editable: true },
        lngLat
    };
}

const line = {
    properties: { id: 'a', callsign: 'Line' },
    geometry: { type: 'LineString', coordinates: [[0, 0], [10, 0]] }
} as unknown as Partial<COT>;

beforeEach(() => {
    vi.clearAllMocks();
    mapStore.locked = [];
    router.currentRoute.value = { name: 'home-menu-cot', params: { uid: 'a' } };
});

describe('lock', () => {
    it('locks on to the CoT and releases it again', () => {
        const ctx = context({});

        expect(isLocked(ctx)).toBe(false);

        toggleLock(ctx);
        expect(mapStore.locked).toEqual(['a']);
        expect(isLocked(ctx)).toBe(true);

        toggleLock(ctx);
        expect(mapStore.locked).toEqual([]);
    });

    it('only counts the most recent lock', () => {
        mapStore.locked = ['a', 'b'];
        expect(isLocked(context({}))).toBe(false);
    });
});

describe('remove', () => {
    it('leaves the view of the CoT being deleted', async () => {
        await remove(context({}));

        expect(router.push).toHaveBeenCalledWith('/');
        expect(mapStore.worker.db.remove).toHaveBeenCalledWith('a', { mission: true });
        expect(mapStore.refresh).toHaveBeenCalled();
    });

    it('stays on the view of another CoT', async () => {
        router.currentRoute.value = { name: 'home-menu-cot', params: { uid: 'b' } };

        await remove(context({}));

        expect(router.push).not.toHaveBeenCalled();
        expect(mapStore.worker.db.remove).toHaveBeenCalledWith('a', { mission: true });
    });
});

describe('copy', () => {
    it('copies the CoT as a feature', async () => {
        await copy(context(line));

        expect(clipboard.copyFeatureToClipboard).toHaveBeenCalledWith({
            id: 'a',
            type: 'Feature',
            path: '/',
            properties: line.properties,
            geometry: line.geometry
        });
    });
});

describe('split', () => {
    it('replaces a line with the two parts either side of the click', async () => {
        await split(context(line, { lng: 4, lat: 1 }));

        expect(mapStore.worker.db.remove).toHaveBeenCalledWith('a', { mission: true });

        const added = mapStore.worker.db.add.mock.calls.map((call) => call[0] as Feature);
        expect(added).toHaveLength(2);
        expect(added.map((feature) => feature.properties.callsign)).toEqual(['Line (1)', 'Line (2)']);
        expect(added[0].geometry).toEqual({ type: 'LineString', coordinates: [[0, 0], [4, 0]] });
        expect(added[1].geometry).toEqual({ type: 'LineString', coordinates: [[4, 0], [10, 0]] });
        expect(new Set(['a', added[0].id, added[1].id]).size).toBe(3);
        expect(added.every((feature) => feature.properties.id === feature.id)).toBe(true);
        expect(mapStore.refresh).toHaveBeenCalled();
    });

    it('refuses a click at the end of the line', async () => {
        await expect(split(context(line, { lng: 0, lat: 0 }))).rejects.toThrow(/too close/);
        expect(mapStore.worker.db.remove).not.toHaveBeenCalled();
    });

    it('refuses other geometries and a missing click', async () => {
        const point = { ...line, geometry: { type: 'Point', coordinates: [0, 0] } } as unknown as Partial<COT>;

        await expect(split(context(point, { lng: 0, lat: 0 }))).rejects.toThrow(/LineString/);
        await expect(split(context(line))).rejects.toThrow(/where to split/);
    });
});

describe('create & paste', () => {
    const point = (feature?: Feature): FeatureActionContext<'point'> => ({
        surface: 'radial',
        subject: { kind: 'point', coordinates: [5, 6, 100], feature }
    });

    it('adds the feature offered at the point', async () => {
        const feature = { id: 'new', properties: {} } as unknown as Feature;

        await create(point(feature));

        expect(mapStore.worker.db.add).toHaveBeenCalledWith(feature, { authored: true, skipMissionLookup: true });
        expect(mapStore.refresh).toHaveBeenCalled();
    });

    it('pastes the clipboard feature at the point as a saved copy', async () => {
        clipboard.readFeatureFromClipboard.mockResolvedValue({
            id: 'old',
            properties: { id: 'old', callsign: 'Copied' },
            geometry: { type: 'Point', coordinates: [0, 0] }
        });

        await paste(point());

        const added = mapStore.worker.db.add.mock.calls[0][0] as Feature;
        expect(added.id).not.toBe('old');
        expect(added.properties).toMatchObject({ id: added.id, callsign: 'Copied', center: [5, 6], archived: true });
        expect(added.geometry).toEqual({ type: 'Point', coordinates: [5, 6] });
    });

    it('refuses a clipboard without a feature', async () => {
        clipboard.readFeatureFromClipboard.mockResolvedValue(null);

        await expect(paste(point())).rejects.toThrow(/Clipboard/);
        expect(mapStore.worker.db.add).not.toHaveBeenCalled();
    });
});

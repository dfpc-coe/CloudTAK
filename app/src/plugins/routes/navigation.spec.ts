import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import type { Map as MapLibreMap } from 'maplibre-gl';

const db = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock('../../base/kv.ts', () => ({
    default: { update: () => Promise.resolve(), delete: () => Promise.resolve(), value: () => Promise.resolve(undefined) }
}));

vi.mock('../../stores/map.ts', () => ({
    useMapStore: () => ({ location: 'disabled', gpsCoordinates: null, worker: { db } })
}));

vi.mock('../../lib/routing/main.ts', () => ({
    default: class {
        destination: number[] | null = null;
        restore() { return Promise.resolve(false); }
        setDestination(destination: number[]) { this.destination = destination; }
        setLocation() { return undefined; }
        getMode() { return 'point'; }
        getDestination() { return this.destination; }
        getDirection() { return 'forward'; }
        clear() { this.destination = null; }
    }
}));

import { useNavigationStore } from './navigation.ts';

const cot = {
    is_route: false,
    as_feature: () => ({ properties: { callsign: 'Alpha' }, geometry: { type: 'Point', coordinates: [1, 2] } })
};

async function store() {
    setActivePinia(createPinia());
    const navigation = useNavigationStore();
    await navigation.attach({ addControl: () => undefined } as unknown as MapLibreMap);
    return navigation;
}

beforeEach(() => {
    db.get.mockReset();
});

describe('navigation targets', () => {
    it('navigates to a CoT by id and stops on the second toggle', async () => {
        const navigation = await store();
        db.get.mockResolvedValue(cot);

        expect(navigation.isTarget({ id: 'a' })).toBe(false);

        await navigation.toggle({ id: 'a' });

        expect(navigation.cotId).toBe('a');
        expect(navigation.callsign).toBe('Alpha');
        expect(navigation.isTarget({ id: 'a' })).toBe(true);
        expect(navigation.isTarget({ id: 'b' })).toBe(false);
        expect(navigation.isTarget({ coordinates: [1, 2] })).toBe(false);

        await navigation.toggle({ id: 'a' });

        expect(navigation.active).toBe(false);
    });

    it('navigates to the coordinates of a place that no CoT is drawn for', async () => {
        const navigation = await store();
        db.get.mockResolvedValue(undefined);

        await navigation.toggle({ id: 'event', name: 'Fire', coordinates: [3, 4, 100] });

        expect(navigation.cotId).toBeNull();
        expect(navigation.callsign).toBe('Fire');
        expect(navigation.destination).toEqual([3, 4]);
        expect(navigation.isTarget({ id: 'event', coordinates: [3, 4, 100] })).toBe(true);
        expect(navigation.isTarget({ coordinates: [3, 5] })).toBe(false);
    });

    it('prefers the CoT of an Event or Device that is on the map', async () => {
        const navigation = await store();
        db.get.mockResolvedValue(cot);

        await navigation.toggle({ id: 'event', name: 'Fire', coordinates: [3, 4] });

        expect(navigation.cotId).toBe('event');
        expect(navigation.isTarget({ id: 'event', coordinates: [3, 4] })).toBe(true);
    });
});

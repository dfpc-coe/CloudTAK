import { describe, expect, it, vi } from 'vitest';
import {
    buildStemGeometry,
    collectStems,
    ElevationStemLayer,
    matrixRelativeTo,
    projectToScreen,
    toSphere,
    toMercator,
    type Stem,
} from './elevation-stems.ts';

type Rendered = { id?: string | number; layer: { id: string }; geometry: { type: string; coordinates: number[] }; properties: Record<string, unknown> };

function point(id: string, lng: number, lat: number, elevation: unknown, layer = 'a-icon-elevated'): Rendered {
    return { id, layer: { id: layer }, geometry: { type: 'Point', coordinates: [lng, lat] }, properties: { id, elevation } };
}

function fakeMap(features: Rendered[], layers = ['a-icon-elevated']) {
    return {
        getLayer: (id: string) => (layers.includes(id) ? {} : undefined),
        queryRenderedFeatures: vi.fn(() => features),
    };
}

describe('toMercator', () => {
    it('puts null island in the centre of the mercator square', () => {
        const [x, y, z] = toMercator(0, 0, 0);
        expect(x).toBeCloseTo(0.5, 12);
        expect(y).toBeCloseTo(0.5, 12);
        expect(z).toBe(0);
    });

    it('converts metres to mercator units by the earth circumference at that latitude', () => {
        const [, , equator] = toMercator(0, 0, 1000);
        expect(equator).toBeCloseTo(1000 / 40030173.6, 9);
        const [, , north] = toMercator(0, 60, 1000);
        expect(north / equator).toBeCloseTo(2, 3);
    });
});

describe('collectStems', () => {
    it('returns each feature once and scales the elevation by the exaggeration', () => {
        const map = fakeMap([point('1', 174, -41, 100), point('1', 174, -41, 100), point('2', 175, -40, 50)]);
        const stems = collectStems(map as never, ['a-icon-elevated'], 1.5);
        expect(stems.map((s) => [s.id, s.top])).toEqual([['1', 150], ['2', 75]]);
    });

    it('skips features without a usable elevation or point geometry', () => {
        const line = { ...point('3', 0, 0, 10), geometry: { type: 'LineString', coordinates: [0, 0] } };
        const map = fakeMap([point('1', 0, 0, undefined), point('2', 0, 0, 'x'), line]);
        expect(collectStems(map as never, ['a-icon-elevated'], 1)).toEqual([]);
    });

    it('only asks for layers that exist and does not query when there are none', () => {
        const map = fakeMap([point('1', 0, 0, 10)]);
        collectStems(map as never, ['a-icon-elevated', 'gone-icon-elevated'], 1);
        expect(map.queryRenderedFeatures).toHaveBeenCalledWith(undefined, { layers: ['a-icon-elevated'] });
        map.queryRenderedFeatures.mockClear();
        expect(collectStems(map as never, ['gone-icon-elevated'], 1)).toEqual([]);
        expect(map.queryRenderedFeatures).not.toHaveBeenCalled();
    });
});

describe('buildStemGeometry', () => {
    const stems: Stem[] = [
        { id: 'a', lng: 174, lat: -41, top: 300 },
        { id: 'b', lng: 174.001, lat: -41, top: 120 },
    ];

    it('builds a quad per stem from the ground to the top, relative to the first stem', () => {
        const geometry = buildStemGeometry(stems, () => 100)!;
        expect(geometry.count).toBe(2);
        expect(geometry.indices.length).toBe(12);
        expect(geometry.origin).toEqual(toMercator(174, -41).slice(0, 2));

        // first stem: x/y relative to itself is exactly zero, z runs bottom to top
        const unit = toMercator(174, -41, 1)[2];
        expect(Array.from(geometry.positions.slice(0, 3))).toEqual([0, 0, expect.closeTo(100 * unit, 12)]);
        expect(geometry.positions[2 * 3 + 2]).toBeCloseTo(300 * unit, 12);
        expect(Array.from(geometry.sides.slice(0, 4))).toEqual([-1, 1, -1, 1]);
        // second stem is east of the first
        expect(geometry.positions[4 * 3]).toBeGreaterThan(0);
        expect(geometry.positions[4 * 3 + 1]).toBeCloseTo(0, 9);
    });

    it('drops stems that are too short to see', () => {
        expect(buildStemGeometry(stems.slice(1), () => 119.5)).toBeNull();
    });

    it('runs a stem down to sea level where the terrain is not loaded', () => {
        const geometry = buildStemGeometry(stems, (lng) => (lng === 174 ? null : 119.5))!;
        expect(geometry.count).toBe(1);
        expect(geometry.positions[2]).toBe(0);
        expect(geometry.positions[2 * 3 + 2]).toBeCloseTo(300 * toMercator(174, -41, 1)[2], 12);
    });
});

describe('projectToScreen', () => {
    // clip x = 2px - 1, clip y = 1 - 2py + pz, w = 1
    const m = [2, 0, 0, 0, 0, -2, 0, 0, 0, 1, 0, 0, -1, 1, 0, 1];
    const size = { width: 800, height: 600 };
    const at = (mercator: [number, number, number], sphere: [number, number, number] = [0, 0, 0]) => ({ mercator, sphere });

    it('maps clip space onto CSS pixels from the top left, raising a point with height', () => {
        const camera = { mercator: m, globe: null, transition: 0 };
        expect(projectToScreen(camera, at([0.5, 0.5, 0]), size)).toEqual({ x: 400, y: 300 });
        expect(projectToScreen(camera, at([0.25, 0.5, 0.5]), size)).toEqual({ x: 200, y: 150 });
    });

    it('blends towards the globe matrix by the projection transition', () => {
        const position = at([0.5, 0.5, 0], [0.25, 0.5, 0]);
        expect(projectToScreen({ mercator: m, globe: m, transition: 1 }, position, size)).toEqual({ x: 200, y: 300 });
        expect(projectToScreen({ mercator: m, globe: m, transition: 0.5 }, position, size)).toEqual({ x: 300, y: 300 });
    });

    it('returns null behind the camera', () => {
        const behind = [...m];
        behind[15] = -1;
        expect(projectToScreen({ mercator: behind, globe: null, transition: 0 }, at([0.5, 0.5, 0]), size)).toBeNull();
    });
});

describe('toSphere', () => {
    it('puts null island on +z, the north pole on +y and 90 east on +x, scaled by altitude', () => {
        expect(toSphere(0, 0)).toEqual([0, 0, 1]);
        expect(toSphere(0, 90)[1]).toBeCloseTo(1, 12);
        expect(toSphere(90, 0)[0]).toBeCloseTo(1, 12);
        expect(toSphere(0, 0, 6371008.8)[2]).toBeCloseTo(2, 12);
    });
});

describe('matrixRelativeTo', () => {
    it('gives the same clip position for a relative vertex as the full matrix for the absolute one', () => {
        // arbitrary affine matrix, column-major
        const m = [2, 0, 0, 0, 0, 3, 0, 0, 0, 0, 4, 0, 5, 6, 7, 1];
        const origin: [number, number] = [0.25, 0.5];
        const rel = matrixRelativeTo(m, origin);
        const apply = (mat: ArrayLike<number>, x: number, y: number, z: number) => [
            mat[0] * x + mat[4] * y + mat[8] * z + mat[12],
            mat[1] * x + mat[5] * y + mat[9] * z + mat[13],
            mat[2] * x + mat[6] * y + mat[10] * z + mat[14],
        ];
        const got = apply(rel, 0.01, 0.02, 0.5);
        apply(m, 0.26, 0.52, 0.5).forEach((value, i) => expect(got[i]).toBeCloseTo(value, 4));
    });
});

describe('ElevationStemLayer.refresh', () => {
    function layerOn(map: Record<string, unknown>) {
        const layer = new ElevationStemLayer(() => ['a-icon-elevated']);
        layer.onAdd(map as never);
        return layer;
    }

    it('builds nothing and does not query while terrain is off', () => {
        const map = { ...fakeMap([point('1', 174, -41, 100)]), getTerrain: () => null, triggerRepaint: vi.fn(), on: vi.fn(), off: vi.fn() };
        const layer = layerOn(map);
        layer.refresh();
        expect(map.queryRenderedFeatures).not.toHaveBeenCalled();
        layer.onRemove(map as never, {} as never);
    });

    it('uses the terrain exaggeration and repaints when stems appear', () => {
        const query = vi.fn(() => 40);
        const map = {
            ...fakeMap([point('1', 174, -41, 100)]),
            getTerrain: () => ({ source: 's', exaggeration: 1.5 }),
            getGlobalState: () => ({ terrainExaggeration: 1.5 }),
            queryTerrainElevation: query,
            triggerRepaint: vi.fn(),
            on: vi.fn(),
            off: vi.fn(),
        };
        const layer = layerOn(map);
        layer.refresh();
        expect(query).toHaveBeenCalledWith([174, -41]);
        expect(map.triggerRepaint).toHaveBeenCalledTimes(1);
        // the stem runs from the 40 m ground to 100 m x 1.5
        const unit = toMercator(174, -41, 1)[2];
        const geometry = (layer as unknown as { geometry: { positions: Float32Array } }).geometry;
        expect(geometry.positions[2]).toBeCloseTo(40 * unit, 12);
        expect(geometry.positions[8]).toBeCloseTo(150 * unit, 12);
        layer.onRemove(map as never, {} as never);
    });
    describe('scheduling', () => {
        function liveMap() {
            const handlers = new Map<string, (event: unknown) => void>();
            const map = {
                ...fakeMap([point('1', 174, -41, 100)]),
                getLayer: (id: string) => (id === 'a-icon-elevated' ? { source: 'a' } : undefined),
                getTerrain: () => ({ source: 's', exaggeration: 1 }),
                getGlobalState: () => ({ terrainExaggeration: 1 }),
                queryTerrainElevation: () => 40,
                triggerRepaint: vi.fn(),
                on: vi.fn((type: string, fn: (event: unknown) => void) => handlers.set(type, fn)),
                off: vi.fn(),
                fire: (type: string, event: unknown = {}) => handlers.get(type)?.(event),
            };
            return map;
        }

        it('rebuilds once on idle after a change and not again until something changes', () => {
            vi.useFakeTimers();
            const map = liveMap();
            const layer = layerOn(map);

            map.fire('idle');
            expect(map.queryRenderedFeatures).toHaveBeenCalledTimes(1);
            map.fire('idle');
            vi.advanceTimersByTime(5000);
            expect(map.queryRenderedFeatures).toHaveBeenCalledTimes(1);

            map.fire('move');
            vi.advanceTimersByTime(250);
            expect(map.queryRenderedFeatures).toHaveBeenCalledTimes(2);
            map.fire('idle');
            expect(map.queryRenderedFeatures).toHaveBeenCalledTimes(3);
            map.fire('idle');
            expect(map.queryRenderedFeatures).toHaveBeenCalledTimes(3);

            layer.onRemove(map as never, {} as never);
            vi.useRealTimers();
        });

        it('waits for idle after new data in a stem source and ignores other sources', () => {
            vi.useFakeTimers();
            const map = liveMap();
            const layer = layerOn(map);
            map.fire('idle');
            map.queryRenderedFeatures.mockClear();

            map.fire('sourcedata', { sourceId: 'basemap' });
            map.fire('idle');
            vi.advanceTimersByTime(5000);
            expect(map.queryRenderedFeatures).not.toHaveBeenCalled();

            map.fire('sourcedata', { sourceId: 'a' });
            vi.advanceTimersByTime(500);
            expect(map.queryRenderedFeatures).not.toHaveBeenCalled();
            map.fire('idle');
            expect(map.queryRenderedFeatures).toHaveBeenCalledTimes(1);
            vi.advanceTimersByTime(5000);
            expect(map.queryRenderedFeatures).toHaveBeenCalledTimes(1);

            map.fire('sourcedata', { sourceId: 'a' });
            vi.advanceTimersByTime(1000);
            expect(map.queryRenderedFeatures).toHaveBeenCalledTimes(2);

            layer.onRemove(map as never, {} as never);
            vi.useRealTimers();
        });
    });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addHover } from './hover.ts';

function fakeMap(layers: string[]) {
    const handlers = new Map<string, Set<(event: unknown) => void>>();
    const map = {
        hits: [] as string[],
        moving: false,
        on: vi.fn((type: string, fn: (event: unknown) => void) => {
            if (!handlers.has(type)) handlers.set(type, new Set());
            handlers.get(type)?.add(fn);
        }),
        off: vi.fn((type: string, fn: (event: unknown) => void) => handlers.get(type)?.delete(fn)),
        fire: (type: string) => {
            for (const fn of Array.from(handlers.get(type) ?? [])) fn({ point: { x: 1, y: 2 } });
        },
        listeners: (type: string) => handlers.get(type)?.size ?? 0,
        isMoving: () => map.moving,
        getLayer: (id: string) => (layers.includes(id) ? {} : undefined),
        queryRenderedFeatures: vi.fn((_point: unknown, opts: { layers: string[] }) => {
            return map.hits.filter((id) => opts.layers.includes(id)).map((id) => ({ id, layer: { id } }));
        }),
    };
    return map;
}

describe('addHover', () => {
    let frames: Array<() => void>;
    const frame = () => frames.splice(0).forEach((fn) => fn());

    beforeEach(() => {
        frames = [];
        vi.stubGlobal('requestAnimationFrame', (fn: () => void) => frames.push(fn));
        vi.stubGlobal('cancelAnimationFrame', () => { frames = []; });
    });

    afterEach(() => vi.unstubAllGlobals());

    it('hit-tests once per frame for every target and routes features by layer', () => {
        const map = fakeMap(['a', 'b', 'c']);
        const first = { layerIds: ['a', 'b'], enter: vi.fn(), move: vi.fn(), leave: vi.fn() };
        const second = { layerIds: ['c', 'gone'], enter: vi.fn(), move: vi.fn(), leave: vi.fn() };
        addHover(map as never, first);
        addHover(map as never, second);

        map.hits = ['a', 'b'];
        map.fire('mousemove');
        map.fire('mousemove');
        map.fire('mousemove');
        frame();

        expect(map.queryRenderedFeatures).toHaveBeenCalledTimes(1);
        expect(map.queryRenderedFeatures).toHaveBeenCalledWith({ x: 1, y: 2 }, { layers: ['a', 'b', 'c'] });
        expect(first.enter).toHaveBeenCalledTimes(1);
        expect(first.move.mock.calls[0][0].map((f: { id: string }) => f.id)).toEqual(['a', 'b']);
        expect(second.enter).not.toHaveBeenCalled();

        map.hits = ['c'];
        map.fire('mousemove');
        frame();

        expect(first.enter).toHaveBeenCalledTimes(1);
        expect(first.leave).toHaveBeenCalledTimes(1);
        expect(second.enter).toHaveBeenCalledTimes(1);
        expect(first.leave.mock.invocationCallOrder[0]).toBeLessThan(second.enter.mock.invocationCallOrder[0]);
    });

    it('leaves when the pointer leaves the map and does not test while the map moves', () => {
        const map = fakeMap(['a']);
        const target = { layerIds: ['a'], enter: vi.fn(), leave: vi.fn() };
        addHover(map as never, target);

        map.hits = ['a'];
        map.moving = true;
        map.fire('mousemove');
        frame();
        expect(map.queryRenderedFeatures).not.toHaveBeenCalled();

        map.moving = false;
        map.fire('mousemove');
        frame();
        expect(target.enter).toHaveBeenCalledTimes(1);

        map.fire('mouseout');
        expect(target.leave).toHaveBeenCalledTimes(1);
        map.fire('mouseout');
        expect(target.leave).toHaveBeenCalledTimes(1);
    });

    it('stops listening once the last target is removed', () => {
        const map = fakeMap(['a', 'b']);
        const removeFirst = addHover(map as never, { layerIds: ['a'] });
        const removeSecond = addHover(map as never, { layerIds: ['b'] });
        expect(map.listeners('mousemove')).toBe(1);

        removeFirst();
        expect(map.listeners('mousemove')).toBe(1);
        removeSecond();
        expect(map.listeners('mousemove')).toBe(0);
        expect(map.listeners('mouseout')).toBe(0);
    });
});

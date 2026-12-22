import { describe, expect, it } from 'vitest';
import { ARC, arcSectors, fitOffset, ringSectors, sectorBounds, sectorCenter, sectorMiddle, sectorPath } from './geometry.ts';

describe('radial geometry', () => {
    it('runs clockwise from the left, or top to bottom for a pair', () => {
        expect(ringSectors(4).map(sectorMiddle)).toEqual([270, 0, 90, 180]);
        expect(ringSectors(5).map(sectorMiddle)).toEqual([270, 342, 54, 126, 198]);
        expect(ringSectors(2).map(sectorMiddle)).toEqual([0, 180]);
        expect(sectorCenter(ringSectors(2)[0])).toEqual({ x: 0, y: -73 });
    });

    it('fans out centred on the parent, reading top to bottom on either side', () => {
        const ring = ringSectors(5);
        for (const parent of [ring[0], ring[3]]) {
            const arc = arcSectors(parent, 3);
            expect(sectorMiddle(arc[1])).toBeCloseTo(sectorMiddle(parent));
            const ys = arc.map((sector) => sectorCenter(sector).y);
            expect(ys).toEqual([...ys].sort((a, b) => a - b));
        }

        const below = arcSectors(ringSectors(2)[1], 2).map((sector) => sectorCenter(sector).x);
        expect(below[0]).toBeLessThan(below[1]);
    });

    it('produces finite paths for every ring size', () => {
        for (let count = 1; count <= 8; count++) {
            for (const sector of ringSectors(count)) {
                expect(sectorPath(sector)).toMatch(/^M[^N]*Z$/);
            }
        }
    });

    it('only offsets a menu that overflows an on screen anchor', () => {
        const size = { width: 390, height: 800 };
        const bounds = sectorBounds(ringSectors(5));

        expect(fitOffset(bounds, { x: 195, y: 400 }, size)).toEqual({ x: 0, y: 0 });
        expect(fitOffset(bounds, { x: 0, y: 400 }, size).x).toBeCloseTo(120, 0);
        expect(fitOffset(bounds, { x: 195, y: 800 }, size).y).toBeCloseTo(-120, 0);
        expect(fitOffset(bounds, { x: -10, y: 400 }, size)).toEqual({ x: 0, y: 0 });

        const open = sectorBounds([...ringSectors(6), ...arcSectors(ringSectors(6)[0], 2)]);
        expect(open.left).toBeCloseTo(-ARC.outer, 0);
        expect(fitOffset(open, { x: 150, y: 400 }, size).x).toBeCloseTo(28, 0);
    });
});

import { describe, expect, it } from 'vitest';
import { layoutMarkers, type ViewedPoint } from '../components/util/video/marker-layout.ts';

function point(callsign: string, x: number, y: number): ViewedPoint {
    return { id: callsign, callsign, path: '/', x, y };
}

describe('layoutMarkers', () => {
    it('places a point in the picture in pixels', () => {
        const [marker] = layoutMarkers([point('Shed', 0, 0)], 800, 450);

        expect(marker).toMatchObject({ x: 400, y: 225, label: { x: 409, y: 219, anchor: 'start' } });
        expect(marker.pointing).toBeUndefined();
    });

    it('puts an arrow on the edge for a point just outside, and drops one far outside', () => {
        const markers = layoutMarkers([point('Left', -1.2, 0), point('Far', 3, 0)], 800, 450);

        expect(markers).toHaveLength(1);
        expect(markers[0]).toMatchObject({ id: 'Left', x: 10, y: 225, pointing: 180 });
    });

    it('turns a label inwards at the right edge', () => {
        const [marker] = layoutMarkers([point('Command post', 0.98, 0)], 800, 450);

        expect(marker.label?.anchor).toBe('end');
    });

    it('moves a label out of the way, then leaves it off, where labels would run into each other', () => {
        const markers = layoutMarkers(['One', 'Two', 'Three', 'Four'].map((name) => point(name, 0, 0)), 800, 450);

        expect(markers.map((m) => m.label?.y)).toEqual([219, 243, 203, undefined]);
    });

    it('keeps callsigns off other markers', () => {
        // The second point sits where the first one's callsign would go
        const [first] = layoutMarkers([point('Command post', 0, 0), point('Post', 0.08, -0.04)], 800, 450);

        expect(first.label?.y).toBe(243);
    });

    it('keeps the points nearest the middle when there are many', () => {
        const many = Array.from({ length: 100 }, (_, i) => point(`P${i}`, i / 101, 0));
        const markers = layoutMarkers(many, 800, 450);

        expect(markers).toHaveLength(40);
        expect(markers[0].id).toBe('P0');
    });

    it('draws nothing before the picture has a size', () => {
        expect(layoutMarkers([point('Shed', 0, 0)], 0, 0)).toEqual([]);
    });
});

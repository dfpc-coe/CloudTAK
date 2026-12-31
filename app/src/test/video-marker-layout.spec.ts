import { describe, expect, it } from 'vitest';
import { layoutMarkers, type ViewedPoint } from '../components/util/video/marker-layout.ts';

function point(callsign: string, x: number, y: number): ViewedPoint {
    return { id: callsign, callsign, x, y };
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

    it('shows the start of a callsign too long for either side of its marker', () => {
        const [marker] = layoutMarkers([point('A callsign of thirty characters', 0.15, 0)], 350, 200);

        expect(marker.label).toMatchObject({ anchor: 'start' });
        expect(marker.label!.x).toBeGreaterThanOrEqual(0);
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

    it('keeps a callsign clear of its icon', () => {
        const image = { href: 'data:,', width: 32, height: 32 };
        const [marker] = layoutMarkers([{ ...point('Shed', 0, 0), image }], 800, 450);

        expect(marker).toMatchObject({ at: { x: 400, y: 225 }, label: { x: 419, anchor: 'start' } });
    });

    it('draws the icon of a point off the picture just inside its arrow', () => {
        const image = { href: 'data:,', width: 32, height: 32 };
        const [marker] = layoutMarkers([{ ...point('Left', -1.2, 0), image }], 800, 450);

        expect(marker).toMatchObject({ x: 10, y: 225, at: { x: 36, y: 225 }, label: { x: 55, anchor: 'start' } });
    });

    it('keeps an icon whole in a corner of the picture', () => {
        const image = { href: 'data:,', width: 32, height: 32 };
        const [marker] = layoutMarkers([{ ...point('Corner', 1.4, 1.4), image }], 800, 450);

        expect(marker.at.x).toBeLessThanOrEqual(800 - 16);
        expect(marker.at.y).toBeLessThanOrEqual(450 - 16);
    });

    it('shrinks icons on a small picture, as on a phone, but not below a readable size', () => {
        const image = { href: 'data:,', width: 30, height: 20 };
        const at = (width: number) => layoutMarkers([{ ...point('Shed', 0, 0), image }], width, width * 9 / 16)[0].image;

        expect(at(1000)).toEqual({ href: 'data:,', width: 30, height: 20 });
        expect(at(576)).toEqual({ href: 'data:,', width: 24, height: 16 });
        expect(at(300)).toEqual({ href: 'data:,', width: 18, height: 12 });
    });

    it('draws nothing before the picture has a size', () => {
        expect(layoutMarkers([point('Shed', 0, 0)], 0, 0)).toEqual([]);
    });
});

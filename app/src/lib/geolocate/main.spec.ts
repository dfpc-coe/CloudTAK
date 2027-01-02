import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Map as MapLibreMap } from 'maplibre-gl';

type FakeMarker = { options: Record<string, unknown>; element: HTMLElement; rotation?: number };
const markers = vi.hoisted(() => [] as FakeMarker[]);
const added = vi.hoisted(() => [] as string[]);

vi.mock('maplibre-gl', () => ({
    LngLat: class {
        constructor(public lng: number, public lat: number) {}
        distanceTo() { return 100; }
    },
    Marker: class {
        element: HTMLElement;
        rotation?: number;
        constructor(public options: { element: HTMLElement }) {
            this.element = options.element;
            markers.push(this);
        }
        setLngLat() { return this; }
        setRotation(rotation: number) { this.rotation = rotation; return this; }
        addTo() { added.push(this.element.className); return this; }
        remove() { return this; }
    }
}));

import GeolocateControl from './main.ts';
import { SELF_ARROW_COLOR } from './self-arrow.ts';

const map = { on: () => undefined, off: () => undefined, project: () => ({ x: 0, y: 0 }), unproject: () => ({}) } as unknown as MapLibreMap;
const here = { lng: 174.77, lat: -41.28 };

function setup(onClick?: () => void) {
    const control = new GeolocateControl({ onClick });
    control.onAdd(map);
    const marker = markers.find((m) => m.element.classList.contains('cloudtak-geolocate-puck'))!;
    return {
        control,
        marker,
        arrow: marker.element.querySelector<SVGPathElement>('.cloudtak-geolocate-arrow path')!,
        cone: marker.element.querySelector<HTMLElement>('.cloudtak-geolocate-heading')!
    };
}

beforeEach(() => {
    markers.splice(0);
    added.splice(0);
});

describe('GeolocateControl, your own position', () => {
    it('is a light blue arrow aligned to the map, whatever the team colour', () => {
        const { control, marker, arrow } = setup();
        control.setTeam('White');
        control.setLocation(here, 10);

        expect(arrow.getAttribute('fill')).toBe(SELF_ARROW_COLOR);
        expect(marker.options).toMatchObject({ rotationAlignment: 'map', pitchAlignment: 'map' });
    });

    it('turns to the heading, and points north with no cone without one', () => {
        const { control, marker, cone } = setup();
        control.setLocation(here, 10);
        expect(marker.rotation).toBe(0);
        expect(cone.style.display).toBe('none');

        control.setHeading(135);
        expect(marker.rotation).toBe(135);
        expect(cone.style.display).toBe('');

        control.setHeading(null);
        expect(marker.rotation).toBe(0);
        expect(cone.style.display).toBe('none');
    });

    it('ignores the compass for a location set by hand', () => {
        const { control, marker, cone } = setup();
        control.setHeading(135);
        control.setLocation(here, 0, true);

        expect(marker.rotation).toBe(0);
        expect(cone.style.display).toBe('none');

        control.setHeading(200);
        expect(marker.rotation).toBe(0);

        control.setLocation(here, 5);
        expect(marker.rotation).toBe(200);
        expect(cone.style.display).toBe('');
    });

    it('is drawn over its accuracy circle', () => {
        const { control } = setup();
        control.setLocation(here, 10);
        expect(added).toEqual(['cloudtak-geolocate-accuracy-circle', 'cloudtak-geolocate-puck']);
    });

    it('still opens your own details when tapped', () => {
        const onClick = vi.fn();
        const { marker } = setup(onClick);
        marker.element.click();
        expect(onClick).toHaveBeenCalledOnce();
    });
});

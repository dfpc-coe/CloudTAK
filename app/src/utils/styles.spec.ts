import { describe, expect, it } from 'vitest';
import type { SymbolLayerSpecification } from 'maplibre-gl';
import styles, { IN_3D, courseFilter, iconRotation } from './styles.ts';

const layers = styles('ov', { icons: true, course: true, group: true });
const byId = (id: string) => layers.find((l) => l.id === id) as SymbolLayerSpecification | undefined;

describe('styles course direction', () => {
    it('draws the course in 3D as a map-aligned arrow that only exists while 3D is on', () => {
        const flat = byId('ov-course-flat')!;
        expect(flat.layout?.['icon-image']).toEqual('course-flat');
        expect(flat.layout?.['icon-rotation-alignment']).toEqual('map');
        expect(flat.layout?.['icon-pitch-alignment']).toEqual('map');
        expect(flat.layout?.['icon-rotate']).toEqual(['get', 'course']);
        expect(flat.filter).toContainEqual(IN_3D);
        expect(flat.filter).toContainEqual(['has', 'course']);
    });

    it('shows the flat arrow for every unit with a course, not only grouped ones', () => {
        expect(JSON.stringify(byId('ov-course-flat')!.filter)).not.toContain('"group"');
    });

    it('draws the flat arrow below the unit icons and never lets it block other symbols', () => {
        const index = (id: string) => layers.findIndex((l) => l.id === id);
        expect(index('ov-course-flat')).toBeLessThan(index('ov-icon'));
        expect(byId('ov-course-flat')!.layout?.['icon-ignore-placement']).toBe(true);
    });

    it('hides the screen-aligned arrow while 3D is on', () => {
        expect(byId('ov-course')!.filter).toContainEqual(['!', IN_3D]);
    });

    it('turns the screen-aligned arrow with the map but keeps the icons upright on the screen', () => {
        expect(byId('ov-course')!.layout?.['icon-rotation-alignment']).toEqual('map');
        // A map-aligned icon would turn with the map, ending up sideways or upside down
        expect(byId('ov-icon')!.layout?.['icon-rotation-alignment']).toBeUndefined();
    });

    it('stops rotating the icons while 3D is on', () => {
        expect(iconRotation(true)).toEqual(['case', IN_3D, 0, ['get', 'course']]);
        expect(iconRotation(false)).toBe(0);
        expect(byId('ov-icon')!.layout?.['icon-rotate']).toEqual(iconRotation(true));
        const upright = styles('ov', { icons: true, rotateIcons: false }).find((l) => l.id === 'ov-icon') as SymbolLayerSpecification;
        expect(upright.layout?.['icon-rotate']).toBe(0);
    });

    it('builds the same course filter for the style and for the rotation setting', () => {
        expect(byId('ov-course')!.filter).toEqual(courseFilter(true));
        expect(courseFilter(true) as unknown[]).toContainEqual(['has', 'group']);
        expect(courseFilter(false) as unknown[]).not.toContainEqual(['has', 'group']);
        // The filter set by the rotation setting keeps the zoom limits and the horizon cut-off
        expect(JSON.stringify(courseFilter(true))).toContain('minzoom');
        expect(JSON.stringify(courseFilter(true))).toContain('distance-from-camera');
    });

    it('adds no flat arrow without the course option', () => {
        expect(styles('ov', { icons: true }).some((l) => l.id.includes('course'))).toBe(false);
    });
});

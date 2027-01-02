import { describe, expect, it } from 'vitest';
import type { SymbolLayerSpecification } from 'maplibre-gl';
import styles, { IN_3D, courseFilter, iconRotation } from './styles.ts';

const layers = styles('ov', { icons: true, course: true, labels: { size: 12 }, group: true });
const byId = (id: string) => layers.find((l) => l.id === id) as SymbolLayerSpecification | undefined;

describe('styles elevation variants', () => {
    for (const base of ['ov-icon', 'ov-course', 'ov-text-point']) {
        it(`${base} is split into a ground layer and an elevated layer`, () => {
            const ground = byId(base)!;
            const elevated = byId(`${base}-elevated`)!;
            expect(ground.filter).toContainEqual(['!', ['has', 'elevation']]);
            expect(elevated.filter).toContainEqual(['has', 'elevation']);
            expect(ground.layout?.['symbol-height-offset']).toBeUndefined();
            expect(elevated.layout?.['symbol-height-anchor']).toEqual('absolute');
        });
    }

    it('scales the elevated offset by the terrain exaggeration and only while 3D is on', () => {
        const offset = byId('ov-icon-elevated')!.layout!['symbol-height-offset'];
        expect(JSON.stringify(offset)).toContain('"global-state","3d"');
        expect(JSON.stringify(offset)).toContain('"global-state","terrainExaggeration"');
    });

    it('draws a ground marker under elevated icons that is hidden while 3D is off', () => {
        const ground = byId('ov-elevated-ground');
        expect(ground?.type).toEqual('symbol');
        expect(ground?.filter).toContainEqual(['has', 'elevation']);
        expect(ground?.filter).toContainEqual(['has', 'icon']);
        expect(ground?.layout?.['symbol-height-offset']).toBeUndefined();
        expect(JSON.stringify(ground?.paint?.['icon-opacity'])).toContain('"global-state","3d"');
        expect(layers.findIndex((l) => l.id === 'ov-elevated-ground')).toBeLessThan(layers.findIndex((l) => l.id === 'ov-icon'));
        expect(styles('ov', {}).some((l) => l.id === 'ov-elevated-ground')).toBe(false);
    });

    it('hides the ground marker with its icon beyond the horizon', () => {
        const horizon = (id: string) => JSON.stringify(byId(id)!.filter).includes('distance-from-camera');
        expect(horizon('ov-icon-elevated')).toBe(true);
        expect(horizon('ov-elevated-ground')).toBe(true);

        const always = styles('ov', { icons: true, horizon: false });
        expect(JSON.stringify(always.find((l) => l.id === 'ov-elevated-ground'))).not.toContain('distance-from-camera');
    });

    it('keeps the other layers (such as group markers) un-elevated', () => {
        expect(byId('ov-group-elevated')).toBeUndefined();
        expect(byId('ov-icon')!.layout!['icon-image']).toEqual(byId('ov-icon-elevated')!.layout!['icon-image']);
    });
});

describe('styles course direction in 3D', () => {
    const flat = (id = 'ov-course-flat') => byId(id)!;
    it('draws the course as a map-aligned arrow that only exists while 3D is on', () => {
        const layer = flat();
        expect(layer.layout?.['icon-image']).toEqual('course-flat');
        expect(layer.layout?.['icon-rotation-alignment']).toEqual('map');
        expect(layer.layout?.['icon-pitch-alignment']).toEqual('map');
        expect(layer.layout?.['icon-rotate']).toEqual(['get', 'course']);
        expect(layer.filter).toContainEqual(IN_3D);
        expect(layer.filter).toContainEqual(['has', 'course']);
    });
    it('hides the flat arrow beyond the horizon like the icon it belongs to', () => {
        expect(JSON.stringify(flat().filter)).toContain('distance-from-camera');
        expect(JSON.stringify(flat('ov-course-flat-elevated').filter)).toContain('distance-from-camera');
    });

    it('shows the flat arrow for every unit with a course, not only grouped ones', () => {
        expect(JSON.stringify(flat().filter)).not.toContain('"group"');
        const ungrouped = styles('ov', { icons: true, course: true, rotateIcons: false }).find((l) => l.id === 'ov-course-flat') as SymbolLayerSpecification;
        expect(JSON.stringify(ungrouped.filter)).not.toContain('"group"');
    });
    it('puts the flat arrow at the symbol height for elevated units', () => {
        expect(flat().filter).toContainEqual(['!', ['has', 'elevation']]);
        expect(flat('ov-course-flat-elevated').filter).toContainEqual(['has', 'elevation']);
        expect(flat('ov-course-flat-elevated').layout?.['symbol-height-anchor']).toEqual('absolute');
    });
    it('draws the flat arrow below the unit icons and never lets it block other symbols', () => {
        const index = (id: string) => layers.findIndex((l) => l.id === id);
        expect(index('ov-course-flat')).toBeLessThan(index('ov-icon'));
        expect(index('ov-course-flat-elevated')).toBeLessThan(index('ov-icon-elevated'));
        expect(flat().layout?.['icon-ignore-placement']).toBe(true);
    });
    it('hides the screen-aligned arrow while 3D is on', () => {
        expect(byId('ov-course')!.filter).toContainEqual(['!', IN_3D]);
        expect(byId('ov-course-elevated')!.filter).toContainEqual(['!', IN_3D]);
    });
    it('stops rotating the icons while 3D is on', () => {
        expect(iconRotation(true)).toEqual(['case', IN_3D, 0, ['get', 'course']]);
        expect(iconRotation(false)).toBe(0);
        expect(byId('ov-icon')!.layout?.['icon-rotate']).toEqual(iconRotation(true));
        const upright = styles('ov', { icons: true, rotateIcons: false }).find((l) => l.id === 'ov-icon') as SymbolLayerSpecification;
        expect(upright.layout?.['icon-rotate']).toBe(0);
    });
    it('builds the course filter from the helper', () => {
        expect(byId('ov-course')!.filter).toEqual([...courseFilter(true), ['!', ['has', 'elevation']]]);
        expect(courseFilter(true) as unknown[]).toContainEqual(['has', 'group']);
        expect(courseFilter(false) as unknown[]).not.toContainEqual(['has', 'group']);
        // The filter set by the rotation setting keeps the zoom limits and the horizon cut-off
        expect(JSON.stringify(courseFilter(true))).toContain('minzoom');
        expect(JSON.stringify(courseFilter(true))).toContain('distance-from-camera');
    });
    it('adds no flat arrow without the course option', () => {
        expect(styles('ov', { icons: true }).some((l) => l.id.includes('course'))).toBe(false);
    });
    it('turns the screen-aligned arrow with the map but keeps the icons upright on the screen', () => {
        for (const id of ['ov-course', 'ov-course-elevated']) {
            expect(byId(id)!.layout?.['icon-rotation-alignment']).toEqual('map');
        }
        // A map-aligned icon would turn with the map, ending up sideways or upside down
        for (const id of ['ov-icon', 'ov-icon-elevated']) {
            expect(byId(id)!.layout?.['icon-rotation-alignment']).toBeUndefined();
        }
    });
});

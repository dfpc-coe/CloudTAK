import { describe, expect, it } from 'vitest';
import type { SymbolLayerSpecification } from 'maplibre-gl';
import styles from './styles.ts';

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

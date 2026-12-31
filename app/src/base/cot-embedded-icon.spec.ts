import { describe, expect, it } from 'vitest';
import { createExpression } from '@maplibre/maplibre-gl-style-spec';
import type { SymbolLayerSpecification } from 'maplibre-gl';
import type { Feature } from '../types.ts';
import COT, { OriginMode, renderedIconImage } from './cot.ts';
import { renderMissionFeature } from './subscription-feature.ts';
import styles from '../utils/styles.ts';

const FIRST = 'base64://iVBORw0KGgo-first_icon';
const SECOND = 'base64://iVBORw0KGgo-second_icon';

function feature(props: Partial<Feature['properties']>): Feature {
    return {
        id: 'embedded',
        type: 'Feature',
        path: '/',
        properties: { id: 'embedded', type: 'a-f-G', 'marker-color': '#FF0000', ...props },
        geometry: { type: 'Point', coordinates: [0, 0] }
    } as Feature;
}

describe('embedded icon rendering', () => {
    it('is not recoloured by marker-color, in either the helper or the map style', () => {
        const feat = feature({ icon: FIRST });
        expect(renderedIconImage(feat.properties)).toEqual(FIRST);

        const layer = styles('test', { icons: true }).find((l) => l.id === 'test-icon') as SymbolLayerSpecification;
        const parsed = createExpression(layer.layout!['icon-image'], 'layers[0].layout.icon-image');
        if (parsed.result === 'error') throw new Error('icon-image did not parse');

        const image = parsed.value.evaluate({ zoom: 10 }, { type: 1, properties: feat.properties });
        expect(String(image)).toEqual(FIRST);
    });

    it('re-renders when an existing UID sends a different image', async () => {
        const cot = new COT(feature({ icon: FIRST }), { mode: OriginMode.MISSION }, { skipSave: true });

        const changed = await cot.update({ properties: { ...cot.properties, icon: SECOND } }, { skipSave: true });

        expect(changed).toBe(true);
        expect(cot.as_rendered().properties?.icon).toEqual(SECOND);
    });

    it('is carried onto Data Sync mission features unchanged', () => {
        expect(renderMissionFeature(feature({ icon: FIRST })).properties.icon).toEqual(FIRST);
    });
});

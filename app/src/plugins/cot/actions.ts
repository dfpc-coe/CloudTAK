import { h, toRaw } from 'vue';
import type { FunctionalComponent } from 'vue';
import { v4 as randomUUID } from 'uuid';
import { lineString as turfLineString, point as turfPoint } from '@turf/helpers';
import nearestPointOnLine from '@turf/nearest-point-on-line';
import lineSplit from '@turf/line-split';
import router from '../../router.ts';
import { useMapStore } from '../../stores/map.ts';
import { copyFeatureToClipboard, readFeatureFromClipboard } from '../../stores/device/clipboard.ts';
import type { FeatureActionContext } from '../../stores/modules/feature-actions.ts';
import type { Feature } from '../../types.ts';

export const IconBuffer: FunctionalComponent<{ size: number; stroke: string }> = ({ size, stroke }) => h('svg', {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': stroke,
}, [
    h('circle', { cx: 12, cy: 12, r: 4 }),
    h('circle', { cx: 12, cy: 12, r: 9 })
]);
IconBuffer.props = ['size', 'stroke'];

export function isLocked(ctx: FeatureActionContext<'cot'>): boolean {
    return useMapStore().locked.at(-1) === ctx.subject.cot.id;
}

export function toggleLock(ctx: FeatureActionContext<'cot'>): void {
    const mapStore = useMapStore();

    if (isLocked(ctx)) {
        mapStore.locked = mapStore.locked.filter((id) => id !== ctx.subject.cot.id);
    } else {
        mapStore.locked.push(ctx.subject.cot.id);
    }
}

export async function remove(ctx: FeatureActionContext<'cot'>): Promise<void> {
    const mapStore = useMapStore();
    const route = router.currentRoute.value;

    if (route.name === 'home-menu-cot' && route.params.uid === ctx.subject.cot.id) {
        void router.push('/');
    }

    await mapStore.worker.db.remove(ctx.subject.cot.id, { mission: true });
    await mapStore.refresh();
}

export async function copy(ctx: FeatureActionContext<'cot'>): Promise<void> {
    const cot = ctx.subject.cot;

    await copyFeatureToClipboard({
        id: cot.id,
        type: 'Feature',
        path: cot.path || '/',
        properties: cot.properties,
        geometry: cot.geometry
    } as Feature);
}

export async function split(ctx: FeatureActionContext<'cot'>): Promise<void> {
    const mapStore = useMapStore();
    const cot = ctx.subject.cot;

    if (cot.geometry.type !== 'LineString') throw new Error('Can only split LineString geometries');

    const line = turfLineString(cot.geometry.coordinates as [number, number][]);
    if (!ctx.lngLat) throw new Error('Cannot determine where to split');

    const snapped = nearestPointOnLine(line, turfPoint([ctx.lngLat.lng, ctx.lngLat.lat]));
    const parts = lineSplit(line, snapped);

    if (parts.features.length < 2) {
        throw new Error('Cannot split: click point is too close to a line endpoint');
    }

    const now = new Date().toISOString();

    const features = parts.features.slice(0, 2).map((part, i): Feature => {
        const id = randomUUID();

        return {
            id,
            type: 'Feature',
            path: cot.path || '/',
            properties: {
                ...cot.properties,
                id,
                callsign: `${cot.properties.callsign} (${i + 1})`,
                time: now,
                start: now,
            },
            geometry: { type: 'LineString', coordinates: part.geometry.coordinates }
        };
    });

    await mapStore.worker.db.remove(cot.id, { mission: true });
    for (const feature of features) {
        await mapStore.worker.db.add(feature, { authored: true });
    }
    await mapStore.refresh();
}

export async function create(ctx: FeatureActionContext<'point'>): Promise<void> {
    const mapStore = useMapStore();

    await mapStore.worker.db.add(toRaw(ctx.subject.feature) as Feature, {
        authored: true,
        skipMissionLookup: true
    });

    await mapStore.refresh();
}

export async function paste(ctx: FeatureActionContext<'point'>): Promise<void> {
    const mapStore = useMapStore();

    const feat = await readFeatureFromClipboard();
    if (!feat) throw new Error('Clipboard does not contain a GeoJSON Point Feature');

    const id = randomUUID();
    const center = ctx.subject.coordinates.slice(0, 2);

    feat.id = id;
    feat.properties.id = id;
    feat.geometry = { type: 'Point', coordinates: center };
    feat.properties.center = center;
    // Pasted features are authored copies - archive so they survive going stale
    feat.properties.archived = true;

    await mapStore.worker.db.add(feat, {
        authored: true,
        skipMissionLookup: true
    });

    await mapStore.refresh();
}

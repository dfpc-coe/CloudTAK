<template>
    <Teleport :to='container'>
        <RadialRing
            v-if='menuItems.length'
            ref='ring'
            :items='menuItems'
            :offset='offset'
            :compact='appStore.isMobileDetected'
            @bounds='onBounds'
            @select='onSelect'
        />
    </Teleport>
</template>

<script setup lang='ts'>
import { nextTick, onMounted, onUnmounted, ref, shallowRef, useTemplateRef, watch } from 'vue';
import * as mapgl from 'maplibre-gl';
import RadialRing from './RadialRing.vue';
import type { RadialMenuItem } from './RadialRing.vue';
import { fitOffset } from './geometry.ts';
import type { Bounds, Point } from './geometry.ts';
import COT, { OriginMode } from '../../../base/cot.ts';
import { projectElevated } from '../../../utils/elevation-stems.ts';
import Subscription from '../../../base/subscription.ts';
import { useMapStore } from '../../../stores/map.ts';
import { useAppStore } from '../../../stores/app.ts';
import type { Feature } from '../../../types.ts';
import { resolveFeatureActions } from '../../../stores/modules/feature-actions.ts';
import type { FeatureAction, FeatureSubject } from '../../../stores/modules/feature-actions.ts';

const mapStore = useMapStore();
const appStore = useAppStore();

const emit = defineEmits<{
    close: [];
}>();

// MapLibre takes ownership of the popup content, so it is rendered into a detached element
const container = document.createElement('div');

const mode = mapStore.radial.mode;
const ring = useTemplateRef<InstanceType<typeof RadialRing>>('ring');
const menuItems = shallowRef<RadialMenuItem[]>([]);
const popup = shallowRef<mapgl.Popup>();
const cot = shallowRef<COT>();
const offset = ref<Point>({ x: 0, y: 0 });
let bounds: Bounds | undefined;
let actions: FeatureAction[] = [];
let subject: FeatureSubject | undefined;

const radialElevation = Number(mapStore.radial.cot?.properties?.elevation);
let lift: Point = { x: 0, y: 0 };

watch(() => cot.value?.geometry, (geometry) => {
    if (popup.value && geometry && geometry.type === 'Point') {
        popup.value.setLngLat(geometry.coordinates as [number, number]);
        elevate();
        fit();
    }
});

function elevation(): number | undefined {
    if (cot.value) return COT.renderedElevation(cot.value);
    return Number.isFinite(radialElevation) ? radialElevation : undefined;
}

// A Popup sits on the terrain, so it is offset up to where an elevated symbol is drawn
function elevate(): void {
    if (!popup.value) return;

    const lngLat = popup.value.getLngLat();
    const height = elevation();
    const raised = height === undefined ? null : projectElevated(lngLat.lng, lngLat.lat, height);
    const ground = raised && mapStore.map.project(lngLat);
    const next = raised && ground
        ? { x: Math.round(raised.x - ground.x), y: Math.round(raised.y - ground.y) }
        : { x: 0, y: 0 };

    if (next.x === lift.x && next.y === lift.y) return;
    lift = next;
    popup.value.setOffset([lift.x, lift.y]);
    fit();
}

let timer: ReturnType<typeof setInterval> | undefined;

// Guards the async mount flow: a rapid follow-up click can unmount this component while
// genMenuItems() is still awaiting worker data, otherwise leaving an orphaned popup on the map.
let cancelled = false;

onUnmounted(() => {
    cancelled = true;
    if (timer) clearInterval(timer);
    mapStore.map.off('moveend', fit);
    mapStore.map.off('resize', fit);
    mapStore.map.off('render', elevate);
    popup.value?.remove();
});

onMounted(async () => {
    // Snapshot the radial state at mount - the store can be cleared or
    // repointed by another click while the awaits below are in flight
    const radialCot = mapStore.radial.cot;
    const clicked = mapStore.radial.lngLat;

    if (!clicked) {
        emit('close');
        return;
    }

    let items: RadialMenuItem[];
    try {
        items = await genMenuItems(radialCot);
    } catch (err) {
        console.error('Failed to generate radial menu items', err);
        if (!cancelled) emit('close');
        return;
    }

    if (cancelled) return;

    const geometry = cot.value?.geometry;
    const lngLat: mapgl.LngLatLike = geometry?.type === 'Point'
        ? [geometry.coordinates[0], geometry.coordinates[1]]
        : clicked;

    popup.value = new mapgl.Popup({
        closeButton: false,
        closeOnClick: true,
        focusAfterOpen: false,
        maxWidth: 'none',
        anchor: 'center',
        className: 'radial-menu-popup'
    }).setLngLat(lngLat);

    elevate();

    menuItems.value = items;
    await nextTick();
    if (cancelled) return;

    popup.value
        .setDOMContent(container)
        .addTo(mapStore.map);
    ring.value?.focus();

    // Unmounting removes the popup, which must not close a menu that has since replaced this one
    popup.value.on('close', () => {
        if (!cancelled) emit('close');
    });

    mapStore.map.on('moveend', fit);
    mapStore.map.on('resize', fit);
    mapStore.map.on('render', elevate);

    timer = setInterval(async () => {
        if (cot.value) {
            const updated = await mapStore.worker.db.get(cot.value.properties.id || cot.value.id, {
                mission: true
            });
            if (updated) {
                cot.value = updated;
                if (subject?.kind === 'cot') subject.cot = updated;
            }
        }
    }, 500);
});

async function onSelect(id: string) {
    emit('close');
    await actions.find((action) => action.key === id)?.onClick?.();
}

function onBounds(value: Bounds) {
    bounds = value;
    fit();
}

function fit() {
    if (!popup.value || !bounds) return;

    const { clientWidth: width, clientHeight: height } = mapStore.map.getContainer();
    const anchor = mapStore.map.project(popup.value.getLngLat());
    offset.value = fitOffset(bounds, { x: anchor.x + lift.x, y: anchor.y + lift.y }, { width, height });
}

async function genMenuItems(radialCot: typeof mapStore.radial.cot): Promise<RadialMenuItem[]> {
    const lngLat = mapStore.radial.lngLat;
    if (!radialCot || !lngLat) return [];

    if (mode === 'cot') {
        cot.value = await mapStore.worker.db.get(String(radialCot.properties?.id), {
            mission: true
        });

        if (!cot.value) throw new Error('Could not find marker');

        const origin = cot.value.origin;

        let editable = origin.mode === OriginMode.CONNECTION;
        if (origin.mode === OriginMode.MISSION && origin.mode_id) {
            const sub = await Subscription.from(origin.mode_id);
            editable = Boolean(sub?.role?.permissions.includes('MISSION_WRITE'));
        }

        subject = { kind: 'cot', cot: cot.value, editable };
    } else if (mode === 'context') {
        subject = { kind: 'point', coordinates: [lngLat.lng, lngLat.lat], feature: radialCot as Feature };
    } else {
        subject = { kind: 'feature', feature: radialCot };
    }

    actions = await resolveFeatureActions({ surface: 'radial', subject, lngLat });

    const item = (action: FeatureAction): RadialMenuItem => {
        const items = actions.filter((child) => child.parent === action.key).map(item);

        return {
            id: action.key,
            label: action.label,
            icon: action.icon,
            danger: action.danger,
            items: items.length ? items : undefined
        };
    };

    return actions
        .filter((action) => !actions.some((parent) => parent.key === action.parent))
        .map(item)
        .filter((entry) => entry.items || actions.find((action) => action.key === entry.id)?.onClick);
}
</script>

<style>
.radial-menu-popup .maplibregl-popup-content {
    background: transparent;
    box-shadow: none;
    padding: 0;
    pointer-events: none;
    touch-action: manipulation;
}

.radial-menu-popup .maplibregl-popup-tip {
    display: none;
}
</style>

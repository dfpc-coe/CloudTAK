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
import { h, nextTick, onMounted, onUnmounted, ref, shallowRef, useTemplateRef, watch } from 'vue';
import type { FunctionalComponent } from 'vue';
import * as mapgl from 'maplibre-gl';
import {
    IconClipboard,
    IconCopy,
    IconGitFork,
    IconListDetails,
    IconLockPin,
    IconPencil,
    IconPencilPlus,
    IconPlayerPlay,
    IconQuestionMark,
    IconScissors,
    IconTrash,
} from '@tabler/icons-vue';
import RadialRing from './RadialRing.vue';
import type { RadialMenuItem } from './RadialRing.vue';
import { fitOffset } from './geometry.ts';
import type { Bounds, Point } from './geometry.ts';
import COT, { OriginMode } from '../../../base/cot.ts';
import { projectElevated } from '../../../utils/elevation-stems.ts';
import Subscription from '../../../base/subscription.ts';
import { useMapStore } from '../../../stores/map.ts';
import { useAppStore } from '../../../stores/app.ts';
import { canCutOverlayFeature } from '../util/featureCut.ts';
import { clipboardReadAccess, readFeatureFromClipboard } from '../../../stores/device/clipboard.ts';

const IconBuffer: FunctionalComponent<{ size: number; stroke: string }> = ({ size, stroke }) => h('svg', {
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

const mapStore = useMapStore();
const appStore = useAppStore();

const emit = defineEmits<{
    close: [];
    click: [event: string];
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
    if (cot.value) return COT.renderedElevation(cot.value.geometry);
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
            if (updated) cot.value = updated;
        }
    }, 500);
});

function onSelect(id: string) {
    emit('click', `${mode}:${id}`);
    emit('close');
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
    const view: RadialMenuItem = { id: 'view', label: 'Details', icon: IconListDetails };
    const items: RadialMenuItem[] = [];

    if (mode === 'cot') {
        if (!radialCot || !radialCot.properties) return [view];

        cot.value = await mapStore.worker.db.get(radialCot.properties.id, {
            mission: true
        });

        if (!cot.value) throw new Error('Could not find marker');

        const { origin, geometry, properties } = cot.value;

        let editable = origin.mode === OriginMode.CONNECTION;
        if (origin.mode === OriginMode.MISSION && origin.mode_id) {
            const sub = await Subscription.from(origin.mode_id);
            editable = Boolean(sub?.role?.permissions.includes('MISSION_WRITE'));
        }

        // User pucks/skittles cannot be edited
        if (editable && !cot.value.is_skittle) {
            items.push({ id: 'edit', label: 'Edit', icon: IconPencil });
        }

        if (editable) {
            items.push({ id: 'delete', label: 'Delete', icon: IconTrash, danger: true });
        }

        if (origin.mode === OriginMode.CONNECTION && geometry.type === 'Point') {
            items.push({ id: 'lock', label: 'Lock On', icon: IconLockPin });
        }

        if (properties.video) {
            items.push({ id: 'play', label: 'Play', icon: IconPlayerPlay });
        }

        const geometryItems: RadialMenuItem[] = [];
        if (geometry.type === 'LineString') {
            geometryItems.push({ id: 'geometry-split', label: 'Split', icon: IconScissors });
        }
        geometryItems.push({ id: 'geometry-buffer', label: 'Buffer', icon: IconBuffer });
        geometryItems.push({ id: 'copy', label: 'Copy', icon: IconCopy });
        items.push({ id: 'geometry-change', label: 'Transform', icon: IconGitFork, items: geometryItems });
        items.push(view);
    } else if (mode === 'feat') {
        if (canCutOverlayFeature(radialCot)) {
            items.push({ id: 'cut', label: 'Cut', icon: IconScissors });
        }
        items.push(view);
    } else if (mode === 'context') {
        items.push({ id: 'new', label: 'New', icon: IconPencilPlus });

        // Only inspect the clipboard when it can be read silently - with 'prompt'
        // access the read itself fires browser UI (Firefox's paste popup) over the
        // radial menu, so show the button and defer validation to the paste action
        const access = await clipboardReadAccess();
        if (access === 'granted' ? await readFeatureFromClipboard() : access === 'prompt') {
            items.push({ id: 'paste', label: 'Paste', icon: IconClipboard });
        }

        items.push({ id: 'info', label: 'Info', icon: IconQuestionMark });
    }

    return items;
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

<template>
    <div class='position-relative gps-panel-coordinates-box'>
        <TablerDropdown
            position='top-start'
            :width='240'
        >
            <template #default>
                <div
                    class='d-flex align-items-center gap-2 rounded'
                    :class='isNativePlatform() ? "" : "cursor-pointer cloudtak-hover"'
                    :title='coordSource === "gps" ? "GPS Location - Click to change format" : "Cursor Position - Click to change format"'
                >
                    <IconCursorText
                        v-if='coordSource === "cursor"'
                        class='flex-shrink-0 text-secondary'
                        :size='14'
                        stroke='1'
                    />
                    <span
                        ref='coordinates'
                        class='text-truncate gps-panel-coordinates'
                        style='font-variant-numeric: tabular-nums;'
                        data-test='coordinates'
                    >{{ formattedCoord }}</span>
                </div>
            </template>

            <template #dropdown>
                <li
                    v-if='!isNativePlatform()'
                    class='px-3 py-2'
                    @click.stop
                >
                    <TablerPillGroup
                        :model-value='coordSource'
                        :options='sourceOptions'
                        size='sm'
                        :full-width='true'
                        :rounded='true'
                        padding='px-1 py-0'
                        @update:model-value='coordSource = $event'
                    >
                        <template #option='{ option }'>
                            <IconCursorText
                                v-if='option.value === "cursor"'
                                :size='16'
                                stroke='1'
                            />
                            <IconCurrentLocation
                                v-else
                                :size='16'
                                stroke='1'
                            />
                            <span class='ms-1'>{{ option.label }}</span>
                        </template>
                    </TablerPillGroup>
                </li>
                <li
                    v-if='displayCoord'
                    class='px-3 py-2'
                    @click.stop='void copy()'
                >
                    <button
                        type='button'
                        class='btn btn-outline-secondary w-100 d-flex align-items-center justify-content-center gap-2'
                        data-test='copy'
                    >
                        <IconCopyCheck
                            v-if='copied'
                            :size='16'
                            stroke='1'
                        />
                        <IconCopy
                            v-else
                            :size='16'
                            stroke='1'
                        />
                        {{ copied ? 'Copied' : 'Copy' }}
                    </button>
                </li>
                <li
                    v-for='mode in COORD_MODES'
                    :key='mode.value'
                    class='tabler-dropdown__item cloudtak-hover cursor-pointer px-3 py-2 text-body'
                    :class='{ "tabler-dropdown__item--active": mapStore.coordFormat === mode.value }'
                    :data-test='`mode-${mode.value}`'
                    @click='void setCoordFormat(mode.value)'
                >
                    <span class='fw-semibold'>{{ mode.label }}</span>
                    <span class='text-secondary ms-2 small'>{{ mode.title }}</span>
                    <div
                        v-if='!locatedModes.has(mode.value)'
                        class='text-secondary small'
                        data-test='mode-unavailable'
                    >
                        Not defined at this location
                    </div>
                </li>
            </template>
        </TablerDropdown>
    </div>
</template>

<script setup lang='ts'>
import { ref, computed, watch, onMounted, onBeforeUnmount, useTemplateRef } from 'vue';
import type { MapMouseEvent } from 'maplibre-gl';
import { Clipboard } from '@capacitor/clipboard';
import { TablerDropdown, TablerPillGroup } from '@tak-ps/vue-tabler';
import {
    IconCopy,
    IconCopyCheck,
    IconCursorText,
    IconCurrentLocation
} from '@tabler/icons-vue';
import { formatCoordPair, coordModesAt, coordModeAt, COORD_MODES, type CoordMode } from '../../../utils/coordinateFormat.ts';
import { useMapStore } from '../../../stores/map.ts';
import { isNativePlatform } from '../../../utils/capacitor.ts';

const mapStore = useMapStore();

const coordSource = ref<string>('gps');

const copied = ref(false);
let copiedTimeout: ReturnType<typeof setTimeout> | undefined;

async function copy(): Promise<void> {
    await Clipboard.write({ string: formattedCoord.value });
    copied.value = true;

    if (copiedTimeout) clearTimeout(copiedTimeout);
    copiedTimeout = setTimeout(() => {
        copied.value = false;
    }, 1000);
}

// The cursor position is tracked here rather than in Map.vue so that a
// mousemove only re-renders this readout, not the whole map shell, and
// ref writes are throttled to one per animation frame
const cursorCoord = ref<{ lat: number; lng: number } | null>(null);

let pendingCoord: { lat: number; lng: number } | null = null;
let rafId: number | null = null;

function onMouseMove(e: MapMouseEvent): void {
    const lngLat = e.lngLat.wrap();

    pendingCoord = {
        lat: lngLat.lat,
        lng: lngLat.lng,
    };

    if (rafId === null) {
        rafId = requestAnimationFrame(() => {
            rafId = null;
            cursorCoord.value = pendingCoord;
        });
    }
}

function onMouseOut(): void {
    pendingCoord = null;

    if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
    }

    cursorCoord.value = null;
}

onMounted(() => {
    mapStore.map.on('mousemove', onMouseMove);
    mapStore.map.on('mouseout', onMouseOut);
});

onBeforeUnmount(() => {
    if (copiedTimeout) clearTimeout(copiedTimeout);

    if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
    }

    if (!mapStore._map) return;
    mapStore.map.off('mousemove', onMouseMove);
    mapStore.map.off('mouseout', onMouseOut);
});

const sourceOptions = [
    { value: 'cursor', label: 'Cursor' },
    { value: 'gps', label: 'GPS' }
];

const displayCoord = computed(() => {
    if (coordSource.value === 'gps') {
        return mapStore.gpsCoordinates;
    }

    return cursorCoord.value;
});

const locatedModes = computed(() => {
    const c = displayCoord.value;
    return new Set((c ? coordModesAt(c.lat, c.lng) : COORD_MODES).map((mode) => mode.value));
});

async function setCoordFormat(mode: CoordMode): Promise<void> {
    mapStore.coordFormat = mode;
    await mapStore.worker.profile.update({
        display_coordinate: mode
    });
}

const formattedCoord = computed(() => {
    const c = displayCoord.value;

    if (!c) return coordSource.value === 'cursor' ? 'Cursor Offscreen' : 'No GPS Fix';

    return formatCoordPair(
        c.lat,
        c.lng,
        coordModeAt(mapStore.coordFormat as CoordMode, c.lat, c.lng),
        5
    );
});

const coordinates = useTemplateRef<HTMLElement>('coordinates');

/**
 * A coordinate cut off can be read out wrong, so a format too long for the panel,
 * degrees with minutes and seconds say, is set smaller until all of it shows
 */
function fit(): void {
    const element = coordinates.value;
    if (!element) return;
    element.style.fontSize = '';
    const { clientWidth, scrollWidth } = element;
    if (scrollWidth <= clientWidth) return;
    const size = parseFloat(getComputedStyle(element).fontSize);
    // Down to the next tenth of a pixel, so rounding cannot leave the last character out
    element.style.fontSize = `${Math.floor(size * clientWidth / scrollWidth * 10) / 10}px`;
}

watch([formattedCoord, coordSource], fit, { flush: 'post' });

// The panel is narrower on a small screen, and changes width as the phone turns
let resizes: ResizeObserver | undefined;

onMounted(() => {
    fit();
    const box = coordinates.value?.parentElement;
    if (!box) return;
    resizes = new ResizeObserver(fit);
    resizes.observe(box);
});

onBeforeUnmount(() => resizes?.disconnect());
</script>

<style scoped>
/* The dropdown grows to fit its content, which would run past the panel and leave
 * nothing to measure the text against */
.gps-panel-coordinates-box :deep(.tabler-dropdown) {
    max-width: 100%;
}

.gps-panel-coordinates-box :deep(.tabler-dropdown > *) {
    min-width: 0;
}

.gps-panel-coordinates {
    font-size: 0.8rem;
    line-height: 1.25;
}
</style>

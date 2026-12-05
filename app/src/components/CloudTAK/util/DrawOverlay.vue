<template>
    <GenericBottomPane>
        <div
            v-if='header'
            class='card cloudtak-panel user-select-none'
        >
            <div class='card-header draw-header'>
                <component
                    :is='header.icon'
                    :size='24'
                    stroke='1'
                /><span class='mx-2'>{{ header.title }}</span>

                <div class='ms-auto btn-list'>
                    <TablerIconButton
                        v-if='hasOptions && appStore.isMobileDetected'
                        :title='opened ? "Close Settings" : "Open Settings"'
                        @click='opened = !opened'
                    >
                        <span class='d-flex align-items-center'>
                            <span>More</span>
                            <IconChevronDown
                                v-if='opened'
                                :size='24'
                                stroke='1'
                            />
                            <IconChevronUp
                                v-else
                                :size='24'
                                stroke='1'
                            />
                        </span>
                    </TablerIconButton>
                    <template v-if='hasHistory'>
                        <TablerIconButton
                            title='Undo'
                            :disabled='!mapStore.draw.canUndo'
                            @click='mapStore.draw.undo()'
                        >
                            <IconArrowBackUp
                                :size='24'
                                stroke='1'
                            />
                        </TablerIconButton>
                        <TablerIconButton
                            title='Redo'
                            :disabled='!mapStore.draw.canRedo'
                            @click='mapStore.draw.redo()'
                        >
                            <IconArrowForwardUp
                                :size='24'
                                stroke='1'
                            />
                        </TablerIconButton>
                    </template>
                    <TablerIconButton
                        :title='multiDrop ? "Done Dropping Points" : "Finish Drawing"'
                        :disabled='!multiDrop && !mapStore.draw.canFinish'
                        @click='mapStore.draw.finish()'
                    >
                        <IconCheck
                            :size='24'
                            stroke='1'
                        />
                    </TablerIconButton>
                    <TablerIconButton
                        title='Cancel Editing'
                        @click='mapStore.draw.stop()'
                    >
                        <IconX
                            :size='24'
                            stroke='1'
                        />
                    </TablerIconButton>
                </div>
            </div>
            <div
                v-if='mapStore.draw.mode === DrawToolMode.POINT'
                class='card-body draw-options d-flex align-items-stretch gap-2'
            >
                <CoordinateType
                    v-model='mapStore.draw.point.type'
                />
                <IconSelect
                    v-model='mapStore.draw.point.icon'
                    :compact='true'
                />
                <TablerIconButton
                    :title='mapStore.draw.point.drop === "multiple" ? "Dropping Multiple Points" : "Drop Multiple Points"'
                    :bordered='true'
                    :active='mapStore.draw.point.drop === "multiple"'
                    @click='mapStore.draw.point.drop = mapStore.draw.point.drop === "multiple" ? "single" : "multiple"'
                >
                    <IconMapPins
                        :size='24'
                        stroke='1'
                    />
                </TablerIconButton>
            </div>
            <div
                v-else-if='isLine && (!appStore.isMobileDetected || opened)'
                class='card-body draw-options'
            >
                <TablerEnum
                    v-model='mapStore.draw.snappingLayer'
                    description='Choose the type of line to draw.'
                    default='No Snapping'
                    :options='mapStore.draw.snappingOptions'
                    :disabled='!mapStore.hasSnapping'
                />
            </div>
            <div
                v-else-if='mapStore.draw.mode === DrawToolMode.FREEHAND && (!appStore.isMobileDetected || opened)'
                class='card-body draw-options'
            >
                <TablerEnum
                    v-model='mapStore.draw.lasso.overlay'
                    label='Layer Selection'
                    description='Features will be selected from the chosen layer.'
                    default='Map Features'
                    :options='filteredOverlayNames'
                />
            </div>
        </div>
    </GenericBottomPane>
</template>

<script setup lang='ts'>
import { ref, computed, onMounted, watch } from 'vue';
import type { Component } from 'vue';
import GenericBottomPane from '../GenericBottomPane.vue';
import CoordinateType from '../util/CoordinateType.vue';
import IconSelect from '../util/IconSelectOffline.vue';
import { DrawToolMode } from '../../../stores/modules/draw.ts';
import { useMapStore } from '../../../stores/map.ts';
import { useAppStore } from '../../../stores/app.ts';
import OverlayManager from '../../../base/overlay.ts';
import {
    TablerEnum,
    TablerIconButton
} from '@tak-ps/vue-tabler'
import {
    IconX,
    IconArrowBackUp,
    IconArrowForwardUp,
    IconLine,
    IconPoint,
    IconPencil,
    IconChevronUp,
    IconChevronDown,
    IconCircle,
    IconLasso,
    IconCone,
    IconVector,
    IconPolygon,
    IconCheck,
    IconMapPins,
} from '@tabler/icons-vue';

const mapStore = useMapStore();
const appStore = useAppStore();

const opened = ref(false);

const headers: Partial<Record<DrawToolMode, { title: string, icon: Component }>> = {
    [DrawToolMode.POINT]: { title: 'Draw Point', icon: IconPoint },
    [DrawToolMode.CIRCLE]: { title: 'Draw Circle', icon: IconCircle },
    [DrawToolMode.RECTANGLE]: { title: 'Draw Rectangle', icon: IconVector },
    [DrawToolMode.LINESTRING]: { title: 'Draw Line', icon: IconLine },
    [DrawToolMode.SNAPPING]: { title: 'Draw Line', icon: IconLine },
    [DrawToolMode.POLYGON]: { title: 'Draw Polygon', icon: IconPolygon },
    [DrawToolMode.SECTOR]: { title: 'Draw Sector', icon: IconCone },
    [DrawToolMode.FREEHAND]: { title: 'Lasso Select', icon: IconLasso },
    [DrawToolMode.SELECT]: { title: 'Edit Feature', icon: IconPencil },
};

const header = computed(() => headers[mapStore.draw.mode]);

const isLine = computed(() => {
    return mapStore.draw.mode === DrawToolMode.LINESTRING || mapStore.draw.mode === DrawToolMode.SNAPPING;
});

const hasOptions = computed(() => isLine.value || mapStore.draw.mode === DrawToolMode.FREEHAND);

const hasHistory = computed(() => {
    return mapStore.draw.mode === DrawToolMode.LINESTRING
        || mapStore.draw.mode === DrawToolMode.POLYGON
        || mapStore.draw.mode === DrawToolMode.SELECT;
});

const multiDrop = computed(() => {
    return mapStore.draw.mode === DrawToolMode.POINT && mapStore.draw.point.drop === 'multiple';
});

const filteredOverlayNames = computed((): string[] => {
    return OverlayManager.queryableOverlayNames();
});

onMounted(async () => {
    if (mapStore.draw.mode === DrawToolMode.LINESTRING || mapStore.draw.mode === DrawToolMode.SNAPPING) {
        await mapStore.draw.populateSnappingLayers();
    }
});

watch(() => mapStore.draw.mode, async () => {
    if (mapStore.draw.mode === DrawToolMode.LINESTRING || mapStore.draw.mode === DrawToolMode.SNAPPING) {
        await mapStore.draw.populateSnappingLayers();
    }
});
</script>

<style scoped>
.draw-header,
.draw-options {
    padding-top: 0.5rem;
    padding-bottom: 0.5rem;
}

.draw-options :deep(.btn-group) {
    flex: 1 1 auto;
    min-width: 0;
}

@media (max-width: 600px) {
    .draw-header,
    .draw-options {
        padding-left: 0.5rem;
        padding-right: 0.5rem;
    }

    .draw-options :deep(.btn-group .btn) {
        padding-left: 0.375rem;
        padding-right: 0.375rem;
    }
}
</style>

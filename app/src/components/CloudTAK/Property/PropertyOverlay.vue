<template>
    <button
        type='button'
        class='overlay-row cloudtak-hover w-100 d-flex align-items-center rounded border px-2 py-2 text-start'
        :title='`Open ${source}`'
        @click='open'
    >
        <IconCloudPin
            v-if='overlay.mode === "mission"'
            :size='32'
            stroke='1'
            class='flex-shrink-0'
        />
        <IconVector
            v-else-if='overlay.type === "vector" || overlay.type === "geojson"'
            :size='32'
            stroke='1'
            class='flex-shrink-0'
        />
        <IconMap
            v-else
            :size='32'
            stroke='1'
            class='flex-shrink-0'
        />

        <div
            class='flex-grow-1 mx-2'
            style='min-width: 0;'
        >
            <div
                class='text-truncate'
                v-text='overlay.name'
            />
            <div
                class='text-secondary small text-truncate'
                v-text='`From ${source}`'
            />
        </div>

        <IconChevronRight
            :size='18'
            stroke='1.5'
            class='flex-shrink-0'
        />
    </button>
</template>

<script setup lang='ts'>
import { computed } from 'vue';
import { useRouter } from 'vue-router';
import { IconChevronRight, IconCloudPin, IconMap, IconVector } from '@tabler/icons-vue';
import type Overlay from '../../../base/overlay-class.ts';

const props = defineProps<{
    /** The Overlay the viewed feature was rendered from */
    overlay: Overlay;
}>();

const router = useRouter();

const source = computed<string>(() => {
    if (props.overlay.mode === 'mission') return 'Data Sync';
    if (props.overlay.mode === 'basemap') return 'Basemap';
    return 'Overlay';
});

function open(): void {
    if (props.overlay.mode === 'mission' && props.overlay.mode_id) {
        void router.push(`/menu/missions/${props.overlay.mode_id}`);
    } else {
        void router.push({ path: '/menu/overlays', query: { overlay: String(props.overlay.id) } });
    }
}
</script>

<style scoped>
.overlay-row {
    background: transparent;
    color: inherit;
    cursor: pointer;
    transition: background-color 0.15s ease, border-color 0.15s ease;
}

.overlay-row:hover,
.overlay-row:focus-visible {
    border-color: var(--cloudtak-hover-border) !important;
    background: var(--cloudtak-hover-bg);
}
</style>

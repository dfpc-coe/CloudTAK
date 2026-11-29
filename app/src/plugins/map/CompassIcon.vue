<template>
    <IconCompass
        v-if='mapStore.userOrientationMode'
        :size='size'
        :stroke='stroke'
        color='#1E90FF'
    />
    <IconCircleArrowUp
        v-else
        :transform='`rotate(${360 - mapStore.bearing})`'
        :size='size'
        :stroke='stroke'
    />
</template>

<script setup lang='ts'>
import { IconCircleArrowUp, IconCompass } from '@tabler/icons-vue';
import { useMapStore } from '../../stores/map.ts';

defineProps<{
    size?: number;
    stroke?: string;
}>();

const mapStore = useMapStore();
</script>

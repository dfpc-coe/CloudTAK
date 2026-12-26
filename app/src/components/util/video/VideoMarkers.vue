<template>
    <svg
        class='video-markers position-absolute'
        :style='{ left: `${area.left}px`, top: `${area.top}px` }'
        :width='area.width'
        :height='area.height'
    >
        <g
            v-for='marker in markers'
            :key='marker.id'
        >
            <path
                v-if='marker.pointing !== undefined'
                class='video-markers__arrow'
                d='M 8 0 L -6 -8 L -6 8 Z'
                :transform='`translate(${marker.x} ${marker.y}) rotate(${marker.pointing})`'
            />
            <circle
                v-else
                class='video-markers__dot'
                :cx='marker.x'
                :cy='marker.y'
                r='6'
            />
            <text
                v-if='marker.label'
                class='video-markers__label'
                :x='marker.label.x'
                :y='marker.label.y'
                :text-anchor='marker.label.anchor'
            >{{ marker.callsign }}</text>
        </g>
    </svg>
</template>

<script setup lang='ts'>
/** Callsigns of the map's markers drawn over the picture of a video */
import { ref, computed, watch, onUnmounted } from 'vue';
import { layoutMarkers, type ViewedPoint } from './marker-layout.ts';

const props = defineProps<{
    video?: HTMLVideoElement;
    points: ViewedPoint[];
}>();

/** Where the picture is inside the player, which letterboxes it */
const area = ref({ left: 0, top: 0, width: 0, height: 0 });

const markers = computed(() => layoutMarkers(props.points, area.value.width, area.value.height));

function measure(): void {
    const video = props.video;
    const container = video?.closest<HTMLElement>('.video-player__stage');
    if (!video?.videoWidth || !container) {
        area.value = { left: 0, top: 0, width: 0, height: 0 };
        return;
    }
    const element = video.getBoundingClientRect();
    const parent = container.getBoundingClientRect();
    const scale = Math.min(element.width / video.videoWidth, element.height / video.videoHeight);
    const width = video.videoWidth * scale;
    const height = video.videoHeight * scale;
    area.value = {
        left: element.left - parent.left + (element.width - width) / 2,
        top: element.top - parent.top + (element.height - height) / 2,
        width,
        height
    };
}

const resizes = new ResizeObserver(measure);
let watched: HTMLVideoElement | undefined;

function unwatch(): void {
    resizes.disconnect();
    watched?.removeEventListener('loadedmetadata', measure);
    watched?.removeEventListener('resize', measure);
}

// The player replaces its video element when it recovers from an error
watch(() => props.video, (video) => {
    unwatch();
    watched = video;
    if (video) {
        resizes.observe(video);
        video.addEventListener('loadedmetadata', measure);
        // The stream changed resolution
        video.addEventListener('resize', measure);
    }
    measure();
}, { immediate: true, flush: 'post' });

watch(() => props.points, measure);

onUnmounted(unwatch);
</script>

<style scoped>
.video-markers {
    overflow: hidden;
    /* The player's own controls are underneath */
    pointer-events: none;
    z-index: 1;
}

.video-markers__dot {
    fill: #1c7ed6;
    stroke: #fff;
    stroke-width: 2;
}

.video-markers__arrow {
    fill: #f08c00;
    stroke: #fff;
    stroke-width: 1.5;
}

.video-markers__label {
    fill: #fff;
    stroke: #000;
    stroke-width: 3;
    paint-order: stroke;
    font-size: 13px;
    font-weight: 700;
}
</style>

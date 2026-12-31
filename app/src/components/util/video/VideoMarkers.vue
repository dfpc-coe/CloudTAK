<template>
    <div
        class='video-markers position-absolute'
        :class='{ "video-markers--aligning": aligning, "video-markers--picking": picking === "video" }'
        :style='{ left: `${area.left}px`, top: `${area.top}px`, width: `${area.width}px`, height: `${area.height}px` }'
    >
        <!-- The frame held still while the viewer lines it up -->
        <canvas
            v-show='aligning'
            ref='still'
            class='position-absolute top-0 start-0 w-100 h-100'
        />
        <svg
            class='position-absolute top-0 start-0'
            :width='area.width'
            :height='area.height'
            @pointerdown='onPointerDown'
            @pointermove='onPointerMove'
            @pointerup='onPointerUp'
            @pointercancel='onPointerUp'
        >
            <!-- The spot tapped, to be matched on the map -->
            <g
                v-if='crosshair'
                class='video-markers__crosshair'
                :transform='`translate(${crosshair.x} ${crosshair.y})`'
            >
                <circle r='13' />
                <path d='M -24 0 H 24 M 0 -24 V 24' />
            </g>
            <circle
                v-for='ghost in ghostMarkers'
                :key='ghost.id'
                class='video-markers__ghost'
                :cx='ghost.x'
                :cy='ghost.y'
                r='6'
            />
            <g v-if='grabbed'>
                <line
                    v-if='grabbed.from'
                    class='video-markers__trail'
                    :x1='grabbed.from.x'
                    :y1='grabbed.from.y'
                    :x2='grabbed.marker.x'
                    :y2='grabbed.marker.y'
                />
                <circle
                    class='video-markers__grabbed'
                    :cx='grabbed.marker.x'
                    :cy='grabbed.marker.y'
                    :r='Math.max(17, Math.max(...halfSize(grabbed.marker.image)) + 5)'
                />
            </g>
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
                <image
                    v-if='marker.image'
                    class='video-markers__icon'
                    :href='marker.image.href'
                    :x='marker.at.x - marker.image.width / 2'
                    :y='marker.at.y - marker.image.height / 2'
                    :width='marker.image.width'
                    :height='marker.image.height'
                />
                <circle
                    v-else
                    class='video-markers__dot'
                    :cx='marker.at.x'
                    :cy='marker.at.y'
                    r='6'
                    :style='{ fill: marker.color }'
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
    </div>
</template>

<script setup lang='ts'>
/**
 * The map's markers drawn over the picture of a video, with their icons and
 * callsigns. While aligning the picture is held still and dragging on it moves
 * all the markers together
 */
import { ref, computed, watch, onUnmounted, useTemplateRef } from 'vue';
import { layoutMarkers, halfSize, type ViewedPoint, type PlacedMarker } from './marker-layout.ts';
import { useMarkerImages } from './marker-images.ts';
import type { PicturePoint } from './camera.ts';
import type { useVideoMarkers } from './use-video-markers.ts';

/** How near a marker a drag has to start for that marker to be the one followed */
const GRAB_REACH = 40;

const props = defineProps<{
    video?: HTMLVideoElement;
    /** Read here and not by the parent, whose slot would redraw the player with every frame */
    markers: ReturnType<typeof useVideoMarkers>;
}>();

const aligning = computed(() => props.markers.aligning.value);
/** Without a marker in view: the tap awaited, in the picture or on the map */
const picking = computed(() => props.markers.picking.value);

/** Where the picture is inside the player, which letterboxes it */
const area = ref({ left: 0, top: 0, width: 0, height: 0 });
const still = useTemplateRef<HTMLCanvasElement>('still');
const grabbedId = ref<string | undefined>();
let last: PicturePoint | undefined;
/** The pointer whose drag is followed, a second finger is not */
let pointer: number | undefined;

const markerImage = useMarkerImages();

function layout(points: ViewedPoint[]): PlacedMarker[] {
    // The markers are out of the way while a spot is being matched
    const shown = picking.value ? [] : points;
    return layoutMarkers(
        shown.map((point) => ({ ...point, image: point.icon ? markerImage(point.icon) : undefined })),
        area.value.width,
        area.value.height
    );
}

const markers = computed(() => layout(props.markers.points.value));

const crosshair = computed(() => {
    const picked = props.markers.picked.value;
    if (!picked) return;
    return {
        x: (picked.x + 1) / 2 * area.value.width,
        y: (picked.y + 1) / 2 * area.value.height
    };
});

const ghostMarkers = computed(() => {
    return layout(props.markers.ghosts.value)
        .filter((ghost) => ghost.pointing === undefined);
});

const grabbed = computed<{ marker: PlacedMarker; from?: PlacedMarker } | undefined>(() => {
    const marker = aligning.value && markers.value.find((m) => m.id === grabbedId.value);
    if (!marker) return;
    return { marker, from: ghostMarkers.value.find((g) => g.id === marker.id) };
});

/** A pointer position in half pictures from the middle */
function position(event: PointerEvent): PicturePoint {
    const box = (event.currentTarget as Element).getBoundingClientRect();
    return {
        x: (event.clientX - box.left) / box.width * 2 - 1,
        y: (event.clientY - box.top) / box.height * 2 - 1
    };
}

function onPointerDown(event: PointerEvent): void {
    if (!aligning.value || picking.value === 'map' || pointer !== undefined) return;
    event.preventDefault();
    event.stopPropagation();
    (event.currentTarget as Element).setPointerCapture(event.pointerId);
    pointer = event.pointerId;
    last = position(event);

    const x = (last.x + 1) / 2 * area.value.width;
    const y = (last.y + 1) / 2 * area.value.height;
    const near = markers.value
        .filter((m) => m.pointing === undefined)
        .map((m) => ({ id: m.id, gap: Math.hypot(m.x - x, m.y - y) }))
        .sort((a, b) => a.gap - b.gap)[0];
    grabbedId.value = near && near.gap <= GRAB_REACH ? near.id : undefined;
}

function onPointerMove(event: PointerEvent): void {
    if (!last || event.pointerId !== pointer || !aligning.value || picking.value) return;
    const next = position(event);
    props.markers.move(last, next);
    last = next;
}

function onPointerUp(event: PointerEvent): void {
    // Lifting the finger places the spot, so it can be slid into place first
    if (event.pointerId !== pointer) return;
    if (last && picking.value === 'video' && event.type === 'pointerup') props.markers.pickVideo(position(event));
    last = undefined;
    pointer = undefined;
}

function measure(): void {
    const video = props.video;
    // The skin draws the overlay inside its own container, which is what goes fullscreen
    const container = video?.assignedSlot?.closest<HTMLElement>('media-container')
        ?? video?.closest<HTMLElement>('.video-player__stage');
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

function holdFrame(): void {
    const { video } = props;
    if (!video?.videoWidth || !still.value) return;
    still.value.width = video.videoWidth;
    still.value.height = video.videoHeight;
    still.value.getContext('2d')?.drawImage(video, 0, 0);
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

watch(() => props.markers.points.value, measure);

watch(aligning, (held) => {
    last = pointer = undefined;
    grabbedId.value = undefined;
    if (held) holdFrame();
}, { flush: 'post' });

onUnmounted(unwatch);
</script>

<style scoped>
.video-markers {
    overflow: hidden;
    /* The player's own controls are underneath */
    pointer-events: none;
    z-index: 60;
}

.video-markers--aligning {
    pointer-events: auto;
    cursor: move;
    /* A finger drags the markers rather than scrolling */
    touch-action: none;
    user-select: none;
}

.video-markers--picking {
    cursor: crosshair;
}

.video-markers__crosshair {
    fill: none;
    stroke: #ffd43b;
    stroke-width: 2.5;
}

.video-markers__dot {
    fill: #1c7ed6;
    stroke: #fff;
    stroke-width: 2;
}

/* An icon covers the object it marks, which has to be seen to line the two up */
.video-markers--aligning .video-markers__icon {
    opacity: 0.6;
}

.video-markers__arrow {
    fill: #f08c00;
    stroke: #fff;
    stroke-width: 1.5;
}

.video-markers__ghost {
    fill: none;
    stroke: #fff;
    stroke-width: 1.5;
    stroke-dasharray: 3;
    opacity: 0.55;
}

.video-markers__grabbed {
    fill: rgba(255, 212, 59, 0.3);
    stroke: #ffd43b;
    stroke-width: 2;
}

.video-markers__trail {
    stroke: #ffd43b;
    stroke-width: 3;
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

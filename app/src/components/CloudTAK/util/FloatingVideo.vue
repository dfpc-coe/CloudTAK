<template>
    <div
        v-if='onMap'
        class='video-map-bar position-absolute cloudtak-panel d-flex align-items-center gap-2 px-3 py-2 rounded-3'
    >
        <div class='video-map-bar__title text-truncate'>
            <div
                class='text-sm text-truncate'
                v-text='title'
            />
            <div class='subheader text-nowrap'>
                On map
            </div>
        </div>
        <input
            v-model.number='opacity'
            type='range'
            class='form-range video-map-bar__opacity'
            min='20'
            max='100'
            aria-label='Video opacity'
            title='Video opacity'
        >
        <label class='form-check form-switch m-0 text-nowrap'>
            <input
                v-model='follow'
                class='form-check-input'
                type='checkbox'
            >
            <span class='form-check-label'>Follow</span>
        </label>
        <TablerIconButton
            title='Back to window'
            @click='floatStore.videoOnMap = undefined'
        >
            <IconPictureInPicture
                :size='24'
                stroke='1'
            />
        </TablerIconButton>
        <TablerIconButton
            title='Stop'
            @click='emit("close")'
        >
            <IconX
                :size='24'
                stroke='1'
            />
        </TablerIconButton>
    </div>
    <FloatingPane
        :uid='uid'
        :padded='false'
        :offstage='onMap'
        :peek='peeking'
        class='video-container'
        @close='emit("close")'
    >
        <template #header>
            <StatusDot
                v-if='metadata'
                :status='metadata.active ? "success" : "unknown"'
                :dark='true'
                :title='metadata.active ? "Streaming" : "Unknown"'
                :size='24'
            />

            <VideoLeaseSourceType
                v-if='metadata && metadata.source_type'
                :source-type='metadata.source_type'
                :size='24'
            />

            <div
                class='mx-2'
                style='max-width: calc(100% - 100px);'
            >
                <div
                    class='text-sm text-truncate'
                    v-text='title'
                />
                <div
                    v-if='metadata && metadata.source_model'
                    class='subheader'
                    v-text='metadata.source_model'
                />
            </div>
        </template>

        <template #actions>
            <span
                v-if='metadata'
                class='watchers-info'
            >
                <IconUsersGroup
                    :size='24'
                    stroke='1'
                />
                <span v-text='metadata.watchers + 1' />
                <span
                    class='ms-1 watcher-text'
                    v-text='metadata.watchers + 1 > 1 ? "Watchers" : "Watcher"'
                />
            </span>

            <TablerIconButton
                v-if='markers.available.value || markers.shown.value'
                :title='markers.shown.value ? "Hide markers" : "Show markers"'
                :class='{ "video-markers-on": markers.shown.value }'
                @click='markers.setShown(!markers.shown.value)'
            >
                <IconMapPins
                    :size='24'
                    stroke='1'
                />
            </TablerIconButton>
            <TablerIconButton
                v-if='markers.shown.value && (markers.available.value || markers.aligning.value)'
                title='Align markers'
                :class='{ "video-markers-on": markers.aligning.value }'
                @click='markers.aligning.value ? markers.cancel() : markers.align()'
            >
                <IconTarget
                    :size='24'
                    stroke='1'
                />
            </TablerIconButton>
            <TablerIconButton
                v-if='canShowOnMap'
                title='Show on map'
                @click='moveToMap'
            >
                <IconMapShare
                    :size='24'
                    stroke='1'
                />
            </TablerIconButton>

            <template v-if='!isNativePlatform()'>
                <TablerIconButton
                    v-if='!pushing'
                    title='Push to Video Wall'
                    @click='pushToWall'
                >
                    <IconCast
                        :size='24'
                        stroke='1'
                    />
                </TablerIconButton>
                <TablerLoading
                    v-else
                    :inline='true'
                    desc='Pushing'
                />
            </template>
        </template>

        <div class='h-100 w-100 d-flex flex-column'>
            <TablerAlert
                v-if='pushError'
                class='w-100 mb-0'
                title='Video Wall Error'
                :compact='true'
                :err='pushError'
            />
            <div class='video-container__stage flex-grow-1 d-flex'>
                <VideoPlayer
                    ref='player'
                    class='flex-grow-1'
                    :url='video.config.url'
                    :lease='video.config.lease'
                    @metadata='metadata = $event'
                    @telemetry='onTelemetry'
                    @protocol='onProtocol'
                >
                    <template #overlay>
                        <VideoMarkers
                            v-if='markers.shown.value && !onMap'
                            :video='player?.videoElement()'
                            :points='markers.points.value'
                            :ghosts='markers.ghosts.value'
                            :aligning='markers.aligning.value'
                            :picking='markers.picking.value'
                            :picked='markers.picked.value'
                            @move='markers.move'
                            @pick='markers.pickVideo'
                        />
                    </template>
                </VideoPlayer>
                <VideoAlignBar
                    v-if='markers.shown.value && (markers.aligning.value || markers.alignedAt.value !== undefined)'
                    :aligning='markers.aligning.value'
                    :has-target='hasTarget'
                    :picking='markers.picking.value'
                    :problem='markers.pickProblem.value'
                    :aligned-at='markers.alignedAt.value'
                    :now='markers.now.value'
                    @reset='markers.reset'
                    @cancel='markers.cancel'
                    @done='markers.done'
                    @pick='markers.pick'
                    @back='markers.endPick'
                />
            </div>
        </div>
    </FloatingPane>
</template>

<script setup lang='ts'>
/**
 * FloatingVideo - draggable, resizable pane wrapping the unified VideoPlayer
 * with stream metadata and push-to-Video-Wall support.
 */

import { ref, computed, watch, nextTick, onUnmounted, useTemplateRef } from 'vue'
import { useRouter } from 'vue-router';
import type { Map as MapLibreMap } from 'maplibre-gl';
import { server } from '../../../std.ts';
import StatusDot from './../../util/StatusDot.vue';
import VideoLeaseSourceType from './VideoLeaseSourceType.vue';
import FloatingPane from './FloatingPane.vue';
import VideoPlayer from '../../util/VideoPlayer.vue';
import VideoMarkers from '../../util/video/VideoMarkers.vue';
import VideoAlignBar from '../../util/video/VideoAlignBar.vue';
import { useVideoMarkers } from '../../util/video/use-video-markers.ts';
import { takeMapTaps, clearSpot, tapZoom } from '../../util/video/map-tap.ts';
import { useAppStore } from '../../../stores/app.ts';
import { footprint, type Telemetry, type Footprint } from '../../util/video/klv.ts';
import type { PlaybackProtocol } from '../../util/video/protocol.ts';
import VideoMapOverlay from '../../../lib/video-map.ts';
import OverlayManager from '../../../base/overlay.ts';
import { useMapStore } from '../../../stores/map.ts';
import type { VideoPlayerMetadata } from '../../util/VideoPlayer.vue';
import { notifyVideoWall } from '../../../lib/video-wall.ts';
import { isNativePlatform } from '../../../utils/capacitor.ts';
import { useFloatStore } from '../../../stores/float.ts';
import type { Pane, PaneVideoConfig } from '../../../stores/float.ts';
import {
    IconCast,
    IconMapPins,
    IconMapShare,
    IconPictureInPicture,
    IconTarget,
    IconUsersGroup,
    IconX,
} from '@tabler/icons-vue';
import {
    TablerAlert,
    TablerLoading,
    TablerIconButton,
} from '@tak-ps/vue-tabler';

const floatStore = useFloatStore();
const appStore = useAppStore();

const props = defineProps({
    title: {
        type: String,
        default: 'Video Stream'
    },
    uid: {
        type: String,
        required: true
    }
});

const emit = defineEmits(['close']);

const router = useRouter();

async function moveToMap(): Promise<void> {
    floatStore.videoOnMap = props.uid;
    // On a phone the menu or details the video was opened from would hide the map
    if (appStore.isMobileDetected) await router.push('/');
}

const video = ref(floatStore.panes.get(props.uid) as Pane<PaneVideoConfig>);

const metadata = ref<VideoPlayerMetadata | undefined>();

const pushing = ref(false);
const pushError = ref<Error | undefined>();

const title = computed(() => {
    if (metadata.value) {
        return metadata.value.name;
    } else {
        return video.value.name || props.title;
    }
});

// ── Video on the map, for streams whose KLV says what ground they show ──────

/** A feed quiet for this long no longer says where its picture belongs */
const TELEMETRY_STALE_MS = 10000;

const mapStore = useMapStore();
const player = useTemplateRef<InstanceType<typeof VideoPlayer>>('player');
const canShowOnMap = ref(false);
const opacity = ref(85);
const follow = ref(true);
const onMap = computed(() => floatStore.videoOnMap === props.uid);
const markers = useVideoMarkers(() => player.value?.videoElement());

/** A marker is in the picture, so there is something to line up */
const hasTarget = computed(() => markers.points.value.some((p) => Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1));

/** On a phone the window covers the map, so it shrinks while the map is to be tapped */
const peeking = computed(() => markers.picking.value === 'map' && appStore.isMobileDetected);

let stopTaps: (() => void) | undefined;

watch(() => markers.picking.value === 'map', async (awaiting) => {
    stopTaps?.();
    stopTaps = undefined;
    const current = liveMap();
    if (!awaiting || !current) return;
    stopTaps = takeMapTaps(current, markers.pickMap);
    // The window has to have shrunk before it can be told where it is
    await nextTick();
    showOnMap(current);
});

onUnmounted(() => stopTaps?.());

/** Bring the ground the camera was looking at into view, clear of the window */
function showOnMap(current: MapLibreMap): void {
    const view = markers.lookingAt();
    const element: unknown = player.value?.$el;
    const frame = element instanceof Element && element.closest('.floating-pane-modal-frame, .resizable-content');
    if (!view || !frame) return;
    const { centre, width } = view;

    const area = current.getContainer().getBoundingClientRect();
    const pane = frame.getBoundingClientRect();
    const at = current.project(centre);
    const [x, y] = [at.x + area.left, at.y + area.top];
    const covered = x > pane.left && x < pane.right && y > pane.top && y < pane.bottom;
    const inView = at.x >= 0 && at.y >= 0 && at.x <= area.width && at.y <= area.height;
    const { offset, room } = clearSpot({
        left: pane.left - area.left,
        top: pane.top - area.top,
        right: pane.right - area.left,
        bottom: pane.bottom - area.top
    }, area.width, area.height);
    // As close as shows the picture's width: a finger's error on the map is many pixels of a zoomed picture
    const zoom = tapZoom(width, centre[1], room);
    // Leave a map already showing the place, about as closely, alone
    if (inView && !covered && current.getZoom() >= zoom - 1) return;

    current.easeTo({
        center: centre,
        zoom: Math.max(current.getZoom(), zoom),
        offset,
        duration: 500
    });
}

let overlay: VideoMapOverlay | undefined;
/** The map `overlay` is drawn on, CloudTAK can rebuild it while the pane stays open */
let map: MapLibreMap | undefined;
let stale: ReturnType<typeof setTimeout> | undefined;

function liveMap(): MapLibreMap | undefined {
    try {
        return mapStore.map;
    } catch {
        // Between a map being torn down and the next one starting
        return undefined;
    }
}

function onTelemetry(telemetry: Telemetry): void {
    markers.onTelemetry(telemetry);

    const current = liveMap();
    if (!current) return;
    if (overlay && map !== current) dropOverlay();

    const element = player.value?.videoElement();
    const aspect = element?.videoWidth ? element.videoWidth / element.videoHeight : undefined;
    const found = footprint(telemetry, aspect);
    if (!found) return;
    const next = markers.corrected(found, telemetry);

    // Stay under the markers
    map = current;
    overlay ??= new VideoMapOverlay(map, props.uid, () => {
        return OverlayManager.loaded.find((o) => o.id === -1)?.anchorLayerId();
    }, () => metadata.value?.source_type);
    overlay.update(next);
    canShowOnMap.value = !onMap.value;

    clearTimeout(stale);
    stale = setTimeout(dropOverlay, TELEMETRY_STALE_MS);

    if (!onMap.value) return;
    // The player replaces its video element when it recovers from an error
    if (element && overlay.projecting !== element) overlay.project(element);
    // Moving the map now would cut short a zoom, such as the one which frames the video
    if (follow.value && !map.isZooming()) map.easeTo({ center: next.centre, duration: 500 });
}

function onProtocol(protocol: PlaybackProtocol): void {
    // HLS carries no KLV
    if (protocol === 'webrtc') return;
    dropOverlay();
    markers.clear();
}

function dropOverlay(): void {
    clearTimeout(stale);
    map?.off('dragstart', stopFollowing);
    overlay?.remove();
    overlay = undefined;
    canShowOnMap.value = false;
    if (onMap.value) floatStore.videoOnMap = undefined;
}

function frameFootprint({ corners }: Footprint): void {
    const lons = corners.map((c) => c[0]);
    const lats = corners.map((c) => c[1]);
    map?.fitBounds(
        [[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]],
        { padding: 80, maxZoom: 18, duration: 800 }
    );
}

/** Someone looking elsewhere does not want to be pulled back */
function stopFollowing(): void {
    follow.value = false;
}

watch(onMap, (shown) => {
    // There is no picture in the window to line up while it is on the map
    if (shown) markers.cancel();
    canShowOnMap.value = !shown && !!overlay;
    if (!overlay) return;

    const element = player.value?.videoElement();
    if (shown && element && overlay.footprint) {
        follow.value = true;
        overlay.setOpacity(opacity.value / 100);
        overlay.project(element);
        frameFootprint(overlay.footprint);
        map?.on('dragstart', stopFollowing);
    } else {
        overlay.unproject();
        map?.off('dragstart', stopFollowing);
    }
});

watch(opacity, (value) => overlay?.setOpacity(value / 100));

onUnmounted(dropOverlay);

/**
 * Save the stream to the user's Video Wall & focus the wall - opening
 * a new tab if no wall is currently open
 */
async function pushToWall(): Promise<void> {
    if (pushing.value) return;

    pushing.value = true;
    pushError.value = undefined;

    try {
        const { error } = await server.POST('/api/profile/video', {
            body: video.value.config.lease !== undefined ? {
                lease: video.value.config.lease,
                name: title.value
            } : {
                url: video.value.config.url,
                name: title.value
            }
        });

        if (error) throw new Error(error.message);

        await notifyVideoWall();

        emit('close');
    } catch (err) {
        pushError.value = err instanceof Error ? err : new Error(String(err));
    } finally {
        pushing.value = false;
    }
}
</script>

<style>
.video-container {
    container-type: inline-size;
}

.video-container__stage {
    flex-direction: column;
    min-height: 0;
}

.video-container__stage > .video-player {
    min-width: 0;
    min-height: 0;
}

@media (orientation: landscape) and (max-height: 500px) {
    .video-container__stage {
        flex-direction: row;
    }
}

.floating-pane--peek .video-container__stage {
    flex-direction: column;
}

.floating-pane--peek .video-container__stage > .video-player {
    height: auto !important;
    aspect-ratio: 16 / 9;
    flex: none;
}

.floating-pane--peek .video-align-bar {
    width: auto;
    flex-direction: row;
    border-left: 0;
}

.video-markers-on {
    background: rgba(28, 126, 214, 0.45) !important;
    border-radius: 6px;
}

.video-map-bar {
    left: 50%;
    bottom: calc(90px + env(safe-area-inset-bottom, 0px));
    transform: translateX(-50%);
    z-index: 5;
}

.video-map-bar__title {
    max-width: 200px;
}

.video-map-bar__opacity {
    width: 110px;
}

@media (max-width: 576px) {
    .video-map-bar {
        left: 8px;
        right: 8px;
        transform: none;
    }

    .video-map-bar__title {
        flex: 1;
        min-width: 0;
    }

    .video-map-bar__opacity {
        width: 70px;
    }
}

/* A short screen has no room to hold the bar up high: it goes to the bottom edge,
 * in the gap between the GPS panel (220px) and the map's scale and attribution */
@media (orientation: landscape) and (max-height: 500px) {
    .video-map-bar {
        left: calc(236px + env(safe-area-inset-left, 0px));
        right: auto;
        bottom: calc(8px + env(safe-area-inset-bottom, 0px));
        /* 494px: the GPS panel, the attribution and their gaps. Narrower phones wrap the controls */
        max-width: max(210px, calc(100vw - 494px - env(safe-area-inset-left, 0px) - env(safe-area-inset-right, 0px)));
        flex-wrap: wrap;
        justify-content: center;
        transform: none;
    }

    .video-map-bar__title {
        min-width: 0;
    }

    .video-map-bar__opacity {
        flex-shrink: 1;
        width: 80px;
    }
}

@container (max-width: 500px) {
    .watchers-info .watcher-text {
        display: none;
    }
}

@container (max-width: 450px) {
    .watchers-info {
        display: none !important;
    }
}
</style>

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
                v-if='canShowOnMap'
                title='Show on map'
                @click='moveToMap'
            >
                <IconMapShare
                    :size='24'
                    stroke='1'
                />
            </TablerIconButton>

            <CopyButton
                v-if='metadata && metadata.link'
                :text='metadata.link'
                title='Copy Link'
                :size='24'
            >
                <IconShare2
                    :size='24'
                    stroke='1'
                />
            </CopyButton>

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
            <VideoPlayer
                ref='player'
                class='flex-grow-1'
                :url='video.config.url'
                :lease='video.config.lease'
                @metadata='metadata = $event'
                @telemetry='onTelemetry'
                @protocol='onProtocol'
            />
        </div>
    </FloatingPane>
</template>

<script setup lang='ts'>
/**
 * FloatingVideo - draggable, resizable pane wrapping the unified VideoPlayer
 * with stream metadata and push-to-Video-Wall support.
 */

import { ref, computed, useTemplateRef } from 'vue'
import { useRouter } from 'vue-router';
import { server } from '../../../std.ts';
import StatusDot from './../../util/StatusDot.vue';
import VideoLeaseSourceType from './VideoLeaseSourceType.vue';
import CopyButton from './CopyButton.vue';
import FloatingPane from './FloatingPane.vue';
import VideoPlayer from '../../util/VideoPlayer.vue';
import { useVideoOnMap } from '../../../utils/video-on-map.ts';
import { useAppStore } from '../../../stores/app.ts';
import type { VideoPlayerMetadata } from '../../util/VideoPlayer.vue';
import { notifyVideoWall } from '../../../lib/video-wall.ts';
import { isNativePlatform } from '../../../utils/capacitor.ts';
import { useFloatStore } from '../../../stores/float.ts';
import type { Pane, PaneVideoConfig } from '../../../stores/float.ts';
import {
    IconCast,
    IconMapShare,
    IconPictureInPicture,
    IconShare2,
    IconUsersGroup,
    IconX,
} from '@tabler/icons-vue';
import {
    TablerAlert,
    TablerLoading,
    TablerIconButton,
} from '@tak-ps/vue-tabler';

const floatStore = useFloatStore();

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
const appStore = useAppStore();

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

const player = useTemplateRef<InstanceType<typeof VideoPlayer>>('player');
const { onMap, canShowOnMap, opacity, follow, onTelemetry, onProtocol } = useVideoOnMap({
    uid: props.uid,
    element: () => player.value?.videoElement(),
    sourceType: () => metadata.value?.source_type
});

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

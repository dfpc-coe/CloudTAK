<template>
    <div class='video-align-bar d-flex flex-wrap align-items-center justify-content-between gap-2 px-2 py-2 border-top'>
        <div class='d-flex align-items-center gap-2'>
            <IconTarget
                v-if='!aligning'
                :size='18'
            />
            <span
                class='fw-bold'
                v-text='text'
            />
        </div>
        <div class='video-align-bar__actions d-flex flex-wrap justify-content-end gap-2 ms-auto'>
            <TablerButton
                v-if='picking'
                class='btn-sm'
                @click='emit("back")'
            >
                Cancel
            </TablerButton>
            <TablerButton
                v-if='!picking'
                class='btn-sm'
                @click='emit("reset")'
            >
                Reset
            </TablerButton>
            <template v-if='aligning && !picking'>
                <TablerButton
                    class='btn-sm'
                    @click='emit("pick")'
                >
                    No marker in view
                </TablerButton>
                <TablerButton
                    class='btn-sm'
                    @click='emit("cancel")'
                >
                    Cancel
                </TablerButton>
                <TablerButton
                    class='btn-sm btn-primary'
                    @click='emit("done")'
                >
                    Done
                </TablerButton>
            </template>
        </div>
    </div>
</template>

<script setup lang='ts'>
/** The instruction and buttons of aligning markers, kept off the picture */
import { computed } from 'vue';
import { TablerButton } from '@tak-ps/vue-tabler';
import { IconTarget } from '@tabler/icons-vue';

const props = defineProps<{
    aligning: boolean;
    picking?: 'video' | 'map';
    problem?: string;
    /** While aligning: there is a marker in the picture to line up */
    hasTarget: boolean;
    alignedAt?: number;
    now: number;
}>();

const emit = defineEmits<{
    reset: [];
    cancel: [];
    done: [];
    /** No marker in view: line up by two taps instead */
    pick: [];
    /** Give up on the two taps and keep aligning */
    back: [];
}>();

const text = computed(() => {
    if (props.picking === 'video') return 'Tap a spot on the ground in the video';
    if (props.picking === 'map') return props.problem ?? 'Now tap the same spot on the map';
    if (props.aligning) {
        return props.hasTarget ? 'Drag until a marker sits on its object' : 'No marker in the picture to line up';
    }
    const minutes = Math.floor((props.now - (props.alignedAt ?? props.now)) / 60000);
    return minutes < 1 ? 'Aligned just now' : `Aligned ${minutes} min ago`;
});
</script>

<style scoped>
.video-align-bar {
    min-height: 48px;
    /* Solid, or the pane's blur mirrors the edge of the video through it */
    background: #16171b;
    /* Dark in both themes, so the light theme's text colour would not show */
    color: #fff;
}

/* A phone held sideways has width to spare and no height */
@media (orientation: landscape) and (max-height: 500px) {
    .video-align-bar {
        width: 170px;
        flex-direction: column;
        justify-content: center !important;
        border-top: 0 !important;
        border-left: var(--tblr-border-width) solid var(--tblr-border-color);
    }

    .video-align-bar__actions {
        flex-direction: column;
        margin: 0 !important;
        align-self: stretch;
    }
}
</style>

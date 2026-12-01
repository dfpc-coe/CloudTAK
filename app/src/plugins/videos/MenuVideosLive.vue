<template>
    <MenuTemplate name='Go Live'>
        <template #buttons>
            <TablerIconButton
                v-if='livestreamStore.active'
                title='Switch Camera'
                :disabled='loading'
                @click='flip'
            >
                <IconCameraRotate
                    :size='32'
                    stroke='1'
                />
            </TablerIconButton>
            <TablerIconButton
                v-if='livestreamStore.active && livestreamStore.hasAudio'
                :title='livestreamStore.muted ? "Unmute Microphone" : "Mute Microphone"'
                @click='livestreamStore.setMuted(!livestreamStore.muted)'
            >
                <IconMicrophoneOff
                    v-if='livestreamStore.muted'
                    :size='32'
                    stroke='1'
                />
                <IconMicrophone
                    v-else
                    :size='32'
                    stroke='1'
                    color='#d63939'
                />
            </TablerIconButton>
        </template>
        <template #default>
            <TablerNone
                v-if='!livestreamStore.supported'
                label='This device cannot stream live video'
                :create='false'
            />
            <div
                v-else
                class='col-12 d-flex flex-column gap-3 px-2 py-3'
            >
                <TablerAlert
                    v-if='livestreamStore.error && !livestreamStore.active'
                    :err='new Error(livestreamStore.error)'
                />

                <div
                    class='position-relative rounded overflow-hidden bg-black'
                    style='aspect-ratio: 16 / 9;'
                >
                    <video
                        ref='preview'
                        class='w-100 h-100'
                        style='object-fit: contain;'
                        autoplay
                        muted
                        playsinline
                    />

                    <div
                        v-if='!livestreamStore.active'
                        class='position-absolute top-0 start-0 w-100 h-100 d-flex align-items-center justify-content-center text-secondary'
                    >
                        <IconVideoOff
                            :size='48'
                            stroke='1'
                        />
                    </div>

                    <span
                        v-if='livestreamStore.active'
                        class='position-absolute top-0 start-0 m-2 badge text-white'
                        :class='livestreamStore.state === "live" ? "bg-red" : "bg-yellow"'
                    >{{ status }}</span>
                </div>

                <div
                    v-if='livestreamStore.active && livestreamStore.state !== "live" && livestreamStore.error'
                    class='text-yellow small'
                >
                    Retrying: {{ livestreamStore.error }}
                </div>

                <button
                    v-if='!livestreamStore.active'
                    class='btn btn-primary w-100'
                    :disabled='loading'
                    @click='start'
                >
                    <IconBroadcast
                        :size='20'
                        stroke='1'
                        class='me-2'
                    />
                    Go Live
                </button>
                <button
                    v-else
                    class='btn btn-danger w-100'
                    @click='livestreamStore.stop()'
                >
                    <IconPlayerStop
                        :size='20'
                        stroke='1'
                        class='me-2'
                    />
                    Stop Streaming
                </button>

                <div class='text-secondary small'>
                    <template v-if='livestreamStore.active'>
                        Your camera is attached to your position on the map for anyone in your active channels.
                        The stream pauses while CloudTAK is in the background or the screen is locked.
                    </template>
                    <template v-else>
                        Stream this device's camera to everyone who can see your position.
                        The microphone starts muted.
                    </template>
                </div>

                <div
                    v-if='livestreamStore.url'
                    class='col-12'
                >
                    <CopyField
                        label='Stream URL'
                        :model-value='livestreamStore.url'
                    />
                </div>
            </div>
        </template>
    </MenuTemplate>
</template>

<script setup lang='ts'>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import MenuTemplate from '../../components/CloudTAK/util/MenuTemplate.vue';
import CopyField from '../../components/CloudTAK/util/CopyField.vue';
import { useLivestreamStore } from '../../stores/livestream.ts';
import {
    TablerNone,
    TablerAlert,
    TablerIconButton,
} from '@tak-ps/vue-tabler';
import {
    IconBroadcast,
    IconVideoOff,
    IconPlayerStop,
    IconMicrophone,
    IconMicrophoneOff,
    IconCameraRotate,
} from '@tabler/icons-vue';

const livestreamStore = useLivestreamStore();

const preview = ref<HTMLVideoElement | null>(null);
const loading = ref(false);
const now = ref(Date.now());

let clock: ReturnType<typeof setInterval> | undefined;

const status = computed(() => {
    if (livestreamStore.state === 'live') return `LIVE ${elapsed.value}`;
    if (livestreamStore.state === 'reconnecting') return 'Reconnecting';
    return 'Connecting';
});

const elapsed = computed(() => {
    if (!livestreamStore.started) return '';

    const seconds = Math.max(0, Math.floor((now.value - livestreamStore.started) / 1000));
    const mm = String(Math.floor(seconds / 60) % 60).padStart(2, '0');
    const ss = String(seconds % 60).padStart(2, '0');
    const hh = Math.floor(seconds / 3600);

    return hh ? `${hh}:${mm}:${ss}` : `${mm}:${ss}`;
});

watch(() => livestreamStore.stream, attach);

onMounted(() => {
    attach();
    clock = setInterval(() => { now.value = Date.now(); }, 1000);
});

onBeforeUnmount(() => {
    if (clock) clearInterval(clock);
});

function attach(): void {
    if (!preview.value) return;
    preview.value.srcObject = livestreamStore.stream ?? null;
    if (livestreamStore.stream) preview.value.play().catch(() => undefined);
}

async function start(): Promise<void> {
    loading.value = true;

    try {
        await livestreamStore.start();
    } catch (err) {
        console.error('Failed to start live stream', err);
    }

    loading.value = false;
}

async function flip(): Promise<void> {
    loading.value = true;

    try {
        await livestreamStore.flip();
    } catch (err) {
        console.error('Failed to switch camera', err);
    }

    loading.value = false;
}
</script>

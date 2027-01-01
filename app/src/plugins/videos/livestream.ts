import { defineStore } from 'pinia';
import { computed, ref, shallowRef, watch } from 'vue';
import { KeepAwake } from '@capacitor-community/keep-awake';
import { server } from '../../std.ts';
import ProfileConfig from '../../base/profile.ts';
import WhipPublisher from '../../components/util/video/WhipPublisher.ts';
import type { WhipPublisherState } from '../../components/util/video/WhipPublisher.ts';
import { cameraSensor, headingDelta } from '../../components/util/video/sensor.ts';
import type { CameraSensor } from '../../components/util/video/sensor.ts';
import { populateProtocolUrl, shareUrl, splitCredentials, whipUrl } from '../../components/util/video/protocol.ts';
import { useMapStore } from '../../stores/map.ts';
import { useDeviceStore } from '../../stores/device.ts';
import { addBackgroundStateListener } from '../../utils/capacitor.ts';
import type { VideoLease } from '../../types.ts';

export type LivestreamState = 'idle' | 'starting' | WhipPublisherState;
export type LivestreamFacing = 'environment' | 'user';

const LEASE_DURATION = 12 * 60 * 60;

// How long a camera may stay muted after a return to the foreground before it is reopened
const RESUME_MUTED_GRACE = 3000;

const SENSOR_MIN_INTERVAL = 250;
const SENSOR_MIN_DELTA = 2;

function videoConstraints(facing: LivestreamFacing): MediaTrackConstraints {
    return {
        facingMode: { ideal: facing },
        width: { ideal: 1280 },
        height: { ideal: 720 },
        frameRate: { ideal: 30 },
    };
}

async function capture(facing: LivestreamFacing): Promise<MediaStream> {
    const video = videoConstraints(facing);

    try {
        return await navigator.mediaDevices.getUserMedia({ video, audio: true });
    } catch (err) {
        console.warn('Microphone unavailable, streaming video only', err);
        return await navigator.mediaDevices.getUserMedia({ video });
    }
}

export const useLivestreamStore = defineStore('livestream', () => {
    const state = ref<LivestreamState>('idle');
    const error = ref<string | undefined>();
    const stream = shallowRef<MediaStream | undefined>();
    const lease = shallowRef<VideoLease | undefined>();
    const url = ref<string | undefined>();
    const facing = ref<LivestreamFacing>('environment');
    const muted = ref(true);
    const started = ref<number | undefined>();

    let publisher: WhipPublisher | undefined;
    let backgrounded = false;
    let removeBackgroundListener: (() => void) | undefined;
    let resumeTimer: ReturnType<typeof setTimeout> | undefined;
    let stopHeadingWatch: (() => void) | undefined;
    let sensor: CameraSensor | undefined;
    let sensorSent = 0;

    const supported = computed(() => WhipPublisher.isSupported());
    const active = computed(() => state.value !== 'idle');
    const hasAudio = computed(() => !!stream.value?.getAudioTracks().length);

    function applyMute(): void {
        for (const track of stream.value?.getAudioTracks() ?? []) {
            track.enabled = !muted.value;
        }
    }

    function watchTrack(track: MediaStreamTrack): void {
        track.addEventListener('ended', () => {
            if (!stream.value?.getTracks().includes(track)) return;
            void stop('The camera was stopped by the device');
        });

        track.addEventListener('unmute', () => {
            if (stream.value?.getTracks().includes(track)) refreshPreview();
        });
    }

    /** A new MediaStream makes previews attach again, a paused video element does not resume on its own */
    function refreshPreview(): void {
        if (!stream.value || !active.value) return;
        stream.value = new MediaStream(stream.value.getTracks());
    }

    function onBackgroundState(isBackgrounded: boolean): void {
        const resumed = backgrounded && !isBackgrounded;
        backgrounded = isBackgrounded;

        if (resumeTimer) clearTimeout(resumeTimer);
        resumeTimer = undefined;

        if (!resumed || !active.value) return;

        refreshPreview();

        resumeTimer = setTimeout(() => {
            resumeTimer = undefined;

            const [track] = stream.value?.getVideoTracks() ?? [];
            if (!track || !track.muted || track.readyState !== 'live') return;

            reopen(facing.value).catch((err) => {
                console.error('Failed to reopen the camera after resume', err);
            });
        }, RESUME_MUTED_GRACE);
    }

    function currentSensor(): CameraSensor | undefined {
        const heading = useMapStore().deviceHeading;
        const [track] = stream.value?.getVideoTracks() ?? [];
        if (heading === null || !track) return undefined;

        return cameraSensor(heading, facing.value, track.getSettings());
    }

    function publishSensor(force = false): void {
        if (!url.value || !active.value) return;

        const next = currentSensor();

        if (!force && next && sensor) {
            if (Date.now() - sensorSent < SENSOR_MIN_INTERVAL) return;
            if (headingDelta(next.azimuth ?? 0, sensor.azimuth ?? 0) < SENSOR_MIN_DELTA && next.fov === sensor.fov) return;
        } else if (!next && !sensor) {
            return;
        }

        sensor = next;
        sensorSent = Date.now();

        useMapStore().worker.profile.setSensor(next ?? null).catch((err) => {
            console.warn('Failed to update the camera field of view', err);
        });
    }

    async function removeLease(id: number): Promise<void> {
        const res = await server.DELETE('/api/video/lease/{:lease}', {
            params: { path: { ':lease': id } }
        });
        if (res.error) console.warn('Failed to delete the stream lease', res.error.message);
    }

    async function start(): Promise<void> {
        if (active.value) return;
        if (!supported.value) throw new Error('This device does not support live streaming');

        const mapStore = useMapStore();

        state.value = 'starting';
        error.value = undefined;

        try {
            stream.value = await capture(facing.value);
            applyMute();
            stream.value.getVideoTracks().forEach(watchTrack);

            const created = await server.POST('/api/video/lease', {
                body: {
                    name: `${mapStore.callsign} Camera`,
                    ephemeral: false,
                    duration: LEASE_DURATION,
                    permanent: false,
                    recording: false,
                    publish: false,
                    share: false,
                    secure: true,
                    source_type: 'personal',
                    source_id: await mapStore.worker.profile.uid(),
                }
            });
            if (created.error) throw new Error(created.error.message);

            // stop() may have run while the lease was being created
            if (state.value !== 'starting' || !stream.value) {
                await removeLease(created.data.id);
                return;
            }

            lease.value = created.data;

            const metadata = await server.GET('/api/video/lease/{:lease}/metadata', {
                params: { path: { ':lease': created.data.id } }
            });
            if (metadata.error) throw new Error(metadata.error.message);

            const { protocols } = metadata.data;
            if (!protocols.webrtc) throw new Error('The media server does not have WebRTC enabled');

            const whip = splitCredentials(populateProtocolUrl(protocols.webrtc.url, {
                mode: 'publish',
                username: created.data.stream_user,
                password: created.data.stream_pass,
            }));

            url.value = shareUrl(protocols, {
                username: created.data.read_user,
                password: created.data.read_pass,
            });

            if (state.value !== 'starting' || !stream.value) return;

            publisher = new WhipPublisher({
                url: whipUrl(whip.url),
                user: whip.username,
                pass: whip.password,
                stream: stream.value,
                onState: (next) => {
                    if (state.value === 'idle') return;
                    state.value = next;
                    if (next === 'live') error.value = undefined;
                },
                onError: (err) => {
                    error.value = err;
                },
            });

            state.value = 'connecting';
            started.value = Date.now();

            if (url.value) {
                sensor = currentSensor();
                sensorSent = Date.now();
                await mapStore.worker.profile.setVideo({ url: url.value }, sensor);

                stopHeadingWatch = watch(() => mapStore.deviceHeading, () => publishSensor());
            }

            await KeepAwake.keepAwake().catch((err) => {
                console.warn('Failed to keep the screen awake while streaming', err);
            });

            const remove = await addBackgroundStateListener(onBackgroundState);
            if (active.value) {
                removeBackgroundListener = remove;
            } else {
                remove();
            }
        } catch (err) {
            await stop(err instanceof Error ? err.message : String(err));
            throw err;
        }
    }

    async function stop(reason?: string): Promise<void> {
        if (!active.value) return;

        const mapStore = useMapStore();
        const ended = lease.value;

        state.value = 'idle';
        error.value = reason;
        started.value = undefined;
        url.value = undefined;
        lease.value = undefined;

        publisher?.close();
        publisher = undefined;

        stopHeadingWatch?.();
        stopHeadingWatch = undefined;
        sensor = undefined;

        removeBackgroundListener?.();
        removeBackgroundListener = undefined;
        backgrounded = false;
        if (resumeTimer) clearTimeout(resumeTimer);
        resumeTimer = undefined;

        for (const track of stream.value?.getTracks() ?? []) track.stop();
        stream.value = undefined;

        try {
            await mapStore.worker.profile.setVideo(null);
        } catch (err) {
            console.warn('Failed to withdraw the stream from the position report', err);
        }

        if (ended) await removeLease(ended.id);

        const wakeLock = (await ProfileConfig.get('display_wakelock'))?.value;
        await useDeviceStore().wakeLock.applyPreference(wakeLock);
    }

    /** Switch between the front and back cameras without interrupting the stream */
    async function flip(): Promise<void> {
        await reopen(facing.value === 'environment' ? 'user' : 'environment');
    }

    /** Replace the outgoing video with a newly opened camera */
    async function reopen(next: LivestreamFacing): Promise<void> {
        const current = stream.value;
        if (!current || !active.value) return;

        const audio = current.getAudioTracks();

        // Most phones cannot open both cameras at once
        stream.value = new MediaStream(audio);
        for (const track of current.getVideoTracks()) track.stop();

        try {
            const captured = await navigator.mediaDevices.getUserMedia({ video: videoConstraints(next) });
            const [track] = captured.getVideoTracks();

            if (!active.value) {
                track.stop();
                return;
            }

            facing.value = next;
            stream.value = new MediaStream([track, ...audio]);
            watchTrack(track);

            await publisher?.replaceTrack(track);

            publishSensor(true);
        } catch (err) {
            await stop(err instanceof Error ? err.message : String(err));
            throw err;
        }
    }

    function setMuted(value: boolean): void {
        muted.value = value;
        applyMute();
    }

    return {
        state,
        error,
        stream,
        lease,
        url,
        facing,
        muted,
        started,
        supported,
        active,
        hasAudio,
        start,
        stop,
        flip,
        setMuted,
    };
});

<template>
    <MenuTemplate
        name='Videos'
    >
        <template #buttons>
            <TablerIconButton
                title='Publish Video Stream'
                @click='router.push(`/menu/videos/remote/new`)'
            >
                <IconVideoPlus
                    :size='32'
                    stroke='1'
                />
            </TablerIconButton>

            <TablerIconButton
                title='Get Lease'
                @click='lease={}'
            >
                <IconPlus
                    :size='32'
                    stroke='1'
                />
            </TablerIconButton>

            <template v-if='mode === "lease"'>
                <TablerRefreshButton
                    :loading='loading.main'
                    @click='fetchLeases'
                />
            </template>
            <template v-else>
                <TablerRefreshButton
                    :loading='loading.main'
                    @click='fetchConnections'
                />
            </template>
        </template>
        <template #default>
            <div
                v-if='livestreamStore.supported'
                class='col-12 pb-2'
            >
                <button
                    class='btn w-100 d-flex align-items-center justify-content-center gap-2'
                    :class='livestreamStore.active ? "btn-danger" : "btn-success"'
                    @click='router.push(`/menu/videos/live`)'
                >
                    <IconBroadcast
                        :size='20'
                        stroke='1'
                    />
                    <span>{{ livestreamStore.active ? 'Live Now' : 'Go Live' }}</span>
                </button>
            </div>

            <TablerLoading
                v-if='loading.main'
                desc='Loading Videos'
            />
            <template v-else>
                <TablerPillGroup
                    v-model='mode'
                    :options='[
                        { value: "connections", label: "Streams" },
                        { value: "lease", label: "Leases" }
                    ]'
                >
                    <template #option='{ option }'>
                        <span
                            v-if='option.value === "connections"'
                            title='Video Connections'
                        >
                            <IconVideo
                                :size='32'
                                stroke='1'
                            />
                        </span>
                        <span
                            v-else
                            title='Video Leases'
                        >
                            <IconServer2
                                :size='32'
                                stroke='1'
                            />
                        </span>
                        <span class='ms-2'>{{ option.label }}</span>
                    </template>
                </TablerPillGroup>

                <template v-if='mode === "connections"'>
                    <div class='col-12'>
                        <TablerInput
                            v-model='connectionFilter'
                            icon='search'
                            placeholder='Stream Search'
                        />
                    </div>

                    <EmptyInfo v-if='mapStore.hasNoChannels' />

                    <TablerLoading
                        v-if='loading.connections'
                    />
                    <TablerNone
                        v-else-if='!filteredVideos.size && !filteredConnections.length'
                        label='No Video Connections'
                        :create='false'
                    />
                    <TablerAlert
                        v-else-if='error'
                        :err='error'
                    />
                    <div
                        v-else
                        class='col-12 d-flex flex-column gap-2 py-3'
                    >
                        <StandardItem
                            v-for='connection in filteredConnections'
                            :key='connection.uuid'
                            class='d-flex align-items-center gap-3 p-2'
                            @click='floatStore.addConnection(connection)'
                        >
                            <div
                                class='d-flex align-items-center justify-content-center rounded-circle bg-black bg-opacity-25'
                                style='width: 3rem; height: 3rem; min-width: 3rem;'
                            >
                                <IconVideo
                                    :size='24'
                                    stroke='1'
                                />
                            </div>

                            <div class='d-flex flex-column'>
                                <div class='fw-bold'>
                                    <span v-if='connection.alias'>{{ connection.alias }}</span>
                                    <span
                                        v-else
                                        class='fst-italic text-secondary'
                                    >Unnamed</span>
                                </div>
                            </div>

                            <div class='d-flex btn-list ms-auto'>
                                <TablerIconButton
                                    title='Edit Lease'
                                    @click.stop='router.push(`/menu/videos/remote/${connection.uuid}`)'
                                >
                                    <IconPencil
                                        :size='24'
                                        stroke='1'
                                    />
                                </TablerIconButton>
                            </div>
                        </StandardItem>
                        <StandardItem
                            v-for='video in filteredVideos'
                            :key='video.id'
                            class='d-flex align-items-center gap-3 p-2 cursor-pointer'
                            @click='router.push(`/cot/${video.id}`)'
                        >
                            <div
                                class='d-flex align-items-center justify-content-center rounded-circle bg-black bg-opacity-25'
                                style='width: 3rem; height: 3rem; min-width: 3rem;'
                            >
                                <IconVideo
                                    :size='24'
                                    stroke='1'
                                />
                            </div>

                            <div class='d-flex flex-column'>
                                <div class='fw-bold'>
                                    <span v-if='video.properties.callsign || video.properties.name'>{{ video.properties.callsign || video.properties.name }}</span>
                                    <span
                                        v-else
                                        class='fst-italic text-secondary'
                                    >Unnamed</span>
                                </div>
                            </div>
                        </StandardItem>
                    </div>
                </template>
                <template v-else-if='mode === "lease"'>
                    <div class='col-12'>
                        <TablerInput
                            v-model='leasePaging.filter'
                            icon='search'
                            placeholder='Lease Search'
                        />
                    </div>
                    <TablerLoading
                        v-if='loading.leases'
                    />
                    <TablerNone
                        v-else-if='leases.total === 0'
                        label='No Video Leases'
                        :create='false'
                    />
                    <TablerAlert
                        v-else-if='error'
                        :err='error'
                    />
                    <div
                        v-else
                        class='col-12 d-flex flex-column gap-2 py-3'
                    >
                        <StandardItem
                            v-for='l in leases.items'
                            :key='l.id'
                            class='d-flex align-items-center gap-3 p-2 cursor-pointer'
                            @click='lease = l'
                        >
                            <div
                                class='d-flex align-items-center justify-content-center rounded-circle bg-black bg-opacity-25'
                                style='width: 3rem; height: 3rem; min-width: 3rem;'
                            >
                                <component
                                    :is='getLeaseIcon(l.source_type)'
                                    :size='24'
                                    stroke='1'
                                />
                            </div>

                            <div class='d-flex flex-column'>
                                <div class='fw-bold'>
                                    <span v-if='l.name'>{{ l.name }}</span>
                                    <span
                                        v-else
                                        class='fst-italic text-secondary'
                                    >Unnamed</span>
                                </div>
                                <div
                                    v-if='getLeaseDescription(l)'
                                    class='text-secondary small'
                                    :class='getLeaseDescriptionClass(l)'
                                >
                                    {{ getLeaseDescription(l) }}
                                </div>
                            </div>

                            <div class='d-flex btn-list ms-auto'>
                                <TablerIconButton
                                    :title='getLeasePlayTitle(l)'
                                    :disabled='!isLeasePlayable(l)'
                                    @click.stop='isLeasePlayable(l) && floatStore.addLease(l)'
                                >
                                    <IconPlayerPlay
                                        :size='24'
                                        stroke='1'
                                    />
                                </TablerIconButton>
                            </div>
                        </StandardItem>
                    </div>
                    <div class='col-12 d-flex justify-content-center pt-3'>
                        <TablerPager
                            v-if='leases.total > leasePaging.limit'
                            :page='leasePaging.page'
                            :total='leases.total'
                            :limit='leasePaging.limit'
                            @page='leasePaging.page = $event'
                        />
                    </div>
                </template>
            </template>
        </template>
    </MenuTemplate>

    <VideoLeaseModal
        v-if='lease'
        :lease='lease'
        :is-system-admin='isSystemAdmin'
        @close='lease = false'
        @refresh='fetchLeases'
    />
</template>

<script setup lang='ts'>
import MenuTemplate from '../../components/CloudTAK/util/MenuTemplate.vue';
import VideoLeaseModal from './VideoLeaseModal.vue';
import EmptyInfo from '../../components/CloudTAK/util/EmptyInfo.vue';
import StandardItem from '../../components/CloudTAK/util/StandardItem.vue';
import { server } from '../../std.ts';
import COT from '../../base/cot.ts';
import ProfileConfig from '../../base/profile.ts';
import type { VideoLease, VideoLeaseList, VideoConnectionList } from '../../types.ts';

import { useMapStore } from '../../stores/map.ts';
import { useFloatStore } from '../../stores/float.ts';
import { useLivestreamStore } from '../../stores/livestream.ts';
import {
    TablerNone,
    TablerInput,
    TablerAlert,
    TablerPager,
    TablerLoading,
    TablerIconButton,
    TablerRefreshButton,
    TablerPillGroup,
} from '@tak-ps/vue-tabler';
import {
    IconPlus,
    IconVideo,
    IconPencil,
    IconBroadcast,
    IconServer2,
    IconPlayerPlay,
    IconVideoPlus,
    IconCar,
    IconWalk,
    IconDrone,
    IconHelicopter,
    IconPlane,
    IconDeviceDesktop,
} from '@tabler/icons-vue';

import { ref, watch, onMounted, computed } from 'vue'
import { useRouter } from 'vue-router';

const router = useRouter();
const mapStore = useMapStore();
const floatStore = useFloatStore();
const livestreamStore = useLivestreamStore();

const connectionFilter = ref('');
const leasePaging = ref({
    page: 0,
    filter: '',
    limit: 20
})

const mode = ref('connections');
const error = ref<Error | undefined>();
const loading = ref({
    main: true,
    connections: true,
    leases: true
});
const lease = ref();
const isSystemAdmin = ref(false);
const leases = ref<VideoLeaseList>({ total: 0, items: [] });
const connections = ref<VideoConnectionList>({ videoConnections: [] });
const videos = ref<Set<COT>>(new Set())

const filteredConnections = computed(() => {
    if (!connectionFilter.value) return connections.value.videoConnections;

    return connections.value.videoConnections.filter((c) => {
        return (c.alias || 'Unnamed').toLowerCase().includes(connectionFilter.value.toLowerCase());
    });
});

const filteredVideos = computed(() => {
    if (!connectionFilter.value) return videos.value;

    const filtered = new Set<COT>();
    for (const v of videos.value) {
        const name = v.properties.callsign || v.properties.name || 'Unnamed';
        if (typeof name === 'string' && name.toLowerCase().includes(connectionFilter.value.toLowerCase())) {
            filtered.add(v);
        }
    }
    return filtered;
});

watch(leasePaging.value, async () => {
    await fetchLeases();
});

watch(mode, async () => {
    if (mode.value === 'connections') {
        await fetchConnections();
    } else if (mode.value === 'lease') {
        await fetchLeases();
    }
});

onMounted(async () => {
    const isSysAdmin = await ProfileConfig.get('system_admin');
    if (isSysAdmin && isSysAdmin.value) {
        isSystemAdmin.value = true;
    }

    await fetchConnections();
    await fetchLeases();

    videos.value = await mapStore.worker.db.filter('properties.video', {
        mission: true
    })

    loading.value.main = false;
});

function expired(expiration: string | null): boolean {
    if (!expiration) return false;
    return +new Date(expiration) < +new Date();
}

async function fetchLeases(): Promise<void> {
    try {
        lease.value = undefined;
        loading.value.leases = true;
        error.value = undefined;

        const res = await server.GET('/api/video/lease', {
            params: {
                query: {
                    filter: leasePaging.value.filter,
                    expired: 'all',
                    order: 'desc',
                    sort: 'created',
                    ephemeral: 'false',
                    limit: leasePaging.value.limit,
                    page: leasePaging.value.page
                }
            }
        })

        if (res.error) throw new Error(res.error.message);

        leases.value = res.data;
    } catch (err) {
        error.value = err instanceof Error ? err : new Error(String(err));
    }

    loading.value.leases = false;
}

async function fetchConnections(): Promise<void> {
    try {
        lease.value = undefined;
        loading.value.connections = true;
        error.value = undefined;

        const res = await server.GET('/api/marti/video');
        if (res.error) throw new Error(res.error.message);
        connections.value = res.data;
    } catch (err) {
        error.value = err instanceof Error ? err : new Error(String(err));
    }

    loading.value.connections = false;
}

function getLeaseIcon(sourceType: string) {
    switch (sourceType) {
        case 'vehicle': return IconCar;
        case 'personal': return IconWalk;
        case 'uas-rotor': return IconDrone;
        case 'rotor': return IconHelicopter;
        case 'fixedwing': return IconPlane;
        case 'uas-fixedwing': return IconPlane;
        case 'screenshare': return IconDeviceDesktop;
        default: return IconVideo;
    }
}

// Proxied sources are pulled by MediaMTX on demand, so they are only
// reported ready while being watched - treat them as always playable
function isLeasePlayable(lease: VideoLeaseList['items'][number]): boolean {
    return lease.active || lease.proxy !== null;
}

function getLeasePlayTitle(lease: VideoLeaseList['items'][number]): string {
    if (lease.active) return 'Play Lease';
    if (lease.proxy !== null) return 'Play Lease - starts on demand';
    return 'Lease is not currently streaming';
}

function getLeaseDescription(lease: VideoLease): string {
    if (expired(lease.expiration)) return 'Expired Lease';
    if (lease.expiration === null) return 'Permanent';
    return lease.expiration;
}

function getLeaseDescriptionClass(lease: VideoLease): string {
    if (expired(lease.expiration)) return 'text-red';
    if (lease.expiration === null) return 'text-blue';
    return '';
}

</script>

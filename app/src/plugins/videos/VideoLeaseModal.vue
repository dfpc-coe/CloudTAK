<template>
    <TablerModal size='xl'>
        <div class='modal-status bg-yellow' />
        <button
            type='button'
            class='btn-close'
            aria-label='Close'
            @click='emit("refresh")'
        />
        <div class='modal-header'>
            <div
                v-if='wizard > 0'
                v-text='`Configuration Wizard Step #${wizard}`'
            />
            <div
                v-else-if='disabled'
                class='d-flex align-items-center'
            >
                <VideoLeaseSourceType :source-type='editLease.source_type' />
                <div class='row mx-2'>
                    <span
                        class='modal-title'
                        v-text='editLease.name'
                    />
                    <span
                        v-if='editLease.source_model'
                        class='subheader'
                        v-text='editLease.source_model'
                    />
                </div>
                <span
                    v-if='stream'
                    class='status ms-2'
                    :class='stream.ready ? "status-green" : "status-secondary"'
                >
                    <span
                        class='status-dot'
                        :class='{ "status-dot-animated": stream.ready }'
                    />
                    <span v-text='stream.ready ? "Live" : "Waiting for video"' />
                </span>
            </div>
            <div
                v-else
                class='modal-title'
                v-text='editLease.id ? "Edit Lease" : "New Lease"'
            />

            <div class='ms-auto btn-list'>
                <TablerRefreshButton
                    v-if='disabled && editLease.id'
                    title='Refresh'
                    :loading='loading'
                    @click='fetchLease'
                />

                <TablerIconButton
                    v-if='disabled && editLease.id'
                    title='Edit'
                    @click='disabled = false'
                >
                    <IconPencil
                        :size='32'
                        stroke='1'
                    />
                </TablerIconButton>

                <TablerDelete
                    v-if='editLease.id'
                    displaytype='icon'
                    @delete='deleteLease'
                />
            </div>
        </div>

        <TablerLoading v-if='loading' />
        <template v-else-if='wizard > 0'>
            <div class='d-flex align-items-center w-100 justify-content-center'>
                <div class='py-2'>
                    <img
                        style='max-width: 100%; height: auto; max-height: 600px;'
                        alt='UAS Tool Wizard Image'
                        :src='`/wizard/Step${wizard}.png`'
                        class='rounded'
                    >

                    <div v-if='wizard === 8'>
                        <div class='subheader pt-4'>
                            RTSP Path
                        </div>
                        <CopyField
                            v-if='protocols.rtsp'
                            :model-value='protocols.rtsp.url.replace(/.*\//, "")'
                        />
                    </div>
                </div>
            </div>

            <div class='modal-footer'>
                <div class='d-flex align-items-center w-100'>
                    <button
                        class='btn btn-secondary'
                        @click='wizard = wizard -= 1'
                    >
                        <IconChevronLeft
                            :size='20'
                            stroke='1'
                        />
                        <span
                            v-if='wizard === 1'
                            class='mx-2'
                        >Close</span>
                        <span
                            v-else
                            class='mx-2'
                        >Back</span>
                    </button>

                    <div class='ms-auto'>
                        <button
                            class='btn btn-primary'
                            @click='wizard = wizard > 10 ? 0 : wizard + 1'
                        >
                            <span
                                v-if='wizard < 10'
                                class='mx-2'
                            >Next</span>
                            <span
                                v-else
                                class='mx-2'
                            >Done</span>
                            <IconChevronRight
                                :size='20'
                                stroke='1'
                            />
                        </button>
                    </div>
                </div>
            </div>
        </template>
        <template v-else-if='disabled'>
            <div class='modal-body d-flex flex-column gap-3'>
                <template v-if='Object.keys(protocols).length'>
                    <div v-if='editLease.proxy'>
                        <CopyField
                            label='External Stream URL'
                            :model-value='editLease.proxy'
                        />
                        <div class='text-secondary small mx-1 mt-1'>
                            The Media Server pulls video from the address you provided. Nothing needs to be set up on the camera.
                        </div>
                    </div>
                    <div v-else-if='!expired(editLease.expiration)'>
                        <div class='subheader user-select-none mx-1 mb-1'>
                            What are you doing?
                        </div>
                        <TablerPillGroup
                            v-model='mode'
                            :options='modes'
                            padding='p-0'
                        >
                            <template #option='{ option }'>
                                <IconBroadcast
                                    v-if='option.value === "publish"'
                                    :size='24'
                                    stroke='1'
                                />
                                <IconEye
                                    v-else
                                    :size='24'
                                    stroke='1'
                                />
                                <span class='mx-2'>{{ option.label }}</span>
                            </template>
                        </TablerPillGroup>
                        <div
                            class='text-secondary small mx-1 mt-1'
                            v-text='modeHint'
                        />
                    </div>

                    <template v-if='expired(editLease.expiration)'>
                        <TablerAlert
                            title='Expired Lease'
                            :err='new Error("Renew the lease to continue using the video stream")'
                            :advanced='false'
                        />

                        <div class='d-flex justify-content-center'>
                            <TablerEnum
                                v-model='editLease.duration'
                                :options='durations'
                                style='width: 300px;'
                            />
                        </div>
                        <div class='d-flex justify-content-center'>
                            <button
                                class='btn btn-primary'
                                style='width: 280px'
                                @click='saveLease'
                            >
                                Renew Lease
                            </button>
                        </div>
                    </template>
                    <template v-else>
                        <div>
                            <div
                                class='subheader user-select-none mx-1 mb-1'
                                v-text='editLease.proxy ? "What does your player support?" : "What does your device or player support?"'
                            />
                            <TablerPillGroup
                                v-model='family'
                                :options='familyOptions'
                                padding='p-0'
                            />
                            <div
                                v-if='current'
                                class='text-secondary small mx-1 mt-1'
                                v-text='current.hint'
                            />
                        </div>

                        <div
                            v-if='selected'
                            class='d-flex flex-column gap-2'
                        >
                            <div
                                class='d-flex align-items-center mx-1'
                                style='min-height: 24px;'
                            >
                                <span
                                    v-if='selected.encrypted !== undefined'
                                    class='me-1 d-flex'
                                    :class='selected.encrypted ? "text-success" : "text-warning"'
                                    role='img'
                                    :title='selected.encrypted ? "Encrypted" : "Not encrypted"'
                                    :aria-label='selected.encrypted ? "Encrypted" : "Not encrypted"'
                                >
                                    <IconLock
                                        v-if='selected.encrypted'
                                        :size='16'
                                        stroke='1'
                                    />
                                    <IconLockOpen
                                        v-else
                                        :size='16'
                                        stroke='1'
                                    />
                                </span>
                                <label v-text='selected.name' />

                                <label
                                    v-if='switchable'
                                    class='form-check form-switch ms-auto mb-0'
                                >
                                    <input
                                        v-model='encrypted'
                                        class='form-check-input'
                                        type='checkbox'
                                    >
                                    <span class='form-check-label'>Use encryption</span>
                                </label>
                            </div>

                            <div
                                class='position-relative rounded ps-2 py-2 border border-light-subtle text-break'
                                style='padding-right: 40px; min-height: 40px; background-color: rgba(0, 0, 0, 0.1);'
                            >
                                <span
                                    v-for='(part, index) in parts'
                                    :key='index'
                                    :class='partClass[part.kind]'
                                    v-text='part.text'
                                />
                                <CopyButton
                                    :text='address'
                                    class='position-absolute'
                                    :size='24'
                                    style='right: 8px; top: 6px;'
                                />
                            </div>

                            <div class='d-flex flex-wrap gap-3 small text-secondary user-select-none mx-1'>
                                <span
                                    v-for='kind in legend'
                                    :key='kind'
                                    class='d-flex align-items-center'
                                >
                                    <span
                                        class='rounded-circle me-1'
                                        :class='partClass[kind] || "text-body"'
                                        style='width: 8px; height: 8px; background-color: currentColor;'
                                    />
                                    <span v-text='partLabel[kind]' />
                                </span>
                            </div>

                            <div
                                v-if='selected.encrypted === false'
                                class='d-flex text-warning small mx-1'
                            >
                                <IconAlertTriangle
                                    class='flex-shrink-0 me-1'
                                    :size='16'
                                    stroke='1'
                                />
                                <span>This address sends the video and its password unprotected. Use it only for equipment that cannot connect with encryption.</span>
                            </div>

                            <template v-if='secure && separable'>
                                <label class='form-check form-switch mb-0 mx-1'>
                                    <input
                                        v-model='login'
                                        class='form-check-input'
                                        type='checkbox'
                                    >
                                    <span class='form-check-label'>Put the username and password in the address</span>
                                </label>

                                <div
                                    v-if='!login'
                                    class='row g-2'
                                >
                                    <div class='col-12 col-md-6'>
                                        <CopyField
                                            label='Username'
                                            :model-value='credentials.username'
                                        />
                                    </div>
                                    <div class='col-12 col-md-6'>
                                        <CopyField
                                            label='Password'
                                            :model-value='credentials.password'
                                        />
                                    </div>
                                </div>
                            </template>
                        </div>

                        <SlideDownHeader
                            v-model='all'
                            :label='`All ${listed.length} addresses`'
                        >
                            <div
                                v-for='protocol in listed'
                                :key='protocol.name'
                                class='pt-2'
                            >
                                <CopyField
                                    :label='protocol.name'
                                    :model-value='protocolUrl(protocol.url)'
                                >
                                    <template #label>
                                        <span
                                            v-if='protocol.encrypted !== undefined'
                                            class='me-1'
                                            :class='protocol.encrypted ? "text-success" : "text-warning"'
                                            role='img'
                                            :title='protocol.encrypted ? "Encrypted" : "Not encrypted"'
                                            :aria-label='protocol.encrypted ? "Encrypted" : "Not encrypted"'
                                        >
                                            <IconLock
                                                v-if='protocol.encrypted'
                                                :size='16'
                                                stroke='1'
                                            />
                                            <IconLockOpen
                                                v-else
                                                :size='16'
                                                stroke='1'
                                            />
                                        </span>
                                        <span v-text='protocol.name' />
                                    </template>
                                </CopyField>
                            </div>
                        </SlideDownHeader>
                    </template>
                </template>
                <div v-else-if='editLease.proxy'>
                    <CopyField
                        label='External Stream URL'
                        :model-value='editLease.proxy'
                    />
                </div>
            </div>
            <div class='modal-footer d-flex align-items-center'>
                <div v-if='editLease.expiration'>
                    <div
                        class='fw-bold'
                        v-text='expiresIn(editLease.expiration)'
                    />
                    <div
                        class='text-secondary small'
                        v-text='new Date(editLease.expiration).toLocaleString()'
                    />
                </div>
                <span
                    v-else-if='editLease.expiration === null'
                    class='badge bg-blue text-white'
                >Permanent</span>

                <button
                    v-if='protocols.rtsp && !editLease.proxy && !expired(editLease.expiration)'
                    class='btn btn-secondary ms-auto'
                    @click='wizard = 1'
                >
                    <IconWand
                        :size='20'
                        stroke='1'
                    />
                    <span class='mx-2'>UAS Tool Wizard</span>
                </button>
            </div>
        </template>
        <template v-else>
            <div
                class='modal-body row g-2'
            >
                <div class='col-12'>
                    <TablerPillGroup
                        :model-value='typeof editLease.proxy === "string" ? "proxy" : "host"'
                        :options='[
                            { value: "host", label: "Hosted Stream URL" },
                            { value: "proxy", label: "External Stream URL" }
                        ]'
                        padding='p-1'
                        @update:model-value='(v: string) => editLease.proxy = v === "proxy" ? "" : null'
                    >
                        <template #option='{ option }'>
                            <span
                                v-if='option.value === "host"'
                                title='Provide a stream URL to push data to'
                            >
                                <IconDrone
                                    :size='24'
                                    stroke='1'
                                />
                            </span>
                            <span
                                v-else
                                title='Pull from existing external Stream URL'
                            >
                                <IconServer
                                    :size='24'
                                    stroke='1'
                                />
                            </span>
                            <span class='ms-2'>{{ option.label }}</span>
                        </template>
                    </TablerPillGroup>
                </div>
                <div class='col-12 col-md-8'>
                    <TablerInput
                        v-model='editLease.name'
                        description='The human readable name of the Lease'
                        :disabled='disabled'
                        :required='true'
                        label='Name'
                    />
                </div>
                <div class='col-12 col-md-4'>
                    <TablerEnum
                        v-model='editLease.duration'
                        :options='durations'
                        :disabled='disabled'
                        label='Duration'
                        description='Leases remain active on the server for the duration specified. Once the lease expires the lease can be renewed without the Lease URL changing'
                    />
                </div>
                <div class='col-12 col-md-6'>
                    <TablerEnum
                        v-model='editLease.source_type'
                        default='unknown'
                        :options='[
                            "unknown",
                            "fixed",
                            "vehicle",
                            "screenshare",
                            "personal",
                            "rotor",
                            "fixedwing",
                            "uas-rotor",
                            "uas-fixedwing"
                        ]'
                        :disabled='disabled'
                        label='Source Type'
                        description='The type of sensor that is broadcasting'
                    />
                </div>
                <div class='col-12 col-md-6'>
                    <TablerInput
                        v-model='editLease.source_model'
                        :disabled='disabled'
                        label='Source Model'
                        description='Model Information about the sensor or source'
                    />
                </div>
                <div
                    v-if='typeof editLease.proxy === "string"'
                    class='col-12'
                >
                    <TablerInput
                        v-model='editLease.proxy'
                        :disabled='disabled'
                        label='Media URL'
                        :required='true'
                        :error='validateURL(editLease.proxy, { protocols: ["http", "https", "rtsp", "rtsps", "rtmp", "rtmps", "srt"] })'
                        description='Pull media into the Video Manager from an existing URL.'
                    />
                </div>
                <div class='col-12 col-md-6'>
                    <TablerToggle
                        v-model='editLease.publish'
                        label='Publish to TAK Server'
                        :disabled='disabled'
                        description='Publish the non-geolocated Video Stream to the Video Manager'
                    />
                </div>
                <div class='col-12 col-md-6'>
                    <TablerToggle
                        v-model='editLease.recording'
                        label='Record Stream'
                        :disabled='disabled'
                        description='Record stream when it is broadcasting'
                    />
                </div>
                <div
                    v-if='typeof editLease.proxy !== "string"'
                    class='col-12 col-md-6'
                >
                    <TablerToggle
                        v-model='secure'
                        label='Read/Write Security'
                        :disabled='disabled'
                        description='Create a seperate Read/Write user to ensure unauthorized users cannot publish to a stream'
                    />
                </div>
                <div class='col-12'>
                    <TablerToggle
                        v-model='editLease.share'
                        description='By default only the user that created a Lease can manage it. If you are operating as part of an agency, turn on Lease Sharing to allow all users in your Channel to manage the lease'
                        :disabled='disabled'
                        label='Shared Lease'
                    />
                </div>
                <div
                    v-if='editLease.share || editLease.publish'
                    class='col-12'
                >
                    <div
                        v-if='!disabled'
                        style='height: 20vh; min-height: 200px; overflow-y: auto;'
                    >
                        <GroupSelect
                            v-model='channels'
                            :limit='1'
                            direction='IN'
                        />
                    </div>
                    <div
                        v-else
                        class='border border-white rounded px-2 py-2'
                    >
                        <IconAffiliate
                            :size='32'
                            stroke='1'
                        /> <span v-text='editLease.channel' />
                    </div>
                </div>
            </div>
            <div class='modal-footer d-flex'>
                <button
                    v-if='!disabled'
                    class='btn btn-secondary'
                    @click='emit("close")'
                >
                    Cancel
                </button>

                <div class='ms-auto btn-list'>
                    <button
                        v-if='protocols.rtsp && !expired(editLease.expiration)'
                        class='btn btn-secondary'
                        @click='wizard = 1'
                    >
                        <IconWand
                            :size='20'
                            stroke='1'
                        />
                        <span class='mx-2'>UAS Tool Wizard</span>
                    </button>
                    <button
                        v-if='!disabled'
                        class='btn btn-primary'
                        @click='saveLease'
                    >
                        Save
                    </button>
                    <button
                        v-if='disabled'
                        class='btn btn-primary'
                        @click='emit("close")'
                    >
                        Done
                    </button>
                </div>
            </div>
        </template>
    </TablerModal>
</template>

<script setup lang='ts'>
import { server } from '../../std.ts';
import { validateURL } from '../../utils/validators.ts';
import CopyField from '../../components/CloudTAK/util/CopyField.vue';
import { ref, computed, watch, onMounted } from 'vue';
import SlideDownHeader from '../../components/CloudTAK/util/SlideDownHeader.vue';
import CopyButton from '../../components/CloudTAK/util/CopyButton.vue';
import { ProtocolFamilies, addressParts, addressUrl, loginSeparable } from './lease-address.ts';
import type { AddressPartKind } from './lease-address.ts';
import type { paths } from '@cloudtak/api-types';
import type { VideoLease, VideoLeaseProtocols } from '../../types.ts';
import VideoLeaseSourceType from '../../components/CloudTAK/util/VideoLeaseSourceType.vue'
import GroupSelect from '../../components/util/GroupSelect.vue';
import {
    IconDrone,
    IconServer,
    IconPencil,
    IconWand,
    IconAffiliate,
    IconChevronRight,
    IconChevronLeft,
    IconLock,
    IconLockOpen,
    IconBroadcast,
    IconEye,
    IconAlertTriangle,
} from '@tabler/icons-vue';
import {
    TablerRefreshButton,
    TablerIconButton,
    TablerLoading,
    TablerToggle,
    TablerAlert,
    TablerModal,
    TablerInput,
    TablerEnum,
    TablerDelete,
    TablerPillGroup
} from '@tak-ps/vue-tabler'

const props = withDefaults(defineProps<{
    lease: VideoLease,
    isSystemAdmin?: boolean
}>(), {
    isSystemAdmin: false
});

const emit = defineEmits([ 'close', 'refresh' ])

const mode = ref('read');
const loading = ref(true);
const secure = ref(false);
const disabled = ref(true);
const wizard = ref(0);
const protocols = ref<VideoLeaseProtocols>({});

type VideoLeasePath = paths['/api/video/lease/{:lease}/metadata']['get']['responses']['200']['content']['application/json']['path'];

const stream = ref<VideoLeasePath>();
const family = ref('rtsp');
const encrypted = ref(true);
const login = ref(true);
const all = ref(false);

const modes = [
    { value: 'publish', label: 'Send video', hint: 'Set up the drone, camera or encoder' },
    { value: 'read', label: 'Watch video', hint: 'Open the stream in a player or app' },
];

const partClass: Record<AddressPartKind, string> = {
    scheme: 'text-blue',
    login: 'text-purple',
    host: '',
    port: 'text-teal',
    path: 'text-secondary',
};

const partLabel: Record<AddressPartKind, string> = {
    scheme: 'Protocol',
    login: 'Login',
    host: 'Server',
    port: 'Port',
    path: 'Stream',
};

const credentials = computed(() => {
    if (!secure.value) return { username: '', password: '' };

    if (mode.value === 'publish') {
        return {
            username: editLease.value.stream_user || '',
            password: editLease.value.stream_pass || ''
        };
    }

    return {
        username: editLease.value.read_user || '',
        password: editLease.value.read_pass || ''
    };
});

const families = computed(() => {
    return ProtocolFamilies.filter((f) => {
        if (mode.value === 'publish' && !f.publish) return false;
        return (f.secure && protocols.value[f.secure]) || (f.plain && protocols.value[f.plain]);
    });
});

const current = computed(() => {
    return families.value.find((f) => f.id === family.value);
});

const switchable = computed(() => {
    const f = current.value;
    return !!(f && f.secure && f.plain && protocols.value[f.secure] && protocols.value[f.plain]);
});

const selected = computed(() => {
    const f = current.value;
    if (!f) return undefined;

    const secured = f.secure ? protocols.value[f.secure] : undefined;
    const plain = f.plain ? protocols.value[f.plain] : undefined;

    return encrypted.value ? (secured || plain) : (plain || secured);
});

const separable = computed(() => {
    return !!selected.value && loginSeparable(selected.value.url);
});

const parts = computed(() => {
    if (!selected.value) return [];

    return addressParts(selected.value.url, {
        mode: mode.value,
        ...credentials.value,
        login: login.value
    });
});

const address = computed(() => {
    return parts.value.map((part) => part.text).join('');
});

const modeHint = computed(() => {
    return modes.find((option) => option.value === mode.value)?.hint || '';
});

const familyOptions = computed(() => {
    return families.value.map((f) => ({ value: f.id, label: f.label }));
});

const legend = computed(() => {
    return (Object.keys(partLabel) as AddressPartKind[]).filter((kind) => {
        return parts.value.some((part) => part.kind === kind);
    });
});

const listed = computed(() => {
    const hidden = new Set<string>();

    for (const f of ProtocolFamilies) {
        if (mode.value !== 'publish' || f.publish) continue;
        if (f.secure) hidden.add(f.secure);
        if (f.plain) hidden.add(f.plain);
    }

    return Object.entries(protocols.value)
        .filter(([key, protocol]) => protocol && !hidden.has(key))
        .map(([, protocol]) => protocol);
});

watch(families, () => {
    if (!current.value && families.value.length) {
        family.value = families.value[0].id;
    }
});

function protocolUrl(url: string): string {
    return addressUrl(url, {
        mode: mode.value,
        ...credentials.value
    });
}

function expiresIn(expiration: string): string {
    const ms = +new Date(expiration) - Date.now();
    if (ms <= 0) return 'Expired';

    const plural = (count: number, unit: string) => `Expires in ${count} ${unit}${count === 1 ? '' : 's'}`;

    const hours = Math.floor(ms / 3600000);
    if (hours >= 48) return plural(Math.floor(hours / 24), 'day');
    if (hours >= 1) return plural(hours, 'hour');

    return plural(Math.max(1, Math.floor(ms / 60000)), 'minute');
}

const channels = ref<string[]>([]);

const durations = ref<Array<string>>(["16 Hours", "12 Hours", "6 Hours", "1 Hour"]);

type VideoLeaseCreateBody = paths['/api/video/lease']['post']['requestBody']['content']['application/json'];
type VideoLeaseUpdateBody = paths['/api/video/lease/{:lease}']['patch']['requestBody']['content']['application/json'];
type VideoLeaseSourceTypeValue = NonNullable<VideoLeaseCreateBody['source_type']>;

const editLease = ref<{
    id?: number
    name: string
    duration: string
    recording: boolean
    publish: boolean
    share: boolean
    channel: string | null
    source_type: VideoLeaseSourceTypeValue
    source_model: string
    proxy?: string | null
    expiration?: string | null
    stream_user: string | null
    stream_pass: string | null
    read_user: string | null
    read_pass: string | null
}>({
    name: '',
    duration: '16 Hours',
    channel: null,
    recording: false,
    publish: false,
    share: true,
    source_type: 'unknown',
    source_model: '',
    stream_user: '',
    stream_pass: '',
    read_user: '',
    read_pass: ''
});

onMounted(async () => {
    if (props.isSystemAdmin) {
        durations.value.push('Permanent');
    }

    if (props.lease.id) {
        editLease.value = {
            ...props.lease,
            duration: '16 Hours'
        }

        await fetchLease();
    } else {
        disabled.value = false;
    }

    loading.value = false
});

function expired(expiration?: string | null) {
    if (!expiration) return false;
    return +new Date(expiration) < +new Date();
}

function leaseDurationSeconds(): number {
    if (editLease.value.duration === 'Permanent') return 0;

    return parseInt(editLease.value.duration.split(' ')[0]) * 60 * 60;
}

function leaseProxy(): string | undefined {
    if (typeof editLease.value.proxy !== 'string') return undefined;

    return editLease.value.proxy;
}

async function fetchLease() {
    loading.value = true;

    disabled.value = true;

    const res = await server.GET('/api/video/lease/{:lease}', {
        params: {
            path: {
                ':lease': editLease.value.id as number
            }
        }
    });
    if (res.error) throw new Error(res.error.message);

    editLease.value = {
        ...res.data,
        duration: res.data.expiration ? '16 Hours' : 'Permanent'
    }

    if (editLease.value.stream_user && editLease.value.read_user) {
        secure.value = true;
    } else {
        secure.value = false;
    }

    if (editLease.value.channel) {
        channels.value = [ editLease.value.channel ];
    } else {
        channels.value = [];
    }

    const resMetadata = await server.GET('/api/video/lease/{:lease}/metadata', {
        params: {
            path: {
                ':lease': editLease.value.id as number
            }
        }
    });
    if (resMetadata.error) throw new Error(resMetadata.error.message);

    protocols.value = resMetadata.data.protocols;
    stream.value = resMetadata.data.path;

    disabled.value = true;
    loading.value = false;
}

async function deleteLease() {
    try {
        loading.value = true;

        const res = await server.DELETE('/api/video/lease/{:lease}', {
            params: {
                path: {
                    ':lease': editLease.value.id as number
                }
            }
        });
        if (res.error) throw new Error(res.error.message);

        loading.value = false;

         emit('refresh');
    } catch (err) {
        loading.value = false;
        throw err;
    }
}

async function saveLease() {
    try {
        loading.value = true;

        if (editLease.value.id) {
            const body: VideoLeaseUpdateBody = {
                name: editLease.value.name,
                secure: secure.value,
                proxy: leaseProxy(),
                channel: channels.value.length ? channels.value[0] : null,
                duration: leaseDurationSeconds(),
                permanent: editLease.value.duration === 'Permanent',
                recording: editLease.value.recording,
                publish: editLease.value.publish,
                share: editLease.value.share,
                source_type: editLease.value.source_type,
                source_model: editLease.value.source_model,
            };

            const res = await server.PATCH('/api/video/lease/{:lease}', {
                params: {
                    path: {
                        ':lease': editLease.value.id
                    }
                },
                body
            });
            if (res.error) throw new Error(res.error.message);
        } else {
            const body: VideoLeaseCreateBody = {
                name: editLease.value.name,
                ephemeral: false,
                secure: secure.value,
                channel: channels.value.length ? channels.value[0] : null,
                proxy: leaseProxy(),
                duration: leaseDurationSeconds(),
                permanent: editLease.value.duration === 'Permanent',
                recording: editLease.value.recording,
                publish: editLease.value.publish,
                share: editLease.value.share,
                source_type: editLease.value.source_type,
                source_model: editLease.value.source_model,
            };

            const res = await server.POST('/api/video/lease', {
                body
            });
            if (res.error) throw new Error(res.error.message);
            editLease.value.id = res.data.id;
        }

        await fetchLease();
    } catch (err) {
        loading.value = false;
        throw err;
    }
}
</script>

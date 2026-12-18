<template>
    <PropertySection
        label='Files'
        :count='total'
    >
        <template #actions>
            <TablerIconButton
                v-if='edit && !upload'
                title='Add File'
                @click='startUpload'
            >
                <IconPlus
                    :size='20'
                    stroke='1'
                />
            </TablerIconButton>
        </template>

        <TablerInlineAlert
            v-if='error'
            class='mb-2'
            severity='danger'
            title='Files Error'
            :description='error.message'
        />

        <Upload
            v-if='upload'
            :url='uploadURL()'
            :immediate='true'
            @cancel='upload = false'
            @error='uploadFailed'
            @done='uploadComplete'
        />

        <TablerLoading
            v-if='loading'
            :compact='true'
            desc='Loading Files'
        />
        <TablerNone
            v-else-if='!blobs.length && !upload'
            label='No Files'
            class='pb-4'
            :compact='true'
            :create='false'
        />
        <template v-else>
            <div
                v-for='blob of blobs'
                :key='blob.id'
                class='d-flex align-items-center rounded mb-1 px-2 py-2 cloudtak-hover-fill'
            >
                <button
                    type='button'
                    class='blob-open d-flex align-items-center flex-fill text-start text-reset p-0'
                    :title='canPreview(blob) ? "View File" : "Download File"'
                    @click='open(blob)'
                >
                    <img
                        v-if='isImage(blob)'
                        class='blob-thumb rounded me-2 flex-shrink-0'
                        loading='lazy'
                        :src='rawURL(blob)'
                        :alt='blob.name'
                    >
                    <div
                        v-else
                        class='blob-thumb rounded me-2 flex-shrink-0 d-flex align-items-center justify-content-center'
                    >
                        <IconFile
                            :size='24'
                            stroke='1'
                        />
                    </div>

                    <div style='min-width: 0;'>
                        <div
                            class='text-truncate'
                            v-text='blob.name'
                        />
                        <div
                            class='small text-muted text-truncate'
                            v-text='describe(blob)'
                        />
                    </div>
                </button>

                <TablerIconButton
                    title='Download File'
                    @click='download(blob)'
                >
                    <IconDownload
                        :size='18'
                        stroke='1'
                    />
                </TablerIconButton>
                <TablerDelete
                    v-if='canDelete(blob)'
                    displaytype='icon'
                    title='Delete File'
                    :size='18'
                    @delete='remove(blob)'
                />
            </div>

            <TablerButton
                v-if='blobs.length < total'
                class='w-100 mt-1'
                :disabled='loadingMore'
                @click='loadMore'
            >
                Show More
            </TablerButton>
        </template>
    </PropertySection>
</template>

<script setup lang='ts'>
/**
 * PropertyCoreEntityBlobs - the files & pictures of a Core Event or Device.
 * Each file is its own API resource so changes save immediately rather than
 * through the parent's PATCH
 */
import { ref, watch, onMounted } from 'vue';
import { Preferences } from '@capacitor/preferences';
import { server, std, stdurl } from '../../../std.ts';
import type { CoreBlob, CoreBlobList } from '../../../types.ts';
import { useFloatStore } from '../../../stores/float.ts';
import { loadProfileIdentity } from '../../../utils/entity-access.ts';
import type { ProfileIdentity } from '../../../utils/entity-access.ts';
import { formatBytes } from '../../../utils/bytes.ts';
import PropertySection from '../util/PropertySection.vue';
import Upload from '../../util/Upload.vue';
import {
    TablerNone,
    TablerButton,
    TablerDelete,
    TablerLoading,
    TablerIconButton,
    TablerInlineAlert,
} from '@tak-ps/vue-tabler';
import {
    IconFile,
    IconPlus,
    IconDownload,
} from '@tabler/icons-vue';

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
const PAGE_SIZE = 50;

const props = defineProps<{
    /** Core Event or Device the files belong to */
    entity: string;
    edit?: boolean;
    /** The creator of the Entity may delete any of its files */
    creator?: boolean;
    /** Open images in a floating pane - only available alongside the map */
    preview?: boolean;
}>();

const emit = defineEmits<{
    (e: 'change', total: number): void;
}>();

const floatStore = useFloatStore();

const loading = ref(true);
const loadingMore = ref(false);
const upload = ref(false);
const error = ref<Error | undefined>();
const blobs = ref<Array<CoreBlob>>([]);
const total = ref(0);
const token = ref<string | null>(null);
const profile = ref<ProfileIdentity>({});

watch(total, () => emit('change', total.value));

watch(() => props.entity, async () => {
    upload.value = false;
    blobs.value = [];
    await refresh();
});

onMounted(async () => {
    token.value = (await Preferences.get({ key: 'token' })).value;
    profile.value = await loadProfileIdentity();
    await refresh();
});

function toError(err: unknown): Error {
    return err instanceof Error ? err : new Error(String(err));
}

function isImage(blob: CoreBlob): boolean {
    return IMAGE_TYPES.includes(blob.mime);
}

function canPreview(blob: CoreBlob): boolean {
    return !!props.preview && isImage(blob);
}

function canDelete(blob: CoreBlob): boolean {
    if (!props.edit) return false;
    return !!props.creator || (!!blob.username && blob.username === profile.value.username);
}

function describe(blob: CoreBlob): string {
    return [
        formatBytes(blob.size),
        new Date(blob.created).toLocaleString(),
        blob.username || blob.layer?.name,
    ].filter(Boolean).join(' · ');
}

async function fetchPage(page: number): Promise<CoreBlobList> {
    const res = await server.GET('/api/core/entity/{:entity}/blob', {
        params: {
            path: { ':entity': props.entity },
            query: {
                limit: PAGE_SIZE,
                page,
                order: 'desc',
                sort: 'created',
                filter: '',
            }
        }
    });

    if (res.error) throw new Error(res.error.message);

    // openapi-fetch widens the coordinate 2-tuple the API declares
    return res.data as CoreBlobList;
}

async function refresh(): Promise<void> {
    const entity = props.entity;

    loading.value = true;
    error.value = undefined;

    try {
        const list = await fetchPage(0);
        if (entity !== props.entity) return;

        blobs.value = list.items;
        total.value = list.total;
    } catch (err) {
        if (entity !== props.entity) return;
        error.value = toError(err);
    }

    loading.value = false;
}

async function loadMore(): Promise<void> {
    loadingMore.value = true;
    error.value = undefined;

    try {
        const list = await fetchPage(Math.floor(blobs.value.length / PAGE_SIZE));
        const known = new Set(blobs.value.map((blob) => blob.id));

        blobs.value.push(...list.items.filter((blob) => !known.has(blob.id)));
        total.value = list.total;
    } catch (err) {
        error.value = toError(err);
    }

    loadingMore.value = false;
}

function startUpload(): void {
    error.value = undefined;
    upload.value = true;
}

function uploadURL(): URL {
    return stdurl(`/api/core/entity/${props.entity}/blob`);
}

function uploadFailed(err: Error): void {
    upload.value = false;
    error.value = err;
}

async function uploadComplete(): Promise<void> {
    upload.value = false;
    await refresh();
}

function rawURL(blob: CoreBlob): string {
    const url = stdurl(`/api/core/entity/${props.entity}/blob/${blob.id}/raw`);
    if (token.value) url.searchParams.set('token', token.value);
    return url.toString();
}

async function open(blob: CoreBlob): Promise<void> {
    if (!canPreview(blob)) return await download(blob);

    floatStore.addAttachment({
        hash: blob.id,
        ext: `.${blob.mime.replace('image/', '')}`,
        name: blob.name,
        size: blob.size,
        created: blob.created,
        url: rawURL(blob),
    });
}

async function download(blob: CoreBlob): Promise<void> {
    error.value = undefined;

    try {
        const url = stdurl(`/api/core/entity/${props.entity}/blob/${blob.id}/raw`);
        url.searchParams.set('download', 'true');
        await std(url, { download: blob.name });
    } catch (err) {
        error.value = toError(err);
    }
}

async function remove(blob: CoreBlob): Promise<void> {
    error.value = undefined;

    try {
        const res = await server.DELETE('/api/core/entity/{:entity}/blob/{:blob}', {
            params: { path: { ':entity': props.entity, ':blob': blob.id } },
        });

        if (res.error) throw new Error(res.error.message);

        blobs.value = blobs.value.filter((b) => b.id !== blob.id);
        total.value -= 1;
    } catch (err) {
        error.value = toError(err);
    }
}
</script>

<style scoped>
.blob-open {
    min-width: 0;
    background: none;
    border: 0;
}

.blob-thumb {
    width: 48px;
    height: 48px;
    object-fit: cover;
    background-color: var(--cloudtak-inset-bg);
    border: 1px solid var(--cloudtak-inset-border);
}
</style>

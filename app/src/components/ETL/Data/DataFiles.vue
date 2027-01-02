<template>
    <div>
        <div class='card-header d-flex'>
            <h3 class='card-title'>
                Data Assets
            </h3>

            <div class='ms-auto btn-list'>
                <TablerIconButton
                    title='Upload'
                    @click='upload = true'
                >
                    <IconPlus
                        :size='32'
                        stroke='1'
                    />
                </TablerIconButton>
                <TablerRefreshButton
                    title='Refresh'
                    :size='32'
                    :loading='loading.list'
                    @click='fetchList'
                />
            </div>
        </div>

        <div
            v-if='!err && !upload && !loading.list && list.assets.length'
            class='table-responsive'
        >
            <table class='table table-hover table-vcenter card-table'>
                <thead>
                    <tr>
                        <th>Name</th>
                        <th>Size</th>
                        <th>Updated</th>
                    </tr>
                </thead>
                <tbody>
                    <tr
                        v-for='asset in list.assets'
                        :key='asset.name'
                    >
                        <td>
                            <div class='d-flex align-items-center'>
                                <div class='btn-list'>
                                    <span
                                        v-if='asset.visualized'
                                        title='Visualizable'
                                    >
                                        <IconMap
                                            :size='32'
                                            stroke='1'
                                        />
                                    </span>
                                    <span
                                        v-else
                                        title='Not Cloud Optimized'
                                    >
                                        <IconMapOff
                                            size='32'
                                            stroke='1'
                                        />
                                    </span>
                                </div>

                                <span
                                    class='mx-2'
                                    v-text='asset.name'
                                />

                                <span
                                    v-if='data.mission_sync && asset.sync'
                                    title='Syncing'
                                >
                                    <IconRefreshDot
                                        :size='32'
                                        stroke='1'
                                        class='text-green'
                                    />
                                </span>
                                <IconRefreshOff
                                    v-else-if='data.mission_sync && !asset.sync'
                                    :size='32'
                                    stroke='1'
                                />
                            </div>
                        </td>
                        <td>
                            <TablerBytes :bytes='asset.size' />
                        </td>
                        <td class='d-flex align-items-center'>
                            <Time
                                :date='asset.updated'
                                format='short'
                            />
                            <div class='ms-auto btn-list'>
                                <TablerDelete
                                    title='Delete Asset'
                                    displaytype='icon'
                                    @delete='deleteAsset(asset)'
                                />
                                <TablerIconButton
                                    title='Download Asset'
                                    @click='downloadAsset(asset)'
                                >
                                    <IconDownload
                                        :size='32'
                                        stroke='1'
                                    />
                                </TablerIconButton>
                            </div>
                        </td>
                    </tr>
                </tbody>
            </table>
        </div>
        <div
            v-else
            class='card-body'
        >
            <template v-if='err'>
                <TablerAlert
                    title='Asset Error'
                    :err='err'
                    :compact='true'
                />
            </template>
            <TablerLoading v-else-if='loading.list' />
            <Upload
                v-else-if='upload'
                :url='uploadURL()'
                @cancel='upload = false'
                @done='fetchList'
            />
            <TablerNone
                v-else-if='!list.assets.length'
                :create='false'
                :compact='true'
            />
        </div>
    </div>
</template>

<script setup lang="ts">
import { ref, onMounted } from 'vue';
import { Preferences } from '@capacitor/preferences';
import { useRoute } from 'vue-router';
import { server, stdurl } from '../../../std.ts';
import {
    IconRefreshDot,
    IconRefreshOff,
    IconPlus,
    IconMap,
    IconMapOff,
    IconDownload,
} from '@tabler/icons-vue';
import Upload from '../../util/Upload.vue';
import {
    TablerAlert,
    TablerNone,
    TablerDelete,
    TablerIconButton,
    TablerLoading,
    TablerBytes,
    TablerRefreshButton,
} from '@tak-ps/vue-tabler';
import Time from '../../util/Time.vue';
import { openExternalUrl } from '../../../utils/capacitor.ts';

type Asset = {
    name: string;
    size: number;
    updated: number;
    visualized?: string;
    sync: boolean;
};

type AssetList = {
    total: number;
    assets: Asset[];
    tiles?: { url: string };
};

defineProps<{
    data: {
        mission_sync?: boolean;
        [key: string]: unknown;
    };
}>();

const emit = defineEmits<{
    (e: 'assets', list: AssetList): void;
}>();

const route = useRoute();

const err = ref<unknown>(null);
const upload = ref(false);
const loading = ref({ list: true });
const list = ref<AssetList>({ total: 0, assets: [] });

onMounted(async () => {
    await fetchList();
});

function uploadURL() {
    return stdurl(`/api/connection/${route.params.connectionid}/data/${route.params.dataid}/asset`);
}

function splitAssetName(name: string): { asset: string; ext: string } {
    const idx = name.lastIndexOf('.');
    if (idx <= 0 || idx === name.length - 1) {
        throw new Error(`Unsupported asset name: ${name}`);
    }

    return {
        asset: name.slice(0, idx),
        ext: name.slice(idx + 1),
    };
}

async function downloadAsset(asset: Asset) {
    const { value: token } = await Preferences.get({ key: 'token' });
    const url = stdurl(`/api/connection/${route.params.connectionid}/data/${route.params.dataid}/asset/${asset.name}`);
    if (token) url.searchParams.set('token', token);
    await openExternalUrl(url);
}

async function deleteAsset(asset: Asset) {
    loading.value.list = true;
    const parts = splitAssetName(asset.name);
    const { error } = await server.DELETE('/api/connection/{:connectionid}/data/{:dataid}/asset/{:asset}.{:ext}', {
        params: {
            path: {
                ':connectionid': Number(route.params.connectionid),
                ':dataid': Number(route.params.dataid),
                ':asset': parts.asset,
                ':ext': parts.ext,
            }
        }
    });

    if (error) throw new Error(error.message);

    await fetchList();
}

async function fetchList() {
    upload.value = false;
    try {
        loading.value.list = true;
        err.value = null;
        const { data, error } = await server.GET('/api/connection/{:connectionid}/data/{:dataid}/asset', {
            params: {
                path: {
                    ':connectionid': Number(route.params.connectionid),
                    ':dataid': Number(route.params.dataid),
                }
            }
        });

        if (error) throw new Error(error.message);

        list.value = data as AssetList;
        loading.value.list = false;
        emit('assets', list.value);
    } catch (e) {
        err.value = e;
    }
}
</script>

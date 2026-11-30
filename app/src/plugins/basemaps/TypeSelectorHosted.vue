<template>
    <div class='row row-cards'>
        <TypeSelectorSelected
            :type='type'
            @change-type='emit("change-type")'
        />

        <div class='col-12'>
            <TablerLoading v-if='loading.config' />
            <template v-else>
                <TablerInput
                    v-model='paging.filter'
                    icon='search'
                    placeholder='Filter tilesets'
                    class='mb-3'
                />

                <TablerLoading
                    v-if='loading.list'
                    :inline='true'
                    desc='Loading Tilesets'
                />
                <TablerNone
                    v-else-if='!list.items.length'
                    :create='false'
                    label='No Hosted Tilesets'
                />
                <template v-else>
                    <div class='d-flex flex-column gap-2'>
                        <StandardItem
                            v-for='tile in list.items'
                            :key='tile.name'
                            class='d-flex align-items-center gap-3 px-3 py-2'
                            :class='{ "bg-blue": selected === tile.name }'
                            @click='select(tile)'
                        >
                            <IconDatabase
                                :size='24'
                                stroke='1'
                            />
                            <span class='fw-semibold'>{{ displayName(tile.name) }}</span>
                        </StandardItem>
                    </div>

                    <div class='d-flex mt-2'>
                        <div class='ms-auto'>
                            <TablerPager
                                v-if='list.total > paging.limit'
                                :page='paging.page'
                                :total='list.total'
                                :limit='paging.limit'
                                @page='paging.page = $event'
                            />
                        </div>
                    </div>
                </template>
            </template>
        </div>
    </div>
</template>

<script setup lang='ts'>
import { ref, watch, onMounted } from 'vue';
import { Preferences } from '@capacitor/preferences';
import { server, std, stdurl } from '../../std.ts';
import StandardItem from '../../components/CloudTAK/util/StandardItem.vue';
import TypeSelectorSelected from './TypeSelectorSelected.vue';
import { fromImport } from './modes.ts';
import type { BasemapImported } from './modes.ts';
import type { BasemapImport, BasemapSourceType } from './types.ts';
import {
    TablerNone,
    TablerInput,
    TablerPager,
    TablerLoading,
} from '@tak-ps/vue-tabler';
import {
    IconDatabase,
} from '@tabler/icons-vue';

defineProps<{
    type: BasemapSourceType;
}>();

const emit = defineEmits<{
    'change-type': [];
    imported: [value: BasemapImported];
}>();

const loading = ref({
    config: true,
    list: true,
});

const selected = ref<string | null>(null);
const config = ref<{ url: string }>();

const paging = ref({
    filter: '',
    limit: 10,
    page: 0,
});

const list = ref<{ total: number; items: Array<{ name: string }> }>({
    total: 0,
    items: [],
});

watch(paging.value, async () => {
    await listTiles();
});

onMounted(async () => {
    const { data, error } = await server.GET('/api/config/tiles');
    if (error) throw new Error(String(error));
    config.value = data;
    loading.value.config = false;
    await listTiles();
});

function displayName(name: string): string {
    return name.replace(/^public\//, '').replace(/\.pmtiles$/, '');
}

async function select(tile: { name: string }) {
    selected.value = tile.name;

    const name = tile.name.replace(/^public\//, '').replace(/\.pmtiles$/, '');
    const url = stdurl(new URL(config.value!.url + `/tiles/public/${name}`));
    const { value: token } = await Preferences.get({ key: 'token' });
    if (token) url.searchParams.set('token', token);

    const detail = await std(url) as Record<string, unknown>;
    detail.url = url.toString();

    if (Array.isArray(detail.tiles)) {
        detail.tiles = detail.tiles.map((tile) => stripToken(String(tile)));
    }

    emit('imported', fromImport(detail as BasemapImport));
}

function stripToken(tile: string): string {
    const [base, query] = tile.split('?', 2);
    if (!query) return tile;
    const params = new URLSearchParams(query);
    params.delete('token');
    return params.size ? `${base}?${params.toString()}` : base;
}

async function listTiles() {
    loading.value.list = true;
    const url = stdurl(new URL(config.value!.url + '/tiles/public'));
    const { value: token } = await Preferences.get({ key: 'token' });
    if (token) url.searchParams.set('token', token);
    url.searchParams.set('filter', paging.value.filter);
    url.searchParams.set('limit', String(paging.value.limit));
    url.searchParams.set('page', String(paging.value.page));
    list.value = await std(url) as { total: number; items: Array<{ name: string }> };
    loading.value.list = false;
}
</script>

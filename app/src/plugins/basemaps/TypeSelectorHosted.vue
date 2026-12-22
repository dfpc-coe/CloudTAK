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
import { getRuntimeToken, getTiles } from '../../std.ts';
import StandardItem from '../../components/CloudTAK/util/StandardItem.vue';
import TypeSelectorSelected from './TypeSelectorSelected.vue';
import { fromImport } from './modes.ts';
import type { BasemapImported } from './modes.ts';
import type { BasemapSourceType } from './types.ts';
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
let tiles: Awaited<ReturnType<typeof getTiles>>;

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
    tiles = await getTiles();
    loading.value.config = false;
    await listTiles();
});

function displayName(name: string): string {
    return name.replace(/^public\//, '').replace(/\.pmtiles$/, '');
}

async function select(tile: { name: string }) {
    selected.value = tile.name;

    const name = tile.name.replace(/^public\//, '').replace(/\.pmtiles$/, '');
    const res = await tiles.GET('/tiles/public/{:name}', {
        params: {
            path: { ':name': name },
            query: { token: await getRuntimeToken() ?? '' }
        }
    });
    if (res.error) throw new Error(res.error.message);

    emit('imported', fromImport({
        ...res.data,
        tiles: res.data.tiles.map(stripToken)
    }));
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
    const res = await tiles.GET('/tiles/public', {
        params: { query: { token: await getRuntimeToken() ?? '' } }
    });
    if (res.error) throw new Error(res.error.message);
    list.value = res.data;
    loading.value.list = false;
}
</script>

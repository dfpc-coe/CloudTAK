<template>
    <div>
        <div class='d-flex align-items-center user-select-none'>
            <label class='mx-1 mb-1'>Public Tiles Selection</label>
        </div>
        <div class='card'>
            <div class='card-body'>
                <TablerLoading
                    v-if='loading.main'
                    :inline='true'
                    desc='Loading Tiles'
                />
                <TablerLoading
                    v-else-if='loading.tiles'
                    :inline='true'
                    desc='Loading Tile Metadata'
                />
                <template v-else-if='selected'>
                    <div class='col-12 d-flex align-items-center user-select-none'>
                        <div v-text='selected.name' />
                        <div class='ms-auto btn-list'>
                            <TablerIconButton
                                title='Remove Tile'
                                @click='selected = undefined'
                            >
                                <IconX
                                    :size='32'
                                    stroke='1'
                                />
                            </TablerIconButton>
                        </div>
                    </div>
                </template>
                <template v-else>
                    <TablerInput
                        v-model='paging.filter'
                        placeholder='Task Filter...'
                        class='pb-2'
                    />

                    <div
                        v-if='loading.list'
                        class='card-body'
                    >
                        <TablerLoading desc='Loading Tasks' />
                    </div>
                    <TablerNone
                        v-else-if='list.total === 0'
                        :create='false'
                        :compact='true'
                        label='No Tasks'
                    />
                    <template
                        v-for='task in list.items'
                        v-else
                    >
                        <div
                            class='cloudtak-hover px-2 py-2 cursor-pointer rounded user-select-none d-flex align-items-center'
                            @click='select(task)'
                        >
                            <div v-text='task.name.replace(/^public\//, "").replace(/\.pmtiles$/, "")' />
                        </div>
                    </template>
                </template>
            </div>
            <div
                v-if='!loading.main && !loading.task && list.total > paging.limit && !selected?.id'
                class='card-footer d-flex'
            >
                <div class='ms-auto'>
                    <TablerPager
                        :page='paging.page'
                        :total='list.total'
                        :limit='paging.limit'
                        @page='paging.page = $event'
                    />
                </div>
            </div>
        </div>
    </div>
</template>

<script setup lang='ts'>
import { ref, watch, onMounted } from 'vue';
import { getRuntimeToken, getTiles } from '../../std.ts';
import type { APIList } from '../../types.ts';
import {
    IconX,
} from '@tabler/icons-vue';
import {
    TablerLoading,
    TablerInput,
    TablerPager,
    TablerNone,
    TablerIconButton,
} from '@tak-ps/vue-tabler';

interface TileDetail {
    name: string;
    url?: string;
    [key: string]: unknown;
}

const emit = defineEmits<{
    (e: 'select', tile: TileDetail | undefined): void;
}>();

const props = withDefaults(defineProps<{
    url?: string;
}>(), {
    url: undefined,
});

const loading = ref<Record<string, boolean>>({
    main: true,
    modal: true,
    list: true,
});

let tiles: Awaited<ReturnType<typeof getTiles>> | undefined;

const selected = ref<TileDetail>();

const paging = ref({
    filter: '',
    limit: 10,
    page: 0
});

const list = ref<APIList<TileDetail>>({
    total: 0,
    items: []
});

watch(selected, () => {
    if (selected.value) {
        emit('select', selected.value);
    } else {
        emit('select', undefined);
    }
}, {
    deep: true
});

watch(paging.value, async () => {
    await listTiles();
});

watch(() => props.url, async () => {
    await fetchSelected();
});

onMounted(async () => {
    await listTiles();
    await fetchSelected();

    loading.value.main = false;
});

async function fetchTile(name: string): Promise<TileDetail> {
    tiles ??= await getTiles();

    const res = await tiles.GET('/tiles/public/{:name}', {
        params: {
            path: { ':name': name },
            query: { token: await getRuntimeToken() ?? '' }
        }
    });
    if (res.error) throw new Error(res.error.message);

    return { ...res.data, url: res.response.url };
}

async function fetchSelected() {
    if (props.url && !selected.value) {
        try {
            // Extract the public tile name from the URL path
            const u = new URL(props.url);
            const match = u.pathname.match(/\/tiles\/public\/([a-zA-Z0-9._-]+)/);

            if (match && match[1]) {
                selected.value = await fetchTile(match[1]);
            }
        } catch (err) {
            console.error('Failed to parse URL for Public Tile', err);
        }
    }
}

async function select(tile: TileDetail) {
    loading.value.tiles = true;

    selected.value = await fetchTile(tile.name.replace(/^public\//, "").replace(/\.pmtiles$/, ''));

    loading.value.tiles = false;
}

async function listTiles() {
    loading.value.list = true;
    tiles ??= await getTiles();

    const res = await tiles.GET('/tiles/public', {
        params: { query: { token: await getRuntimeToken() ?? '' } }
    });
    if (res.error) throw new Error(res.error.message);
    list.value = res.data;

    loading.value.list = false;
}
</script>

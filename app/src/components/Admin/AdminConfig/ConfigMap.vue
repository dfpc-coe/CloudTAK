<template>
    <ConfigPage
        v-model:edit='edit'
        :loading='loading'
        :err='err'
        @save='save'
        @cancel='fetch'
    >
        <ConfigGroup label='Initial View'>
            <ConfigField
                v-model='config["map::center"]'
                :edit='edit'
                :icon='IconMapPin'
                title='Center'
                description='Where the map opens, as latitude,longitude.'
                placeholder='Latitude, Longitude'
                :error='validateLatLng(config["map::center"])'
                mono
            />
            <ConfigField
                v-model='config["map::zoom"]'
                :edit='edit'
                :icon='IconZoomIn'
                title='Zoom'
                type='number'
                inline
            />
            <ConfigField
                v-model='config["map::pitch"]'
                :edit='edit'
                :icon='IconAngle'
                title='Pitch'
                type='number'
                inline
            />
            <ConfigField
                v-model='config["map::bearing"]'
                :edit='edit'
                :icon='IconCompass'
                title='Bearing'
                type='number'
                inline
            />
        </ConfigGroup>

        <ConfigGroup label='Defaults'>
            <ConfigRow
                :icon='IconMap'
                title='Default Basemap'
            >
                <template #below>
                    <BasemapSelect
                        v-model='config["map::basemap"]'
                        :disabled='!edit'
                    />
                </template>
            </ConfigRow>
            <ConfigRow
                :icon='IconMountain'
                title='Default Terrain'
            >
                <template #below>
                    <BasemapSelect
                        v-model='config["map::terrain"]'
                        type='raster-dem'
                        no-value-label='No Default Terrain'
                        :disabled='!edit'
                    />
                </template>
            </ConfigRow>
        </ConfigGroup>

        <ConfigGroup
            label='Favourite Basemaps'
            description='Up to three basemaps offered as quick picks.'
            :none='favs.length ? "" : "No favourite basemaps."'
        >
            <template
                v-if='edit && favs.length < 3'
                #actions
            >
                <ConfigAdd
                    title='Add Favourite'
                    @click='favs.push({ id: null, name: "", image: "" })'
                />
            </template>

            <ConfigRow
                v-for='(fav, i) in favs'
                :key='i'
                :title='edit ? "" : fav.name'
            >
                <template #icon>
                    <img
                        v-if='fav.image'
                        :src='fav.image'
                        :alt='fav.name'
                        class='fav-preview rounded-circle'
                    >
                    <IconPhoto
                        v-else
                        :size='32'
                        stroke='1'
                    />
                </template>
                <template
                    v-if='edit'
                    #below
                >
                    <BasemapSelect v-model='fav.id' />
                    <TablerUploadLogo
                        v-model='fav.image'
                        :input-id='`basemap-fav-image-${i}`'
                        label='Preview Image (PNG)'
                    />
                </template>
                <ConfigRemove
                    v-if='edit'
                    title='Remove Favourite'
                    @click='favs.splice(i, 1)'
                />
            </ConfigRow>
        </ConfigGroup>
    </ConfigPage>
</template>

<script setup lang="ts">
import { ref, onMounted } from 'vue';
import { server } from '../../../std.ts';
import { validateLatLng } from '../../../utils/validators.ts';
import BasemapSelect from '../../util/BasemapSelect.vue';
import {
    TablerUploadLogo,
} from '@tak-ps/vue-tabler';
import {
    IconMapPin,
    IconZoomIn,
    IconAngle,
    IconCompass,
    IconMap,
    IconMountain,
    IconPhoto,
} from '@tabler/icons-vue';
import ConfigPage from './util/ConfigPage.vue';
import ConfigGroup from './util/ConfigGroup.vue';
import ConfigRow from './util/ConfigRow.vue';
import ConfigField from './util/ConfigField.vue';
import ConfigAdd from './util/ConfigAdd.vue';
import ConfigRemove from './util/ConfigRemove.vue';

const loading = ref<boolean>(false);
const edit = ref<boolean>(false);
const err = ref<Error | null>(null);

const config = ref<{
    'map::center': string;
    'map::zoom': number;
    'map::bearing': number;
    'map::pitch': number;
    'map::basemap': number | null;
    'map::terrain': number | null;
}>({
    'map::center': '40,-100', // Default Lat,Lng
    'map::zoom': 4,
    'map::bearing': 0,
    'map::pitch': 0,
    'map::basemap': null,
    'map::terrain': null
});

type BasemapFavDraft = {
    id: number | null;
    name: string;
    image: string;
};

const favs = ref<Array<BasemapFavDraft>>([]);

onMounted(() => {
     fetch();
});

async function fetch() {
    loading.value = true;
    err.value = null;
    try {
        const res = await server.GET('/api/config', {
            params: {
                query: {
                    keys: [...Object.keys(config.value), 'map::basemap::favs'].join(',')
                }
            }
        });
        if (res.error) throw new Error(res.error.message);

        favs.value = (res.data['map::basemap::favs'] ?? []).map((fav) => ({ ...fav }));

        config.value = {
            // DB is Lng,Lat. UI is Lat,Lng
            'map::center': typeof res.data['map::center'] === 'string'
                ? String(res.data['map::center']).split(',').reverse().join(',')
                : config.value['map::center'],
            'map::zoom': res.data['map::zoom'] ?? config.value['map::zoom'],
            'map::bearing': res.data['map::bearing'] ?? config.value['map::bearing'],
            'map::pitch': res.data['map::pitch'] ?? config.value['map::pitch'],
            'map::basemap': res.data['map::basemap'] ?? config.value['map::basemap'],
            'map::terrain': res.data['map::terrain'] ?? config.value['map::terrain'],
        };
    } catch (error) {
        err.value = error instanceof Error ? error : new Error(String(error));
    }
    loading.value = false;
}

async function save() {
    loading.value = true;
    err.value = null;
    try {
        const payload = { ...config.value };
        // Save as Lng,Lat
        payload['map::center'] = payload['map::center'].split(',').reverse().join(',');

        const favsPayload: Array<{ id: number; name: string; image: string }> = [];
        for (const fav of favs.value) {
            if (fav.id === null) {
                throw new Error('Each Favourite Basemap must have a Basemap selected');
            } else if (!fav.image) {
                throw new Error('Each Favourite Basemap must have a Preview Image');
            } else if (favsPayload.some((existing) => existing.id === fav.id)) {
                throw new Error('Favourite Basemaps must be unique');
            }

            const basemapRes = await server.GET('/api/basemap/{:basemapid}', {
                params: { path: { ':basemapid': fav.id } }
            });

            if (basemapRes.error) throw new Error(basemapRes.error.message);
            if (typeof basemapRes.data === 'string' || !basemapRes.data) throw new Error('Unexpected Basemap Response');

            favsPayload.push({
                id: fav.id,
                name: basemapRes.data.name,
                image: fav.image
            });
        }

        const res = await server.PUT('/api/config', {
            body: {
                ...payload,
                'map::basemap::favs': favsPayload.length ? favsPayload : null
            }
        });
        if (res.error) throw new Error(res.error.message);

        favs.value = favsPayload.map((fav) => ({ ...fav }));

        edit.value = false;
    } catch (error) {
        err.value = error instanceof Error ? error : new Error(String(error));
        console.error('Failed to save Map config:', error);
    }
    loading.value = false;
}
</script>

<style scoped>
.fav-preview {
    width: 2rem;
    height: 2rem;
    object-fit: cover;
}
</style>

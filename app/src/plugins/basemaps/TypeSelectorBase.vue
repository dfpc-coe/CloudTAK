<template>
    <TypeSelectorSelected
        v-if='showSelectedBanner'
        :type='type'
        @change-type='emit("change-type")'
    />

    <TablerInlineAlert
        v-if='warnSharing'
        severity='danger'
        title='You are disabling sharing'
        description='Disabling sharing will prevent other users from sharing the basemap and will also disable their access if the basemap has already been shared'
        :dismissable='true'
    />

    <div class='col-12 mt-3'>
        <TablerInput
            v-model='editing.name'
            required
            label='Name'
            :error='errors.name'
        >
            <TablerToggle
                v-model='editing.sharing_enabled'
                label='Enable Sharing'
                @change='warnSharing = !editing.sharing_enabled'
            />
        </TablerInput>
    </div>
    <div
        v-if='isSystemAdmin'
        class='col-12 mt-3'
    >
        <TablerPillGroup
            :model-value='editing.overlay ? "overlay" : "basemap"'
            :options='[
                { value: "basemap", label: "Basemap" },
                { value: "overlay", label: "Overlay" }
            ]'
            @update:model-value='(v: string) => editing.overlay = v === "overlay"'
        >
            <template #option='{ option }'>
                <IconMap
                    v-if='option.value === "basemap"'
                    :size='20'
                    stroke='1'
                />
                <IconStack2
                    v-else
                    :size='20'
                    stroke='1'
                />
                <span class='mx-2'>{{ option.label }}</span>
            </template>
        </TablerPillGroup>
    </div>
    <slot name='source'>
        <div class='col-md-12'>
            <TablerInput
                v-model='editing.url'
                required
                :label='config.urlLabel'
                :description='config.urlDescription'
                :placeholder='config.urlPlaceholder'
                :error='errors.url'
            >
                <div
                    v-if='config.urlTokens.length'
                    class='btn-list'
                >
                    <TablerBadge
                        v-for='token in config.urlTokens'
                        :key='token.value'
                        :title='token.tooltip'
                        class='cursor-pointer'
                        background-color='rgba(6, 182, 212, 0.15)'
                        border-color='rgba(6, 182, 212, 0.4)'
                        text-color='#0891b2'
                        @click='editing.url = editing.url + token.value'
                    >
                        {{ token.value }}
                    </TablerBadge>
                </div>
            </TablerInput>
        </div>
    </slot>

    <div
        v-if='editing.iconset'
        class='col-12 mt-3'
    >
        <label class='form-label'>Imported Icons</label>
        <div class='border rounded p-2'>
            <div class='d-flex align-items-center mb-2'>
                <IconPhoto
                    :size='20'
                    stroke='1'
                />
                <span
                    class='mx-2 text-truncate'
                    v-text='editing.iconset.name'
                />
                <TablerBadge
                    class='ms-auto'
                    text-color='var(--tblr-body-color)'
                >
                    {{ editing.iconset.icons.length }} {{ editing.iconset.icons.length === 1 ? 'icon' : 'icons' }}
                </TablerBadge>
            </div>
            <div class='basemap-iconset-icons'>
                <IconTile
                    v-for='icon in editing.iconset.icons'
                    :key='icon.path'
                    :icon='icon'
                    :src='icon.data'
                    tabindex='-1'
                />
            </div>
        </div>
    </div>

    <label
        class='subheader mt-3 cursor-pointer'
        @click='advanced = !advanced'
    >
        <IconSquareChevronRight
            v-if='!advanced'
            :size='32'
            stroke='1'
        />
        <IconChevronDown
            v-else
            :size='32'
            stroke='1'
        />
        Advanced Options
    </label>

    <div
        v-if='advanced'
        class='col-12'
    >
        <div class='row g-2'>
            <div
                v-if='showTypeField'
                class='col-12 mt-3'
            >
                <TablerEnum
                    v-model='editing.type'
                    required
                    label='Type'
                    :options='["raster", "raster-dem", "vector"]'
                />
            </div>
            <div
                v-if='editing.type === "raster-dem"'
                class='col-12 mt-3'
            >
                <TablerEnum
                    v-model='editing.encoding'
                    label='Terrain Encoding'
                    :options='["mapbox", "terrarium"]'
                />
            </div>
            <div
                v-if='isSystemAdmin'
                class='col-12 mt-3'
            >
                <TablerEnum
                    v-model='scope'
                    required
                    label='Access Scope'
                    :options='["user", "server"]'
                />
            </div>
            <SelectBasemapCollection
                v-model='editing.collection'
                :overlay='editing.overlay'
            />
            <div class='col-12'>
                <TablerInput
                    v-model='editing.attribution'
                    label='Attribution'
                    placeholder='Optional Attribution'
                />
            </div>

            <div
                v-if='editing.type === "vector" && vectorLayers.length'
                class='col-12'
            >
                <HandleForm
                    v-model='vectorTitleField'
                    label='Feature Title Field'
                    description='Feature property used as the vector title. Type {{ to browse fields discovered from vector_layers.'
                    :schema='vectorTitleSchema'
                />
            </div>

            <slot name='advanced' />

            <template v-if='isSystemAdmin'>
                <div class='col-12'>
                    <TablerToggle
                        v-model='editing.hidden'
                        label='Hidden'
                        description='Hide this layer from the default list'
                    >
                        <TablerBadge
                            text-color='var(--tblr-body-color)'
                        >
                            admin
                        </TablerBadge>
                    </TablerToggle>
                </div>
                <div class='col-12'>
                    <TablerInput
                        v-if='editing.frequency !== undefined && editing.frequency !== null'
                        :model-value='editing.frequency'
                        label='Update Frequency (Seconds)'
                        description='How often to refresh the tiles in seconds'
                        @update:model-value='editing.frequency = Number($event) || 0'
                    >
                        <TablerBadge
                            text-color='var(--tblr-body-color)'
                        >
                            admin
                        </TablerBadge>
                        <TablerToggle
                            :model-value='true'
                            label='Enabled'
                            @click='editing.frequency = null'
                        />
                    </TablerInput>
                    <div v-else>
                        <TablerToggle
                            :model-value='false'
                            label='Enable Auto-Update Frequency'
                            description='Automatically refresh the tiles periodically'
                            @click='editing.frequency = 60'
                        >
                            <TablerBadge
                                text-color='var(--tblr-body-color)'
                            >
                                admin
                            </TablerBadge>
                        </TablerToggle>
                    </div>
                </div>
                <div
                    v-if='editing.type === "vector"'
                    class='col-12'
                >
                    <div class='row g-2 my-2 border rounded'>
                        <div class='col-12'>
                            <TablerToggle
                                v-model='editing.snapping_enabled'
                                label='Enable Snapping'
                                description='Allow drawing tools to snap to the underlying vector features'
                            >
                                <TablerBadge
                                    text-color='var(--tblr-body-color)'
                                >
                                    admin
                                </TablerBadge>
                            </TablerToggle>
                        </div>
                        <div
                            v-if='editing.snapping_enabled'
                            class='col-12'
                        >
                            <TablerEnum
                                v-if='vectorLayerOptions.length'
                                v-model='editing.snapping_layer'
                                label='Snapping Layer'
                                description='Choose the vector layer to snap drawing tools to'
                                :options='vectorLayerOptions'
                            />
                            <TablerInput
                                v-else
                                v-model='editing.snapping_layer'
                                label='Snapping Layer'
                                description='The specific layer name within the vector tiles to snap to'
                            />
                        </div>
                    </div>
                </div>
            </template>
        </div>
    </div>
</template>

<script setup lang='ts'>
import { computed, ref } from 'vue';
import {
    TablerBadge,
    TablerInlineAlert,
    TablerPillGroup,
    TablerToggle,
    TablerEnum,
    TablerInput,
} from '@tak-ps/vue-tabler';
import { IconChevronDown, IconMap, IconPhoto, IconSquareChevronRight, IconStack2 } from '@tabler/icons-vue';
import HandleForm from '../../components/util/HandleForm.vue';
import SelectBasemapCollection from '../../components/CloudTAK/util/SelectBasemapCollection.vue';
import IconTile from '../../components/CloudTAK/util/IconTile.vue';
import TypeSelectorSelected from './TypeSelectorSelected.vue';
import { BasemapTypeConfig } from './types.ts';
import type { BasemapErrors, BasemapScope } from './modes.ts';
import type { BasemapSourceType, EditingBasemap, VectorLayerDescriptor } from './types.ts';

const editing = defineModel<EditingBasemap>('editing', { required: true });
const scope = defineModel<BasemapScope>('scope', { required: true });
const warnSharing = defineModel<boolean>('warnSharing', { required: true });

const props = defineProps<{
    type: BasemapSourceType;
    basemapId?: number;
    vectorLayers: VectorLayerDescriptor[];
    errors: BasemapErrors;
    isSystemAdmin: boolean;
}>();

const emit = defineEmits<{
    'change-type': [];
}>();

const config = BasemapTypeConfig[props.type];
const showSelectedBanner = computed(() => !props.basemapId);
const showTypeField = computed(() => !config.fixedType);
const advanced = ref(false);

const vectorTitleSchema = computed(() => {
    const fields = new Set<string>();

    for (const layer of props.vectorLayers || []) {
        for (const field of Object.keys(layer.fields || {})) {
            fields.add(field);
        }
    }

    return {
        type: 'object',
        properties: Object.fromEntries(Array.from(fields).sort().map((field) => {
            return [field, { type: 'string' }];
        }))
    };
});

const vectorTitleField = computed({
    get: () => {
        return editing.value.title || '';
    },
    set: (value: string) => {
        editing.value.title = value.trim();
    }
});

const vectorLayerOptions = computed(() => {
    const ids = new Set<string>();

    for (const layer of props.vectorLayers || []) {
        if (layer.id) ids.add(layer.id);
    }

    const current = editing.value.snapping_layer;
    if (current) ids.add(current);

    return Array.from(ids).sort();
});
</script>

<style scoped>
.basemap-iconset-icons {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(88px, 1fr));
    gap: 0.5rem;
    max-height: 12rem;
    overflow-y: auto;
}

.basemap-iconset-icons :deep(.icon-tile) {
    cursor: default;
}
</style>

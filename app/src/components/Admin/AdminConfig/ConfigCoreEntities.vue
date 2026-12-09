<template>
    <ConfigPage
        v-model:edit='edit'
        :loading='loading'
        :err='err'
        @save='save'
        @cancel='fetch'
    >
        <ConfigGroup
            label='Event Types'
            description='Preconfigured types that users can choose from when creating a new Core Event.'
            :none='config["core::event::types"].length ? "" : "No preconfigured Event Types."'
        >
            <template
                v-if='edit'
                #actions
            >
                <ConfigAdd
                    title='Add Event Type'
                    @click='addType()'
                />
            </template>

            <ConfigRow
                v-for='(eventType, index) in config["core::event::types"]'
                :key='index'
                :title='edit ? "" : eventType.name'
                :description='edit ? "" : (eventType.type ? symbolLabel(eventType.type) : "No 2525E symbol")'
            >
                <template #icon>
                    <img
                        v-if='eventType.icon'
                        :src='eventType.icon'
                        alt='Event Type icon'
                        class='event-type-icon'
                    >
                    <IconCalendarEvent
                        v-else
                        :size='32'
                        stroke='1'
                    />
                </template>
                <template
                    v-if='edit'
                    #below
                >
                    <TablerInput
                        v-model='eventType.name'
                        :error='typeNameError(eventType)'
                        label='Name'
                        placeholder='Wildfire'
                    />

                    <label class='form-label mt-3'>2525E Symbol</label>
                    <div
                        v-if='eventType.type'
                        class='d-flex align-items-center gap-2 px-3 form-select event-type-symbol'
                    >
                        <span
                            class='flex-grow-1 user-select-none text-truncate font-monospace'
                            v-text='symbolLabel(eventType.type)'
                        />
                        <IconX
                            :size='16'
                            stroke='1'
                            class='cursor-pointer flex-shrink-0 text-muted'
                            @click.stop='clearSymbol(index)'
                        />
                    </div>
                    <template v-else>
                        <TablerInput
                            v-model='symbolFilter'
                            icon='search'
                            placeholder='Search 2525E Symbols...'
                            @update:model-value='pickerIndex = index'
                        />

                        <TablerLoading
                            v-if='symbolLoading'
                            :compact='true'
                            desc='Loading Symbols'
                        />
                        <TablerNone
                            v-else-if='!symbols.length'
                            :compact='true'
                            :create='false'
                            label='No Symbols'
                        />
                        <div
                            v-else
                            class='overflow-auto border rounded event-type-symbols'
                        >
                            <div
                                v-for='symbol in symbols'
                                :key='symbol.sidc'
                                class='px-2 py-1 cloudtak-hover cursor-pointer user-select-none text-truncate'
                                @click='selectSymbol(index, symbol)'
                            >
                                {{ symbol.name }}
                            </div>
                        </div>
                    </template>

                    <TablerUploadLogo
                        v-model='eventType.icon'
                        :input-id='`core-entity-type-icon-${index}`'
                        label='Custom Icon (Optional)'
                    />
                </template>
                <ConfigRemove
                    v-if='edit'
                    title='Remove Event Type'
                    @click='removeType(index)'
                />
            </ConfigRow>
        </ConfigGroup>
    </ConfigPage>
</template>

<script setup lang="ts">
import { ref, watch, onMounted } from 'vue';
import { server } from '../../../std.ts';
import { validateTextNotEmpty } from '../../../utils/validators.ts';
import {
    TablerLoading,
    TablerNone,
    TablerInput,
    TablerUploadLogo,
} from '@tak-ps/vue-tabler';
import {
    IconCalendarEvent,
    IconX,
} from '@tabler/icons-vue';
import ConfigPage from './util/ConfigPage.vue';
import ConfigGroup from './util/ConfigGroup.vue';
import ConfigRow from './util/ConfigRow.vue';
import ConfigAdd from './util/ConfigAdd.vue';
import ConfigRemove from './util/ConfigRemove.vue';

type CoreEntityType = {
    name: string;
    type: string;
    icon: string;
};

type CoreEntityTypesConfig = {
    'core::event::types': CoreEntityType[];
};

type Symbol2525E = {
    sidc: string;
    name: string;
};

function createType(): CoreEntityType {
    return {
        name: '',
        type: '',
        icon: '',
    };
}

function cloneTypes(types: unknown): CoreEntityType[] {
    if (!Array.isArray(types)) return [];

    return types.map((eventType) => {
        const value = eventType as Partial<CoreEntityType> | null;

        return {
            name: typeof value?.name === 'string' ? value.name : '',
            type: typeof value?.type === 'string' ? value.type : '',
            icon: typeof value?.icon === 'string' ? value.icon : '',
        };
    });
}

const loading = ref(false);
const edit = ref(false);
const err = ref<Error | null>(null);

const pickerIndex = ref<number | undefined>(undefined);
const symbolFilter = ref('');
const symbolLoading = ref(false);
const symbols = ref<Symbol2525E[]>([]);
const symbolNames = ref<Record<string, string>>({});

const config = ref<CoreEntityTypesConfig>({
    'core::event::types': [],
});

onMounted(async () => {
    void fetch();
    await fetchSymbols();
});

watch(symbolFilter, async () => {
    await fetchSymbols();
});

function typeNameError(eventType: CoreEntityType): string {
    return validateTextNotEmpty(eventType.name.trim());
}

function isEmptyType(eventType: CoreEntityType): boolean {
    return !eventType.name.trim() && !eventType.type.trim() && !eventType.icon.trim();
}

function symbolLabel(sidc: string): string {
    return symbolNames.value[sidc] || sidc;
}

function selectSymbol(index: number, symbol: Symbol2525E): void {
    config.value['core::event::types'][index].type = symbol.sidc;
    symbolNames.value[symbol.sidc] = symbol.name;
    pickerIndex.value = undefined;
    symbolFilter.value = '';
}

function clearSymbol(index: number): void {
    config.value['core::event::types'][index].type = '';
}

function addType(): void {
    config.value['core::event::types'].push(createType());
}

function removeType(index: number): void {
    config.value['core::event::types'].splice(index, 1);
}

async function fetchSymbols(): Promise<void> {
    try {
        symbolLoading.value = true;
        const res = await server.GET('/api/type/2525e', {
            params: {
                query: {
                    filter: symbolFilter.value,
                    identity: 'f',
                    limit: 20
                }
            }
        });

        if (res.error) throw new Error(res.error.message);
        symbols.value = res.data.items.map((item) => {
            return { sidc: item.sidc, name: item.name };
        });
    } catch (error) {
        err.value = error instanceof Error ? error : new Error(String(error));
    }

    symbolLoading.value = false;
}

async function fetch(): Promise<void> {
    loading.value = true;
    err.value = null;

    try {
        const { data, error } = await server.GET('/api/config', {
            params: {
                query: {
                    keys: 'core::event::types'
                }
            }
        });
        if (error) throw new Error(error.message);

        config.value['core::event::types'] = cloneTypes(data['core::event::types']);
    } catch (error) {
        err.value = error instanceof Error ? error : new Error(String(error));
    }

    loading.value = false;
}

async function save(): Promise<void> {
    loading.value = true;
    err.value = null;

    try {
        const types = cloneTypes(config.value['core::event::types'])
            .map((eventType) => ({
                name: eventType.name.trim(),
                type: eventType.type.trim(),
                icon: eventType.icon,
            }))
            .filter((eventType) => !isEmptyType(eventType));

        const invalid = types.find((eventType) => {
            return Boolean(typeNameError(eventType)) || !eventType.type;
        });

        if (invalid) {
            throw new Error(`Invalid Event Type entry: ${typeNameError(invalid) || 'A 2525E Symbol is required'}`);
        }

        const { error } = await server.PUT('/api/config', {
            body: {
                'core::event::types': types.map((eventType) => ({
                    name: eventType.name,
                    type: eventType.type,
                    ...(eventType.icon ? { icon: eventType.icon } : {}),
                })),
            }
        });
        if (error) throw new Error(error.message);

        edit.value = false;
        await fetch();
    } catch (error) {
        err.value = error instanceof Error ? error : new Error(String(error));
        console.error('Failed to save Core Event config:', error);
    }

    loading.value = false;
}
</script>

<style scoped>
.event-type-icon {
    width: 2rem;
    height: 2rem;
    object-fit: contain;
}

.event-type-symbol {
    cursor: default;
}

.event-type-symbols {
    max-height: 200px;
}
</style>

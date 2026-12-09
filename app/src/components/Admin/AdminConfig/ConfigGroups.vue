<template>
    <ConfigPage
        v-model:edit='edit'
        :loading='loading'
        :err='err'
        @save='save'
        @cancel='fetch'
    >
        <ConfigGroup
            label='Group Names'
            description='Display names shown in place of the TAK team colours.'
        >
            <ConfigField
                v-for='group in groups'
                :key='group'
                v-model='config[`group::${group}`]'
                :edit='edit'
                :title='group'
                inline
                width='14rem'
            >
                <template #icon>
                    <span
                        class='group-swatch rounded-circle border'
                        :style='{ backgroundColor: colours[group] }'
                    />
                </template>
            </ConfigField>
        </ConfigGroup>
    </ConfigPage>
</template>

<script setup lang="ts">
import { ref, onMounted } from 'vue';
import { server } from '../../../std.ts';
import ConfigPage from './util/ConfigPage.vue';
import ConfigGroup from './util/ConfigGroup.vue';
import ConfigField from './util/ConfigField.vue';

const groups = [
    'Yellow', 'Cyan', 'Green', 'Red', 'Purple', 'Orange', 'Blue',
    'Magenta', 'White', 'Maroon', 'Dark Blue', 'Teal', 'Dark Green', 'Brown'
] as const;

type GroupName = (typeof groups)[number];

const colours: Record<GroupName, string> = {
    'Yellow': '#ffff00',
    'Cyan': '#00ffff',
    'Green': '#00ff00',
    'Red': '#ff0000',
    'Purple': '#800080',
    'Orange': '#ffa500',
    'Blue': '#0000ff',
    'Magenta': '#ff00ff',
    'White': '#ffffff',
    'Maroon': '#800000',
    'Dark Blue': '#00008b',
    'Teal': '#008080',
    'Dark Green': '#006400',
    'Brown': '#a52a2a',
};
type GroupConfigKey = `group::${GroupName}`;
type GroupConfig = Record<GroupConfigKey, string>;

function createGroupConfig(): GroupConfig {
    return {
        'group::Yellow': '',
        'group::Cyan': '',
        'group::Green': '',
        'group::Red': '',
        'group::Purple': '',
        'group::Orange': '',
        'group::Blue': '',
        'group::Magenta': '',
        'group::White': '',
        'group::Maroon': '',
        'group::Dark Blue': '',
        'group::Teal': '',
        'group::Dark Green': '',
        'group::Brown': '',
    };
}

const loading = ref<boolean>(false);
const edit = ref<boolean>(false);
const err = ref<Error | null>(null);

const config = ref<GroupConfig>(createGroupConfig());

onMounted(() => {
     void fetch();
});

async function fetch(): Promise<void> {
    loading.value = true;
    err.value = null;
    try {
        const { data, error } = await server.GET('/api/config', {
            params: {
                query: {
                    keys: Object.keys(config.value).join(',')
                }
            }
        });
        if (error) throw new Error(error.message);
        config.value = {
            ...createGroupConfig(),
            ...data,
        };
    } catch (error) {
        err.value = error instanceof Error ? error : new Error(String(error));
    }
    loading.value = false;
}

async function save(): Promise<void> {
    loading.value = true;
    err.value = null;
    try {
        const { error } = await server.PUT('/api/config', {
            body: config.value
        });
        if (error) throw new Error(error.message);
        edit.value = false;
    } catch (error) {
        err.value = error instanceof Error ? error : new Error(String(error));
        console.error('Failed to save Groups config:', error);
    }
    loading.value = false;
}
</script>

<style scoped>
.group-swatch {
    width: 1.25rem;
    height: 1.25rem;
}
</style>

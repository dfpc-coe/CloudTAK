<template>
    <ConfigPage
        v-model:edit='edit'
        :loading='loading'
        :err='err'
        @save='save'
        @cancel='fetch'
    >
        <ConfigGroup>
            <ConfigField
                v-model='config["coturn::url"]'
                :edit='edit'
                :icon='IconLink'
                title='Server URL'
                description='Address of the CoTURN server used for calls.'
                mono
            />
            <ConfigField
                v-model='config["coturn::secret"]'
                :edit='edit'
                :icon='IconKey'
                title='Shared Secret'
                description='Secret shared between CloudTAK and the CoTURN server.'
                secret
            />
        </ConfigGroup>
    </ConfigPage>
</template>

<script setup lang="ts">
import { ref, onMounted } from 'vue';
import { server } from '../../../std.ts';
import {
    IconLink,
    IconKey,
} from '@tabler/icons-vue';
import ConfigPage from './util/ConfigPage.vue';
import ConfigGroup from './util/ConfigGroup.vue';
import ConfigField from './util/ConfigField.vue';

interface CoturnConfig {
    'coturn::url': string;
    'coturn::secret': string;
}

const loading = ref<boolean>(false);
const edit = ref<boolean>(false);
const err = ref<Error | null>(null);

const config = ref<CoturnConfig>({
    'coturn::url': '',
    'coturn::secret': '',
});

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
            'coturn::url': data['coturn::url'] ?? '',
            'coturn::secret': data['coturn::secret'] ?? '',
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
        console.error('Failed to save CoTURN config:', error);
    }
    loading.value = false;
}
</script>

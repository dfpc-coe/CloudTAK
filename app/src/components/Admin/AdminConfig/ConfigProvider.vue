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
                v-model='config["provider::url"]'
                :edit='edit'
                :icon='IconLink'
                title='Provider URL'
                description='Base URL of the OAuth provider.'
                mono
            />
            <ConfigField
                v-model='config["provider::client"]'
                :edit='edit'
                :icon='IconId'
                title='Client'
                description='Client identifier registered with the provider.'
                mono
            />
            <ConfigField
                v-model='config["provider::secret"]'
                :edit='edit'
                :icon='IconKey'
                title='Secret'
                description='Client secret issued by the provider.'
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
    IconId,
    IconKey,
} from '@tabler/icons-vue';
import ConfigPage from './util/ConfigPage.vue';
import ConfigGroup from './util/ConfigGroup.vue';
import ConfigField from './util/ConfigField.vue';

interface ProviderConfig {
    'provider::url': string;
    'provider::secret': string;
    'provider::client': string;
}

const loading = ref<boolean>(false);
const edit = ref<boolean>(false);
const err = ref<Error | null>(null);

const config = ref<ProviderConfig>({
    'provider::url': '',
    'provider::secret': '',
    'provider::client': '',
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
            'provider::url': data['provider::url'] ?? '',
            'provider::secret': data['provider::secret'] ?? '',
            'provider::client': data['provider::client'] ?? '',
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
        console.error('Failed to save Provider config:', error);
    }
    loading.value = false;
}
</script>

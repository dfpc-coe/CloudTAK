<template>
    <ConfigPage
        v-model:edit='edit'
        :loading='loading'
        :err='err'
        @save='save'
        @cancel='fetch'
    >
        <ConfigGroup>
            <ConfigRow
                :icon='IconUserCog'
                title='SCIM 2.0 Provisioning'
                :description='config["scim::enabled"]
                    ? "An Identity Provider (Okta, Entra ID, etc.) can create, update and deactivate CloudTAK users."
                    : "Incoming SCIM requests are rejected. Users are not provisioned by an Identity Provider."'
            >
                <TablerToggle
                    v-model='config["scim::enabled"]'
                    :disabled='!edit'
                />
            </ConfigRow>
        </ConfigGroup>

        <ConfigGroup
            label='Identity Provider Settings'
            description='Configure the Identity Provider with the base URL and bearer token below.'
            :dimmed='!config["scim::enabled"]'
        >
            <ConfigRow
                :icon='IconLink'
                title='SCIM Base URL'
            >
                <template #below>
                    <CopyField :model-value='scimUrl' />
                </template>
            </ConfigRow>
            <ConfigField
                v-model='config["scim::token"]'
                :edit='edit'
                :icon='IconKey'
                title='Bearer Token'
                description='Sent by the Identity Provider with every request. Required while SCIM is enabled.'
                secret
            >
                <template #actions>
                    <TablerIconButton
                        title='Generate Token'
                        class='scim-generate'
                        @click.stop='generate'
                    >
                        <IconRefresh
                            :size='20'
                            stroke='1'
                        />
                    </TablerIconButton>
                </template>
            </ConfigField>
        </ConfigGroup>

        <ConfigGroup
            label='Agency Provisioning'
            :dimmed='!config["scim::enabled"]'
        >
            <ConfigRow
                :icon='IconBuilding'
                title='Enable Agency Provisioning via SCIM Groups'
                description='A SCIM Group named with the prefix followed by an Agency ID makes its members Agency Admins of that Agency. Groups that do not match are accepted but not stored.'
            >
                <TablerToggle
                    v-model='config["scim::agency::enabled"]'
                    :disabled='!edit'
                />
            </ConfigRow>
            <ConfigField
                v-if='config["scim::agency::enabled"]'
                v-model='config["scim::agency::prefix"]'
                :edit='edit'
                :icon='IconTag'
                title='Agency Group Prefix'
                :description='`Example Group name: ${exampleGroup}`'
                mono
            />
        </ConfigGroup>
    </ConfigPage>
</template>

<script setup lang="ts">
import CopyField from '../../CloudTAK/util/CopyField.vue';
import { ref, computed, onMounted } from 'vue';
import { server, stdurl } from '../../../std.ts';
import {
    TablerToggle,
    TablerIconButton,
} from '@tak-ps/vue-tabler';
import {
    IconUserCog,
    IconLink,
    IconKey,
    IconRefresh,
    IconBuilding,
    IconTag,
} from '@tabler/icons-vue';
import ConfigPage from './util/ConfigPage.vue';
import ConfigGroup from './util/ConfigGroup.vue';
import ConfigRow from './util/ConfigRow.vue';
import ConfigField from './util/ConfigField.vue';

interface ScimConfig {
    'scim::enabled': boolean;
    'scim::token': string;
    'scim::agency::enabled': boolean;
    'scim::agency::prefix': string;
}

const loading = ref<boolean>(false);
const edit = ref<boolean>(false);
const err = ref<Error | null>(null);

const config = ref<ScimConfig>({
    'scim::enabled': false,
    'scim::token': '',
    'scim::agency::enabled': false,
    'scim::agency::prefix': '',
});

const scimUrl = computed(() => String(stdurl('/api/scim/v2')));
const exampleGroup = computed(() => `${config.value['scim::agency::prefix']}12`);

onMounted(() => {
    void fetch();
});

function generate(): void {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    config.value['scim::token'] = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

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
            'scim::enabled': data['scim::enabled'] ?? false,
            'scim::token': data['scim::token'] ?? '',
            'scim::agency::enabled': data['scim::agency::enabled'] ?? false,
            'scim::agency::prefix': data['scim::agency::prefix'] ?? '',
        };
    } catch (error) {
        err.value = error instanceof Error ? error : new Error(String(error));
    }
    loading.value = false;
}

async function save(): Promise<void> {
    if (config.value['scim::enabled'] && !config.value['scim::token']) {
        err.value = new Error('A SCIM Bearer Token is required when SCIM is enabled');
        return;
    }

    if (config.value['scim::enabled'] && config.value['scim::agency::enabled'] && !config.value['scim::agency::prefix']) {
        err.value = new Error('An Agency Group Prefix is required when Agency provisioning is enabled');
        return;
    }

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
        console.error('Failed to save SCIM config:', error);
    }
    loading.value = false;
}
</script>

<style scoped>
.scim-generate {
    height: 2.25rem;
}
</style>

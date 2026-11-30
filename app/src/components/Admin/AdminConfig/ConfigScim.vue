<template>
    <div>
        <Teleport
            defer
            to='#admin-config-actions'
        >
            <TablerIconButton
                v-if='!edit'
                title='Edit'
                @click.stop='edit = true'
            >
                <IconPencil
                    :size='32'
                    stroke='1'
                />
            </TablerIconButton>
            <div
                v-else
                class='d-flex gap-1'
            >
                <TablerIconButton
                    color='rgba(var(--tblr-primary-rgb), 0.14)'
                    title='Save'
                    @click.stop='save'
                >
                    <IconDeviceFloppy
                        :size='32'
                        color='rgb(var(--tblr-primary-rgb))'
                        stroke='1'
                    />
                </TablerIconButton>
                <TablerIconButton
                    title='Cancel'
                    @click.stop='edit = false; fetch()'
                >
                    <IconX
                        :size='32'
                        stroke='1'
                    />
                </TablerIconButton>
            </div>
        </Teleport>
        <div class='col-lg-12 py-2 px-2'>
            <TablerLoading v-if='loading' />
            <template v-else>
                <TablerAlert
                    v-if='err'
                    :err='err'
                />
                <div class='row'>
                    <div class='col-lg-12'>
                        <TablerToggle
                            v-model='config["scim::enabled"]'
                            :disabled='!edit'
                            label='Enable Incoming SCIM 2.0 Provisioning'
                        />
                    </div>

                    <template v-if='config["scim::enabled"]'>
                        <div class='col-lg-12'>
                            <p class='text-secondary mt-2 mb-2'>
                                Allow an Identity Provider (Okta, Entra ID, etc.) to create, update and deactivate CloudTAK users. Configure the Identity Provider with the SCIM Base URL and the Bearer Token below.
                            </p>
                        </div>
                        <div class='col-lg-12 mb-2'>
                            <CopyField
                                label='SCIM Base URL'
                                :model-value='scimUrl'
                            />
                        </div>
                        <div class='col-lg-12'>
                            <div class='d-flex align-items-end gap-1'>
                                <div class='flex-grow-1'>
                                    <TablerInput
                                        v-model='config["scim::token"]'
                                        type='password'
                                        autocomplete='new-password'
                                        :disabled='!edit'
                                        label='SCIM Bearer Token'
                                    />
                                </div>
                                <TablerIconButton
                                    v-if='edit'
                                    class='mb-1'
                                    title='Generate Token'
                                    @click.stop='generate'
                                >
                                    <IconRefresh stroke='1' />
                                </TablerIconButton>
                            </div>
                        </div>
                        <div class='col-lg-12 mt-3'>
                            <TablerToggle
                                v-model='config["scim::agency::enabled"]'
                                :disabled='!edit'
                                label='Enable Agency Provisioning via SCIM Groups'
                            />
                        </div>
                        <template v-if='config["scim::agency::enabled"]'>
                            <div class='col-lg-12'>
                                <p class='text-secondary mt-2 mb-2'>
                                    A SCIM Group named with the prefix followed by an Agency ID (for example <code v-text='exampleGroup' />) makes its members Agency Admins of that Agency. Groups that do not match are accepted but not stored.
                                </p>
                            </div>
                            <div class='col-lg-12'>
                                <TablerInput
                                    v-model='config["scim::agency::prefix"]'
                                    :disabled='!edit'
                                    label='Agency Group Prefix'
                                />
                            </div>
                        </template>
                    </template>
                </div>
            </template>
        </div>
    </div>
</template>

<script setup lang="ts">
import CopyField from '../../CloudTAK/util/CopyField.vue';
import { ref, computed, onMounted } from 'vue';
import { server, stdurl } from '../../../std.ts';
import {
    TablerLoading,
    TablerInput,
    TablerToggle,
    TablerIconButton,
    TablerAlert
} from '@tak-ps/vue-tabler';
import {
    IconPencil,
    IconDeviceFloppy,
    IconRefresh,
    IconX,
} from '@tabler/icons-vue';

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

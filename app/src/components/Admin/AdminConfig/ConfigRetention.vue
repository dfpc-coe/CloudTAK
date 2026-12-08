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
                            v-model='config["retention::enabled"]'
                            :disabled='!edit'
                            label='Enable Retention Service'
                        />
                    </div>

                    <div
                        v-if='config["retention::enabled"]'
                        class='col-lg-12'
                    >
                        <TablerToggle
                            v-model='config["retention::connection-feature::enabled"]'
                            :disabled='!edit'
                            label='Enable Connection Feature Retention'
                        />
                    </div>

                    <div
                        v-if='config["retention::enabled"]'
                        class='col-lg-12'
                    >
                        <TablerToggle
                            v-model='config["retention::chat::enabled"]'
                            :disabled='!edit'
                            label='Enable Chat Retention'
                        />
                    </div>

                    <div
                        v-if='config["retention::enabled"] && config["retention::chat::enabled"]'
                        class='col-lg-12'
                    >
                        <TablerInput
                            v-model='config["retention::chat::days"]'
                            :disabled='!edit'
                            type='number'
                            label='Chat Retention (Days)'
                            :min='1'
                        />
                    </div>

                    <div
                        v-if='config["retention::enabled"]'
                        class='col-lg-12'
                    >
                        <TablerToggle
                            v-model='config["retention::import::enabled"]'
                            :disabled='!edit'
                            label='Enable Import Retention'
                        />
                    </div>

                    <div
                        v-if='config["retention::enabled"] && config["retention::import::enabled"]'
                        class='col-lg-12'
                    >
                        <TablerInput
                            v-model='config["retention::import::days"]'
                            :disabled='!edit'
                            type='number'
                            label='Import Retention (Days)'
                            :min='1'
                        />
                    </div>

                    <div
                        v-if='config["retention::enabled"]'
                        class='col-lg-12'
                    >
                        <TablerToggle
                            v-model='config["retention::feature::enabled"]'
                            :disabled='!edit'
                            label='Enable Recently Deleted Feature Retention'
                        />
                    </div>

                    <div
                        v-if='config["retention::enabled"] && config["retention::feature::enabled"]'
                        class='col-lg-12'
                    >
                        <TablerInput
                            v-model='config["retention::feature::days"]'
                            :disabled='!edit'
                            type='number'
                            label='Recently Deleted Feature Retention (Days)'
                            :min='1'
                        />
                    </div>

                    <div
                        v-if='config["retention::enabled"]'
                        class='col-lg-12'
                    >
                        <TablerToggle
                            v-model='config["retention::event::enabled"]'
                            :disabled='!edit'
                            label='Enable Closed Event Retention'
                        />
                    </div>

                    <div
                        v-if='config["retention::enabled"] && config["retention::event::enabled"]'
                        class='col-lg-12'
                    >
                        <TablerInput
                            v-model='config["retention::event::days"]'
                            :disabled='!edit'
                            type='number'
                            label='Closed Event Retention (Days After Close)'
                            :min='1'
                        />
                    </div>
                </div>
            </template>
        </div>
    </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { server } from '../../../std.ts';
import {
    TablerLoading,
    TablerToggle,
    TablerInput,
    TablerIconButton,
    TablerAlert,
} from '@tak-ps/vue-tabler';
import {
    IconPencil,
    IconDeviceFloppy,
    IconX,
} from '@tabler/icons-vue';

interface RetentionConfig {
    'retention::enabled': boolean;
    'retention::connection-feature::enabled': boolean;
    'retention::chat::enabled': boolean;
    'retention::chat::days': number;
    'retention::import::enabled': boolean;
    'retention::import::days': number;
    'retention::feature::enabled': boolean;
    'retention::feature::days': number;
    'retention::event::enabled': boolean;
    'retention::event::days': number;
}

const loading = ref<boolean>(false);
const edit = ref<boolean>(false);
const err = ref<Error | null>(null);

const config = ref<RetentionConfig>({
    'retention::enabled': true,
    'retention::connection-feature::enabled': true,
    'retention::chat::enabled': false,
    'retention::chat::days': 30,
    'retention::import::enabled': false,
    'retention::import::days': 30,
    'retention::feature::enabled': false,
    'retention::feature::days': 30,
    'retention::event::enabled': false,
    'retention::event::days': 30,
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
            'retention::enabled': data['retention::enabled'] ?? true,
            'retention::connection-feature::enabled': data['retention::connection-feature::enabled'] ?? true,
            'retention::chat::enabled': data['retention::chat::enabled'] ?? false,
            'retention::chat::days': data['retention::chat::days'] ?? 30,
            'retention::import::enabled': data['retention::import::enabled'] ?? false,
            'retention::import::days': data['retention::import::days'] ?? 30,
            'retention::feature::enabled': data['retention::feature::enabled'] ?? false,
            'retention::feature::days': data['retention::feature::days'] ?? 30,
            'retention::event::enabled': data['retention::event::enabled'] ?? false,
            'retention::event::days': data['retention::event::days'] ?? 30,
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
            body: config.value,
        });
        if (error) throw new Error(error.message);

        edit.value = false;
    } catch (error) {
        err.value = error instanceof Error ? error : new Error(String(error));
        console.error('Failed to save Retention config:', error);
    }

    loading.value = false;
}
</script>
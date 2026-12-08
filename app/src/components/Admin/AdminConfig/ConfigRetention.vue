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
        <div class='py-2 px-2'>
            <TablerLoading v-if='loading' />
            <template v-else>
                <TablerAlert
                    v-if='err'
                    :err='err'
                />

                <div class='d-flex align-items-center gap-3 px-3 py-3 rounded border'>
                    <IconClockPlay
                        :size='32'
                        stroke='1'
                        class='flex-shrink-0'
                    />
                    <div class='flex-grow-1 user-select-none'>
                        <div class='fw-bold'>
                            Retention Service
                        </div>
                        <div class='text-secondary small'>
                            {{ config['retention::enabled']
                                ? 'Scheduled cleanup is running. Each policy below is applied on every run.'
                                : 'Scheduled cleanup is off. Nothing is deleted, regardless of the policies below.' }}
                        </div>
                    </div>
                    <TablerToggle
                        v-model='config["retention::enabled"]'
                        :disabled='!edit'
                    />
                </div>

                <label class='subheader user-select-none mt-3 mb-2 px-1'>Policies</label>

                <div
                    class='rounded border'
                    :class='{ "opacity-50": !config["retention::enabled"] }'
                >
                    <div
                        v-for='(policy, index) in policies'
                        :key='policy.id'
                        class='d-flex align-items-start gap-3 px-3 py-3'
                        :class='{ "border-top": index > 0 }'
                    >
                        <component
                            :is='policy.icon'
                            :size='32'
                            stroke='1'
                            class='flex-shrink-0'
                        />
                        <div class='flex-grow-1'>
                            <div class='fw-bold user-select-none'>
                                {{ policy.name }}
                            </div>
                            <div class='text-secondary small user-select-none'>
                                {{ policy.description }}
                            </div>

                            <div
                                v-if='!config[policy.enabled]'
                                class='mt-2 small user-select-none'
                            >
                                Kept indefinitely
                            </div>
                            <div
                                v-else-if='!policy.days'
                                class='mt-2 small user-select-none'
                            >
                                Deleted {{ policy.after }}
                            </div>
                            <div
                                v-else-if='!edit'
                                class='mt-2 small user-select-none'
                            >
                                Deleted <span class='fw-bold'>{{ config[policy.days] }} {{ config[policy.days] === 1 ? 'day' : 'days' }}</span> {{ policy.after }}
                            </div>
                            <div
                                v-else
                                class='mt-2 d-flex align-items-start gap-2 small'
                            >
                                <span class='retention-inline-label user-select-none'>Delete</span>
                                <div class='retention-days'>
                                    <TablerInput
                                        v-model='config[policy.days]'
                                        type='integer'
                                        :error='daysError(policy.days)'
                                        @submit='save'
                                    />
                                </div>
                                <span class='retention-inline-label user-select-none'>days {{ policy.after }}</span>
                            </div>
                        </div>
                        <TablerToggle
                            v-model='config[policy.enabled]'
                            :disabled='!edit || !config["retention::enabled"]'
                        />
                    </div>
                </div>
            </template>
        </div>
    </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import type { Component } from 'vue';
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
    IconClockPlay,
    IconPlugConnected,
    IconMessage,
    IconFileImport,
    IconTrash,
    IconCalendarCheck,
} from '@tabler/icons-vue';

type TimedPolicy = 'chat' | 'import' | 'feature' | 'event';
type EnabledKey = `retention::${TimedPolicy | 'connection-feature'}::enabled`;
type DaysKey = `retention::${TimedPolicy}::days`;

type RetentionConfig = { 'retention::enabled': boolean }
    & Record<EnabledKey, boolean>
    & Record<DaysKey, number | undefined>;

interface RetentionPolicy {
    id: string;
    name: string;
    description: string;
    after: string;
    icon: Component;
    enabled: EnabledKey;
    days?: DaysKey;
}

const policies: RetentionPolicy[] = [{
    id: 'connection-feature',
    name: 'Stale Connection Features',
    description: 'Features submitted by Connections and their Layers.',
    after: 'once their stale time has passed',
    icon: IconPlugConnected,
    enabled: 'retention::connection-feature::enabled',
}, {
    id: 'chat',
    name: 'Chat Messages',
    description: 'Chat messages, along with direct chats left without any messages.',
    after: 'after being sent',
    icon: IconMessage,
    enabled: 'retention::chat::enabled',
    days: 'retention::chat::days',
}, {
    id: 'import',
    name: 'Imports',
    description: 'Import records and the files that were uploaded with them.',
    after: 'after being uploaded',
    icon: IconFileImport,
    enabled: 'retention::import::enabled',
    days: 'retention::import::days',
}, {
    id: 'feature',
    name: 'Recently Deleted Features',
    description: 'User features in Recently Deleted, after which they can no longer be restored.',
    after: 'after being deleted',
    icon: IconTrash,
    enabled: 'retention::feature::enabled',
    days: 'retention::feature::days',
}, {
    id: 'event',
    name: 'Closed Events',
    description: 'Events that have been closed. Open Events are never removed.',
    after: 'after being closed',
    icon: IconCalendarCheck,
    enabled: 'retention::event::enabled',
    days: 'retention::event::days',
}];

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

function daysError(key: DaysKey): string {
    const days = config.value[key];
    if (days === undefined || !Number.isInteger(days) || days < 1) return 'Minimum 1';
    return '';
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
    const body = { ...config.value };

    for (const policy of policies) {
        if (!policy.days) continue;

        if (!daysError(policy.days)) continue;

        if (body[policy.enabled]) {
            err.value = new Error(`${policy.name}: retention must be a whole number of days, 1 or greater`);
            return;
        }

        delete body[policy.days];
    }

    loading.value = true;
    err.value = null;

    try {
        const { error } = await server.PUT('/api/config', { body });
        if (error) throw new Error(error.message);

        edit.value = false;
        await fetch();
    } catch (error) {
        err.value = error instanceof Error ? error : new Error(String(error));
        console.error('Failed to save Retention config:', error);
    }

    loading.value = false;
}
</script>

<style scoped>
.retention-days {
    width: 6rem;
}

.retention-inline-label {
    line-height: 2.25rem;
}
</style>

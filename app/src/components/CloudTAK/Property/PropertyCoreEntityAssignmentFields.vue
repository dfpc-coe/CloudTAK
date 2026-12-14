<template>
    <div
        v-if='memberChannels.length'
        class='pb-2 assignment-user-select'
    >
        <label class='form-label'>User</label>

        <TablerDropdown
            :width='menuWidth'
            position='bottom-start'
            class='w-100'
        >
            <template #default>
                <div
                    ref='trigger'
                    class='form-select d-flex align-items-center gap-2 w-100 cursor-pointer assignment-user-trigger'
                    role='button'
                    tabindex='0'
                    aria-label='Select a User'
                >
                    <IconUser
                        :size='18'
                        stroke='1.5'
                        class='flex-shrink-0 text-secondary'
                    />
                    <span
                        class='flex-grow-1 text-truncate user-select-none'
                        :class='{ "text-secondary": !model.uid }'
                        style='min-width: 0;'
                        v-text='model.uid || "Select a User"'
                    />
                    <TablerIconButton
                        v-if='model.uid'
                        title='Unlink User'
                        @click.stop='model.uid = ""'
                    >
                        <IconX
                            :size='16'
                            stroke='1'
                        />
                    </TablerIconButton>
                </div>
            </template>

            <template #dropdown>
                <div :style='{ width: `${menuWidth}px` }'>
                    <div class='px-3 py-2'>
                        <TablerInput
                            v-model='search'
                            placeholder='Search...'
                            icon='search'
                            :autofocus='true'
                            class='mb-0'
                            @click.stop
                        />
                    </div>

                    <div class='px-2 pb-2 overflow-auto assignment-user-list'>
                        <TablerLoading
                            v-if='loading'
                            :compact='true'
                            desc='Loading Users'
                        />
                        <TablerAlert
                            v-else-if='error'
                            :err='error'
                        />
                        <template v-else>
                            <div
                                v-for='contact of available'
                                :key='contact.username'
                                class='col-12 py-1 px-2 cloudtak-hover cursor-pointer user-select-none d-flex align-items-center gap-2'
                                @click='selectContact(contact)'
                            >
                                <IconUser
                                    :size='20'
                                    stroke='1.5'
                                    class='flex-shrink-0'
                                />
                                <div style='min-width: 0;'>
                                    <div
                                        class='text-truncate'
                                        v-text='contact.name'
                                    />
                                    <div
                                        class='small text-secondary text-truncate'
                                        v-text='contact.tak_callsign ? `${contact.tak_callsign} · ${contact.username}` : contact.username'
                                    />
                                </div>
                            </div>
                            <TablerNone
                                v-if='!available.length'
                                :compact='true'
                                :create='false'
                                label='No Matching Users'
                            />
                        </template>
                    </div>
                </div>
            </template>
        </TablerDropdown>
    </div>

    <TablerInput
        v-model='model.name'
        label='Name'
        placeholder='Jane Doe'
        class='pb-2'
    />

    <TablerInput
        v-model='model.role'
        label='Role'
        placeholder='IC'
        class='pb-2'
    />

    <div
        v-if='props.parents && props.parents.length'
        class='pb-2'
    >
        <label class='form-label'>Reports To</label>
        <select
            v-model='model.parent'
            class='form-select'
        >
            <option value=''>
                Nobody
            </option>
            <option
                v-for='parent of props.parents'
                :key='parent.id'
                :value='parent.id'
                v-text='parent.role ? `${parent.name} - ${parent.role}` : parent.name'
            />
        </select>
    </div>

    <TablerInput
        v-model='model.remarks'
        label='Remarks'
        placeholder='Optional'
    />
</template>

<script setup lang='ts'>
/**
 * Selecting a User links their Profile and fills the Name - the Name
 * stays a plain text field for people without an account
 */

import { ref, computed, watch, onBeforeUnmount } from 'vue';
import { server } from '../../../std.ts';
import GroupManager from '../../../base/group.ts';
import { useTriggerWidth } from '../../../utils/trigger-width.ts';
import type { ChannelContact, CoreEntityAssignmentInput } from '../../../types.ts';
import {
    TablerNone,
    TablerAlert,
    TablerInput,
    TablerLoading,
    TablerDropdown,
    TablerIconButton,
} from '@tak-ps/vue-tabler';
import {
    IconX,
    IconUser,
} from '@tabler/icons-vue';

const props = defineProps<{
    /** Channel bitpositions of the Event - their members are the selectable Users */
    channels?: Array<number>;
    /** Usernames holding another Assignment of the Event - they cannot be selected again */
    assigned?: Array<string>;
    /** Assignments the person can report to */
    parents?: Array<{ id: string; name: string; role: string }>;
}>();

const model = defineModel<CoreEntityAssignmentInput>({ required: true });

const search = ref('');
const loading = ref(false);
const error = ref<Error | undefined>();
const contacts = ref<Array<ChannelContact>>([]);
const memberChannels = ref<Array<number>>([]);

const available = computed(() => {
    const assigned = new Set(props.assigned || []);
    return contacts.value.filter((contact) => !assigned.has(contact.username));
});

const trigger = ref<HTMLElement | undefined>();
const { width: menuWidth } = useTriggerWidth(trigger);

let request = 0;
let debounce: ReturnType<typeof setTimeout> | undefined;

watch(() => (props.channels || []).join(','), async () => {
    const requested = props.channels || [];

    try {
        const mine = new Set((await GroupManager.list()).map((channel) => channel.bitpos));
        memberChannels.value = requested.filter((channel) => mine.has(channel));
    } catch {
        memberChannels.value = [];
    }

    await listContacts();
}, { immediate: true });

watch(search, () => {
    clearTimeout(debounce);
    debounce = setTimeout(listContacts, 300);
});

onBeforeUnmount(() => {
    clearTimeout(debounce);
});

async function listContacts(): Promise<void> {
    const current = ++request;

    if (!memberChannels.value.length) {
        contacts.value = [];
        return;
    }

    loading.value = true;
    error.value = undefined;

    try {
        const res = await server.GET('/api/contact', {
            params: {
                query: {
                    limit: 25,
                    page: 0,
                    order: 'asc',
                    sort: 'name',
                    filter: search.value.trim(),
                    channel: memberChannels.value,
                    direction: 'any',
                }
            }
        });

        if (res.error) throw new Error(res.error.message);
        if (current !== request) return;

        contacts.value = res.data.items;
    } catch (err) {
        if (current !== request) return;

        contacts.value = [];
        error.value = err instanceof Error ? err : new Error(String(err));
    }

    loading.value = false;
}

function selectContact(contact: ChannelContact): void {
    model.value.uid = contact.username;
    model.value.name = contact.name;
}
</script>

<style>
.assignment-user-select .assignment-user-trigger {
    min-width: 0;
}

.assignment-user-select .tabler-dropdown > div:first-child {
    flex: 1 1 auto;
    min-width: 0;
}

.assignment-user-select .assignment-user-list {
    max-height: 300px;
}
</style>

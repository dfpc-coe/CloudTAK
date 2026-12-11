<template>
    <MenuTemplate name='Chats'>
        <template #buttons>
            <TablerIconButton
                title='Select Chats'
                @click='multiselect = !multiselect'
            >
                <IconListCheck
                    :size='32'
                    stroke='1'
                />
            </TablerIconButton>
            <TablerIconButton
                title='New Chat'
                @click='router.push("/menu/contacts")'
            >
                <IconPlus
                    :size='32'
                    stroke='1'
                />
            </TablerIconButton>
            <TablerIconButton
                title='New Group'
                @click='newGroup = true'
            >
                <IconUsersPlus
                    :size='32'
                    stroke='1'
                />
            </TablerIconButton>
            <TablerRefreshButton
                :loading='loading'
                @click='fetchList'
            />
        </template>
        <template #default>
            <div class='my-2'>
                <SearchSortFilter
                    v-model='paging.filter'
                    v-model:sort='sort'
                    :sort-options='sortOptions'
                    placeholder='Filter'
                >
                    <template #sort-icon>
                        <template v-if='sort'>
                            <component
                                :is='sortTypeIcon'
                                :size='20'
                                stroke='1'
                            />
                            <component
                                :is='sortDirectionIcon'
                                :size='20'
                                stroke='1'
                            />
                        </template>
                        <IconArrowsSort
                            v-else
                            :size='20'
                            stroke='1'
                        />
                    </template>
                </SearchSortFilter>
            </div>

            <TablerAlert
                v-if='error'
                :err='error'
            />
            <TablerLoading v-if='!chats || (loading && !error)' />
            <TablerNone
                v-else-if='!chats.length && !error'
                :create='false'
            />
            <template v-else-if='!chats.length' />
            <template v-else>
                <GenericSelect
                    ref='select'
                    role='menu'
                    :disabled='!multiselect'
                    :hover='false'
                    :items='sortedChats'
                >
                    <template #buttons='{disabled}'>
                        <TablerDelete
                            :disabled='disabled'
                            displaytype='icon'
                            @delete='deleteChats'
                        />
                    </template>
                    <template #item='{item}'>
                        <StandardItem
                            class='d-flex align-items-center gap-3 p-2 w-100'
                            @click='multiselect ? undefined : router.push({ name: "home-menu-chat", params: { chatroom: item.id } })'
                        >
                            <div
                                class='d-flex align-items-center justify-content-center rounded-circle bg-black bg-opacity-25'
                                style='width: 3rem; height: 3rem; min-width: 3rem;'
                            >
                                <IconUsers
                                    v-if='item.type === "group"'
                                    :size='24'
                                    stroke='1'
                                />
                                <IconBroadcast
                                    v-else-if='item.type === "broadcast"'
                                    :size='24'
                                    stroke='1'
                                />
                                <IconUser
                                    v-else
                                    :size='24'
                                    stroke='1'
                                />
                            </div>

                            <div
                                class='d-flex flex-column flex-grow-1'
                                style='min-width: 0'
                            >
                                <div class='d-flex justify-content-between align-items-center w-100'>
                                    <div class='d-flex flex-column text-truncate'>
                                        <span class='fw-bold text-truncate'>
                                            {{ item.name }}
                                            <IconBellOff
                                                v-if='item.muted'
                                                :size='14'
                                                stroke='1'
                                            />
                                        </span>
                                        <span
                                            class='text-muted text-nowrap'
                                            style='font-size: 0.75rem;'
                                        >
                                            {{ timeDiff(item.updated) }}
                                        </span>
                                    </div>
                                    <div
                                        v-if='item.unread'
                                        class='me-3 flex-shrink-0 d-flex align-items-center justify-content-center rounded-pill border border-danger bg-danger bg-opacity-50 text-white px-2 small'
                                    >
                                        {{ item.unread }}
                                    </div>
                                </div>
                            </div>
                        </StandardItem>
                    </template>
                </GenericSelect>
            </template>
        </template>
    </MenuTemplate>

    <MenuChatGroup
        v-if='newGroup'
        :my-u-i-d='myUID'
        @close='newGroup = false'
        @saved='openGroup'
    />
</template>

<script setup lang='ts'>
import { ref, computed, onMounted, useTemplateRef, watch, onUnmounted } from 'vue'
import type { ComponentExposed } from 'vue-component-type-helpers'
import Chatroom from '../../base/chatroom.ts';
import type { DBChatroom } from '../../database.ts';
import GenericSelect from '../../components/CloudTAK/util/GenericSelect.vue';
import StandardItem from '../../components/CloudTAK/util/StandardItem.vue';
import {
    TablerNone,
    TablerAlert,
    TablerDelete,
    TablerLoading,
    TablerIconButton,
    TablerRefreshButton
} from '@tak-ps/vue-tabler';
import MenuTemplate from '../../components/CloudTAK/util/MenuTemplate.vue';
import MenuChatGroup from './MenuChatGroup.vue';
import ProfileConfig from '../../base/profile.ts';
import SearchSortFilter from '../../components/CloudTAK/util/SearchSortFilter.vue';
import {
    IconListCheck,
    IconUser,
    IconUsers,
    IconUsersPlus,
    IconBroadcast,
    IconBellOff,
    IconPlus,
    IconLetterCase,
    IconClock,
    IconArrowUp,
    IconArrowDown,
    IconArrowsSort,
} from '@tabler/icons-vue';
import { useRouter } from 'vue-router';
import { liveQuery } from '../../database.ts';
import timeDiff from '../../timediff.ts';

const select = useTemplateRef<ComponentExposed<typeof GenericSelect>>('select');
const router = useRouter();
const error = ref<Error | undefined>(undefined);
const loading = ref(true);
const multiselect = ref(false)
const newGroup = ref(false);
const myUID = ref('');

const paging = ref({
    filter: ''
});

const sort = ref('');
const sortOptions = ['Newest → Oldest', 'Oldest → Newest', 'A → Z', 'Z → A'];
const sortTypeIcon = computed(() => (sort.value === 'A → Z' || sort.value === 'Z → A') ? IconLetterCase : IconClock);
const sortDirectionIcon = computed(() => (sort.value === 'Oldest → Newest' || sort.value === 'A → Z') ? IconArrowUp : IconArrowDown);

const sortedChats = computed(() => {
    const data = chats.value ? [...chats.value] : [];
    return data.sort((a, b) => {
        if (sort.value === 'Newest → Oldest') return new Date(b.updated).getTime() - new Date(a.updated).getTime();
        if (sort.value === 'Oldest → Newest') return new Date(a.updated).getTime() - new Date(b.updated).getTime();
        if (sort.value === 'A → Z') return a.name.localeCompare(b.name);
        if (sort.value === 'Z → A') return b.name.localeCompare(a.name);
        return 0;
    });
});

const chats = ref<Array<DBChatroom> | undefined>(undefined);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let subscription: any;

watch(() => paging.value.filter, (filter) => {
    if (subscription) {
        subscription.unsubscribe();
        subscription = null;
    }

    const obs = liveQuery(async () => {
        return await Chatroom.list(filter);
    });
    
    subscription = obs.subscribe({
        next: (val: Array<DBChatroom>) => {
            chats.value = val;
        },
        error: (err: Error) => {
            console.error(err);
        }
    });
}, { immediate: true });

onUnmounted(() => {
    if (subscription) {
        subscription.unsubscribe();
    }
});

onMounted(async () => {
    const username = (await ProfileConfig.get('username'))?.value;
    myUID.value = `ANDROID-CloudTAK-${String(username ?? '')}`;

    await fetchList();
});

async function openGroup(id: string): Promise<void> {
    newGroup.value = false;
    await router.push({ name: 'home-menu-chat', params: { chatroom: id } });
}

async function deleteChats(): Promise<void> {
    if (!select.value) return;
    const selected = select.value.selected;

    loading.value = true;

    const chatroom: Array<string> = Array.from(selected.values()).map(id => String(id));

    try {
        await Chatroom.delete(chatroom);
    } catch (err) {
        loading.value = false;
        error.value = err as Error;
        return;
    }

    await fetchList();
}

async function fetchList(): Promise<void> {
    loading.value = true;
    multiselect.value = false;
    error.value = undefined;

    try {
        await Chatroom.sync();
    } catch (err) {
        error.value = err as Error;
    }
    loading.value = false;
}
</script>

<template>
    <TablerDropdown
        :width='280'
        position='bottom-end'
    >
        <template #default>
            <TablerIconButton title='Find Assignment'>
                <IconSearch
                    :size='20'
                    stroke='1'
                />
            </TablerIconButton>
        </template>

        <template #dropdown>
            <div style='width: 280px;'>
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

                <div class='px-2 pb-2 overflow-auto assignment-search-list'>
                    <div
                        v-for='assignment of matches'
                        :key='assignment.id'
                        class='col-12 py-1 px-2 cloudtak-hover cursor-pointer user-select-none d-flex align-items-center gap-2'
                        @click='emit("select", assignment.id)'
                    >
                        <IconUser
                            :size='20'
                            stroke='1.5'
                            class='flex-shrink-0'
                        />
                        <div style='min-width: 0;'>
                            <div
                                class='text-truncate'
                                v-text='assignment.name'
                            />
                            <div
                                v-if='assignment.role || assignment.uid'
                                class='small text-secondary text-truncate'
                                v-text='[assignment.role, assignment.uid].filter(Boolean).join(" · ")'
                            />
                        </div>
                    </div>
                    <TablerNone
                        v-if='!matches.length'
                        :compact='true'
                        :create='false'
                        label='No Matching Assignments'
                    />
                </div>
            </div>
        </template>
    </TablerDropdown>
</template>

<script setup lang='ts'>
import { ref, computed } from 'vue';
import type { CoreEntityAssignment } from '../../../types.ts';
import {
    TablerNone,
    TablerInput,
    TablerDropdown,
    TablerIconButton,
} from '@tak-ps/vue-tabler';
import {
    IconUser,
    IconSearch,
} from '@tabler/icons-vue';

const props = defineProps<{
    assignments: Array<CoreEntityAssignment>;
}>();

const emit = defineEmits<{
    (e: 'select', id: string): void;
}>();

const search = ref('');

const matches = computed(() => {
    const term = search.value.trim().toLowerCase();

    return props.assignments.filter((assignment) => {
        return [assignment.name, assignment.role, assignment.uid || '']
            .some((value) => value.toLowerCase().includes(term));
    });
});
</script>

<style>
.assignment-search-list {
    max-height: 300px;
}
</style>

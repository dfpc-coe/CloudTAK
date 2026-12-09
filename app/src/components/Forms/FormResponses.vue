<template>
    <div class='flex-grow-1 d-flex flex-column overflow-hidden form-responses'>
        <div class='flex-grow-1 overflow-auto'>
            <div
                v-if='loading'
                class='d-flex align-items-center justify-content-center h-100'
            >
                <TablerLoading desc='Loading Responses' />
            </div>
            <div
                v-else-if='error'
                class='d-flex align-items-center justify-content-center h-100'
            >
                <TablerAlert
                    title='Responses Error'
                    :err='error'
                />
            </div>
            <div
                v-else-if='!list.items.length'
                class='d-flex align-items-center justify-content-center h-100'
            >
                <TablerNone
                    label='No Responses'
                    create='Response'
                    @create='openCreate'
                />
            </div>
            <table
                v-else
                class='table table-hover table-vcenter form-responses-list'
            >
                <thead>
                    <tr>
                        <th>Submitted By</th>
                        <th class='d-none d-md-table-cell'>
                            Events
                        </th>
                        <th class='form-responses-date'>
                            Submitted
                        </th>
                        <th class='form-responses-actions' />
                    </tr>
                </thead>
                <tbody>
                    <template
                        v-for='item in list.items'
                        :key='item.id'
                    >
                        <tr
                            class='cursor-pointer'
                            @click='toggle(item.id)'
                        >
                            <td>
                                <div class='d-flex align-items-center gap-2'>
                                    <IconChevronUp
                                        v-if='opened.has(item.id)'
                                        :size='18'
                                        stroke='1'
                                        class='flex-shrink-0'
                                    />
                                    <IconChevronDown
                                        v-else
                                        :size='18'
                                        stroke='1'
                                        class='flex-shrink-0'
                                    />
                                    <span
                                        class='text-truncate'
                                        v-text='item.username || "Unknown User"'
                                    />
                                </div>
                            </td>
                            <td class='d-none d-md-table-cell'>
                                <span
                                    v-if='item.events.length'
                                    class='badge bg-blue-lt'
                                    v-text='`${item.events.length} Event${item.events.length > 1 ? "s" : ""}`'
                                />
                                <span
                                    v-else
                                    class='text-secondary'
                                >None</span>
                            </td>
                            <td>
                                <div v-text='timeDiff(item.created)' />
                                <div
                                    class='subheader'
                                    v-text='item.created'
                                />
                            </td>
                            <td>
                                <div
                                    v-if='canEdit(item)'
                                    class='btn-list flex-nowrap justify-content-end'
                                    @click.stop
                                >
                                    <TablerIconButton
                                        title='Edit Response'
                                        @click='openEdit(item)'
                                    >
                                        <IconPencil
                                            :size='18'
                                            stroke='1'
                                        />
                                    </TablerIconButton>
                                    <TablerDelete
                                        displaytype='icon'
                                        :size='18'
                                        label='Delete Response'
                                        title='Delete Response'
                                        @delete='deleteResponse(item)'
                                    />
                                </div>
                            </td>
                        </tr>
                        <tr v-if='opened.has(item.id)'>
                            <td colspan='4'>
                                <TablerSchema
                                    :schema='schema'
                                    :model-value='item.response'
                                    :disabled='true'
                                />
                            </td>
                        </tr>
                    </template>
                </tbody>
            </table>
        </div>

        <div
            v-if='!loading && !error && list.total > paging.limit'
            class='border-top'
        >
            <TablerTableFooter
                :limit='paging.limit'
                :total='list.total'
                :page='paging.page'
                @page='paging.page = $event'
            />
        </div>

        <FormWizard
            v-if='wizard'
            :forms='[props.form]'
            :response='wizard.response'
            :title='wizard.response ? "Edit Response" : "New Response"'
            @complete='completeWizard'
            @close='wizard = undefined'
        />
    </div>
</template>

<script setup lang='ts'>
/**
 * FormResponses - every Response submitted against a single Core Form,
 * expandable into a read-only render of the submitted values. New Responses
 * are submitted standalone, without a Core Event link. A Response's
 * submitter, the Form's author and System Admins can edit or delete it
 */

import { ref, computed, watch } from 'vue';
import { server } from '../../std.ts';
import timeDiff from '../../timediff.ts';
import type { CoreForm, CoreFormResponse, CoreFormResponseList } from '../../types.ts';
import FormWizard from '../CloudTAK/util/FormWizard.vue';
import {
    IconPencil,
    IconChevronUp,
    IconChevronDown,
} from '@tabler/icons-vue';
import {
    TablerNone,
    TablerAlert,
    TablerSchema,
    TablerDelete,
    TablerLoading,
    TablerIconButton,
    TablerTableFooter,
} from '@tak-ps/vue-tabler';

const props = defineProps<{
    form: CoreForm;
    profile: { username?: string; system_admin?: boolean };
}>();

const loading = ref(true);
const error = ref<Error | undefined>();
const list = ref<CoreFormResponseList>({ total: 0, items: [] });
const opened = ref<Set<string>>(new Set());
const wizard = ref<{ response?: CoreFormResponse } | undefined>();
const paging = ref({
    limit: 50,
    page: 0,
});

/** TablerSchema iterates `properties` - normalise so a bare schema can't crash it */
const schema = computed<Record<string, unknown>>(() => {
    return {
        type: 'object',
        properties: {},
        ...props.form.schema,
    };
});

watch(() => [props.form.id, paging.value.page], async () => {
    await refresh();
}, { immediate: true });

/** Mirrors the API rule - the submitter, the Form author, or a System Admin */
function canEdit(item: CoreFormResponse): boolean {
    if (props.profile.system_admin) return true;
    if (!props.profile.username) return false;

    return item.username === props.profile.username
        || props.form.username === props.profile.username;
}

async function refresh(): Promise<void> {
    loading.value = true;
    error.value = undefined;

    try {
        const res = await server.GET('/api/core/form/{:form}/response', {
            params: {
                path: { ':form': props.form.id },
                query: {
                    limit: paging.value.limit,
                    page: paging.value.page,
                    order: 'desc',
                    sort: 'created',
                }
            }
        });

        if (res.error) throw new Error(res.error.message);

        list.value = res.data;
    } catch (err) {
        list.value = { total: 0, items: [] };
        error.value = err instanceof Error ? err : new Error(String(err));
    }

    loading.value = false;
}

function toggle(id: string): void {
    if (opened.value.has(id)) {
        opened.value.delete(id);
    } else {
        opened.value.add(id);
    }
}

function openCreate(): void {
    wizard.value = {};
}

function openEdit(item: CoreFormResponse): void {
    wizard.value = { response: item };
}

async function completeWizard(): Promise<void> {
    wizard.value = undefined;
    await refresh();
}

async function deleteResponse(item: CoreFormResponse): Promise<void> {
    error.value = undefined;

    try {
        const res = await server.DELETE('/api/core/form/{:form}/response/{:response}', {
            params: {
                path: {
                    ':form': props.form.id,
                    ':response': item.id,
                }
            }
        });

        if (res.error) throw new Error(res.error.message);

        opened.value.delete(item.id);
        await refresh();
    } catch (err) {
        error.value = err instanceof Error ? err : new Error(String(err));
    }
}

defineExpose({ loading, refresh, openCreate });
</script>

<style>
.form-responses .form-responses-list thead th {
    position: sticky;
    top: 0;
    z-index: 1;
    background: var(--tblr-bg-surface);
}

.form-responses .form-responses-date {
    min-width: 170px;
}

.form-responses .form-responses-actions {
    width: 90px;
}
</style>

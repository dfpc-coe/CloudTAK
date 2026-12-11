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
                <TablerTableHeader
                    v-model:sort='paging.sort'
                    v-model:order='paging.order'
                    v-model:header='header'
                >
                    <th class='form-responses-actions' />
                </TablerTableHeader>
                <tbody>
                    <template
                        v-for='item in list.items'
                        :key='item.id'
                    >
                        <tr
                            class='cursor-pointer'
                            @click='toggle(item.id)'
                        >
                            <td v-if='display.username'>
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
                            <td v-if='display.events'>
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
                            <td v-if='display.created'>
                                <div v-text='timeDiff(item.created)' />
                                <div
                                    class='subheader'
                                    v-text='item.created'
                                />
                            </td>
                            <td v-if='display.updated'>
                                <div v-text='timeDiff(item.updated)' />
                                <div
                                    class='subheader'
                                    v-text='item.updated'
                                />
                            </td>
                            <td>
                                <div
                                    class='btn-list flex-nowrap justify-content-end'
                                    @click.stop
                                >
                                    <TablerIconButton
                                        title='Open Response'
                                        @click='openResponse(item)'
                                    >
                                        <IconExternalLink
                                            :size='18'
                                            stroke='1'
                                        />
                                    </TablerIconButton>
                                    <template v-if='canEdit(item)'>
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
                                    </template>
                                </div>
                            </td>
                        </tr>
                        <tr v-if='opened.has(item.id)'>
                            <td :colspan='header.filter((h) => h.display).length + 1'>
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
 * expandable into a read-only render of the submitted values and each
 * linking to its own page. New Responses
 * are submitted standalone, without a Core Event link. A Response's
 * submitter, the Form's author and System Admins can edit or delete it
 */

import { ref, computed, watch } from 'vue';
import { useRouter } from 'vue-router';
import { server } from '../../std.ts';
import timeDiff from '../../timediff.ts';
import type { CoreForm, CoreFormResponse, CoreFormResponseList } from '../../types.ts';
import FormWizard from '../CloudTAK/util/FormWizard.vue';
import {
    IconPencil,
    IconChevronUp,
    IconExternalLink,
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
    TablerTableHeader,
} from '@tak-ps/vue-tabler';

const props = defineProps<{
    form: CoreForm;
    profile: { username?: string; system_admin?: boolean };
}>();

const router = useRouter();

const loading = ref(true);
const error = ref<Error | undefined>();
const list = ref<CoreFormResponseList>({ total: 0, items: [] });
const opened = ref<Set<string>>(new Set());
const wizard = ref<{ response?: CoreFormResponse } | undefined>();
const paging = ref({
    sort: 'created',
    order: 'desc',
    limit: 50,
    page: 0,
});

type Header = { name: string; label: string; display: boolean; sortable?: boolean };

const header = ref<Array<Header>>([
    { name: 'username', label: 'Submitted By', display: true },
    { name: 'events', label: 'Events', display: true, sortable: false },
    { name: 'created', label: 'Submitted', display: true },
    { name: 'updated', label: 'Updated', display: false },
]);

const display = computed<Record<string, boolean>>(() => {
    return Object.fromEntries(header.value.map((h) => [h.name, h.display]));
});

watch(() => [paging.value.sort, paging.value.order], () => {
    if (paging.value.page !== 0) paging.value.page = 0;
});

/** TablerSchema iterates `properties` - normalise so a bare schema can't crash it */
const schema = computed<Record<string, unknown>>(() => {
    return {
        type: 'object',
        properties: {},
        ...props.form.schema,
    };
});

watch(() => [props.form.id, paging.value.page, paging.value.sort, paging.value.order], async () => {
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
                    order: paging.value.order as 'asc' | 'desc',
                    sort: paging.value.sort as 'username' | 'created' | 'updated',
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

function openResponse(item: CoreFormResponse): void {
    router.push({
        name: 'forms-response',
        params: { formid: props.form.id, responseid: item.id },
    });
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

.form-responses .form-responses-actions {
    width: 130px;
}
</style>

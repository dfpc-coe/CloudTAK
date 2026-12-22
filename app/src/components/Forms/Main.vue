<template>
    <div class='h-full w-full cloudtak-page d-flex flex-column forms-page'>
        <NavHeader>
            <template #left>
                <TablerIconButton
                    v-if='mode !== "list"'
                    :title='mode === "response" ? "Back to Responses" : "Back to Forms"'
                    @click='goBack'
                >
                    <IconCircleArrowLeft
                        :size='32'
                        stroke='1'
                    />
                </TablerIconButton>
                <div
                    class='fs-3 fw-bold user-select-none text-truncate'
                    v-text='title'
                />
            </template>

            <template v-if='mode === "list"'>
                <TablerIconButton
                    title='New Form'
                    @click='openCreate'
                >
                    <IconPlus
                        :size='32'
                        stroke='1'
                    />
                </TablerIconButton>

                <SchemaImportButton
                    :compact='true'
                    @import='importSchema'
                    @error='error = $event'
                />

                <TablerRefreshButton
                    title='Refresh Forms'
                    :size='32'
                    :loading='loading'
                    @click='listForms'
                />
            </template>
            <template v-else-if='mode === "responses"'>
                <TablerIconButton
                    title='New Response'
                    @click='responses?.openCreate()'
                >
                    <IconPlus
                        :size='32'
                        stroke='1'
                    />
                </TablerIconButton>

                <TablerRefreshButton
                    title='Refresh Responses'
                    :size='32'
                    :loading='responses?.loading ?? false'
                    @click='responses?.refresh()'
                />
            </template>
            <template v-else-if='mode === "response"'>
                <TablerRefreshButton
                    title='Refresh Response'
                    :size='32'
                    :loading='response?.loading ?? false'
                    @click='response?.refresh()'
                />
            </template>
        </NavHeader>

        <div
            v-if='mode !== "list" && formLoading'
            class='flex-grow-1 d-flex align-items-center justify-content-center'
        >
            <TablerLoading desc='Loading Form' />
        </div>
        <div
            v-else-if='mode !== "list" && formError'
            class='flex-grow-1 d-flex align-items-center justify-content-center'
        >
            <TablerAlert
                title='Form Error'
                :err='formError'
            />
        </div>
        <div
            v-else-if='mode === "editor" && (!formid || editForm)'
            class='flex-grow-1 overflow-auto'
        >
            <div class='forms-editor px-3 py-3'>
                <FormEditor
                    :key='formid || "new"'
                    :form='editForm'
                    :template='formid ? undefined : imported'
                    @saved='onSaved'
                    @cancel='closeEditor'
                />
            </div>
        </div>
        <FormResponses
            v-else-if='mode === "responses" && editForm'
            :key='editForm.id'
            ref='responses'
            :form='editForm'
            :profile='profile'
        />
        <FormResponse
            v-else-if='mode === "response" && editForm && responseid'
            :key='`${editForm.id}:${responseid}`'
            ref='response'
            :form='editForm'
            :responseid='responseid'
            :profile='profile'
            @deleted='goBack'
        />
        <div
            v-else-if='mode === "list"'
            class='flex-grow-1 d-flex flex-column overflow-hidden'
        >
            <div class='px-3 py-2'>
                <TablerInput
                    v-model='paging.filter'
                    placeholder='Search Forms...'
                    icon='search'
                />
            </div>

            <div class='flex-grow-1 overflow-auto'>
                <div
                    v-if='loading'
                    class='d-flex align-items-center justify-content-center h-100'
                >
                    <TablerLoading desc='Loading Forms' />
                </div>
                <div
                    v-else-if='error'
                    class='d-flex align-items-center justify-content-center h-100'
                >
                    <TablerAlert
                        title='Forms Error'
                        :err='error'
                    />
                </div>
                <div
                    v-else-if='!list.items.length'
                    class='d-flex align-items-center justify-content-center h-100'
                >
                    <TablerNone
                        :label='paging.filter ? "No Matching Forms" : "No Forms"'
                        :create='false'
                    />
                </div>
                <table
                    v-else
                    class='table table-hover table-vcenter forms-list'
                >
                    <TablerTableHeader
                        v-model:sort='paging.sort'
                        v-model:order='paging.order'
                        v-model:header='header'
                    >
                        <th class='forms-list-actions' />
                    </TablerTableHeader>
                    <tbody>
                        <tr
                            v-for='form in list.items'
                            :key='form.id'
                            class='cursor-pointer'
                            @click='openResponses(form)'
                        >
                            <td v-if='display.name'>
                                <div class='d-flex align-items-center gap-2'>
                                    <IconForms
                                        :size='18'
                                        stroke='1.5'
                                        class='flex-shrink-0 text-secondary'
                                    />
                                    <div style='min-width: 0;'>
                                        <div
                                            class='text-truncate forms-list-name'
                                            v-text='form.name'
                                        />
                                        <div
                                            v-if='form.description'
                                            class='small text-secondary text-truncate forms-list-name'
                                            v-text='form.description'
                                        />
                                    </div>
                                </div>
                            </td>
                            <td v-if='display.channels'>
                                <div
                                    v-if='form.channels.length'
                                    class='d-flex flex-nowrap gap-1'
                                    :title='form.channels.map(channelName).join(", ")'
                                >
                                    <span
                                        class='badge bg-blue-lt text-truncate'
                                        v-text='channelName(form.channels[0])'
                                    />
                                    <span
                                        v-if='form.channels.length > 1'
                                        class='badge bg-secondary-lt flex-shrink-0'
                                        v-text='`+ ${form.channels.length - 1} channel${form.channels.length > 2 ? "s" : ""}`'
                                    />
                                </div>
                                <span
                                    v-else
                                    class='text-secondary'
                                >Not Shared</span>
                            </td>
                            <td
                                v-if='display.username'
                                v-text='form.username || "Unknown"'
                            />
                            <td v-if='display.created'>
                                <div v-text='timeDiff(form.created)' />
                                <div
                                    class='subheader'
                                    v-text='form.created'
                                />
                            </td>
                            <td v-if='display.updated'>
                                <div v-text='timeDiff(form.updated)' />
                                <div
                                    class='subheader'
                                    v-text='form.updated'
                                />
                            </td>
                            <td>
                                <div
                                    class='btn-list flex-nowrap justify-content-end'
                                    @click.stop
                                >
                                    <button
                                        class='btn btn-sm btn-primary'
                                        title='Fill In Form'
                                        @click='fillForm = form'
                                    >
                                        <IconWriting
                                            :size='16'
                                            stroke='1.5'
                                            class='me-1'
                                        />
                                        Fill In
                                    </button>
                                    <template v-if='isEditable(form)'>
                                        <TablerIconButton
                                            title='Edit Form'
                                            @click='openEdit(form)'
                                        >
                                            <IconPencil
                                                :size='18'
                                                stroke='1'
                                            />
                                        </TablerIconButton>
                                        <TablerDelete
                                            displaytype='icon'
                                            :size='18'
                                            label='Delete Form'
                                            title='Delete Form'
                                            @delete='deleteForm(form)'
                                        />
                                    </template>
                                </div>
                            </td>
                        </tr>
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
        </div>

        <FormWizard
            v-if='fillForm'
            :forms='[fillForm]'
            title='New Response'
            @complete='completeFill'
            @close='fillForm = undefined'
        />
    </div>
</template>

<script setup lang='ts'>
/**
 * Forms - standalone page for managing the Core Forms that Events and Board
 * Columns use. Lists every Form visible to the user (authored or shared via
 * one of their Channels) - picking one opens its Responses. A new Form can
 * be started from an imported JSON Schema file. Creation &
 * editing is handed to FormEditor - only the author or a System Admin can
 * edit or delete a Form. The view shown is driven by the route so that a
 * Form's Responses, each single Response and the editor have shareable URLs.
 */

import { ref, computed, watch, onMounted, useTemplateRef } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { server } from '../../std.ts';
import timeDiff from '../../timediff.ts';
import type { CoreForm, CoreFormList } from '../../types.ts';
import GroupManager from '../../base/group.ts';
import ProfileConfig from '../../base/profile.ts';
import NavHeader from '../util/NavHeader.vue';
import FormEditor from './FormEditor.vue';
import FormResponses from './FormResponses.vue';
import FormResponse from './FormResponse.vue';
import FormWizard from '../CloudTAK/util/FormWizard.vue';
import SchemaImportButton from './SchemaImportButton.vue';
import type { FormSchemaImport } from '../../utils/form-schema-import.ts';
import {
    IconPlus,
    IconForms,
    IconPencil,
    IconWriting,
    IconCircleArrowLeft,
} from '@tabler/icons-vue';
import {
    TablerNone,
    TablerAlert,
    TablerInput,
    TablerDelete,
    TablerLoading,
    TablerIconButton,
    TablerRefreshButton,
    TablerTableFooter,
    TablerTableHeader,
} from '@tak-ps/vue-tabler';

const route = useRoute();
const router = useRouter();

const mode = computed<'list' | 'editor' | 'responses' | 'response'>(() => {
    if (route.name === 'forms-responses') return 'responses';
    if (route.name === 'forms-response') return 'response';
    if (route.name === 'forms-new' || route.name === 'forms-edit') return 'editor';
    return 'list';
});

const formid = computed<string | undefined>(() => {
    return typeof route.params.formid === 'string' ? route.params.formid : undefined;
});

const responseid = computed<string | undefined>(() => {
    return typeof route.params.responseid === 'string' ? route.params.responseid : undefined;
});

const editForm = ref<CoreForm | undefined>();
const formLoading = ref(false);
const formError = ref<Error | undefined>();
const responses = useTemplateRef('responses');
const response = useTemplateRef('response');
const fillForm = ref<CoreForm | undefined>();
const imported = ref<FormSchemaImport | undefined>();

const loading = ref(true);
const error = ref<Error | undefined>();
const list = ref<CoreFormList>({ total: 0, items: [] });
const paging = ref({
    filter: '',
    sort: 'name',
    order: 'asc',
    limit: 50,
    page: 0,
});

type Header = { name: string; label: string; display: boolean; sortable?: boolean };

const header = ref<Array<Header>>([
    { name: 'name', label: 'Form', display: true },
    { name: 'channels', label: 'Shared With', display: true, sortable: false },
    { name: 'username', label: 'Author', display: true },
    { name: 'created', label: 'Created', display: false },
    { name: 'updated', label: 'Updated', display: true },
]);

const display = computed<Record<string, boolean>>(() => {
    return Object.fromEntries(header.value.map((h) => [h.name, h.display]));
});

const profile = ref<{ username?: string; system_admin?: boolean }>({});
const channels = ref<Map<number, string>>(new Map());

const title = computed<string>(() => {
    if (mode.value === 'list') return 'Forms';
    if (mode.value === 'responses') return editForm.value?.name || 'Responses';
    if (mode.value === 'response') return editForm.value?.name || 'Response';
    return formid.value ? 'Edit Form' : 'New Form';
});

watch(formid, async (id) => {
    formError.value = undefined;

    if (!id) {
        editForm.value = undefined;
        formLoading.value = false;
        return;
    }

    if (editForm.value?.id === id) return;

    editForm.value = undefined;
    formLoading.value = true;

    try {
        const res = await server.GET('/api/core/form/{:form}', {
            params: { path: { ':form': id } }
        });

        if (res.error) throw new Error(res.error.message);
        if (formid.value !== id) return;

        editForm.value = res.data;
    } catch (err) {
        if (formid.value !== id) return;
        formError.value = err instanceof Error ? err : new Error(String(err));
    }

    formLoading.value = false;
}, { immediate: true });

watch(() => [paging.value.filter, paging.value.sort, paging.value.order], () => {
    if (paging.value.page !== 0) paging.value.page = 0;
});

watch(paging.value, async () => {
    await listForms();
});

onMounted(async () => {
    // Standalone pages have no locally synced Profile - the API is the source
    // for the author/admin checks that gate editing
    try {
        const [fetched, groups] = await Promise.all([
            ProfileConfig.fetch(),
            GroupManager.list(),
        ]);

        profile.value = {
            username: fetched.username,
            system_admin: fetched.system_admin,
        };

        channels.value = new Map(groups.map((group) => [group.bitpos, group.name]));
    } catch (err) {
        console.error('Failed to load Profile or Channels', err);
    }

    await listForms();
});

function channelName(bitpos: number): string {
    return channels.value.get(bitpos) || `Channel ${bitpos}`;
}

function isEditable(form: CoreForm): boolean {
    return !!profile.value.system_admin
        || (!!form.username && form.username === profile.value.username);
}

async function listForms(): Promise<void> {
    loading.value = true;
    error.value = undefined;

    try {
        const res = await server.GET('/api/core/form', {
            params: {
                query: {
                    filter: paging.value.filter,
                    limit: paging.value.limit,
                    page: paging.value.page,
                    sort: paging.value.sort as 'name' | 'username' | 'created' | 'updated',
                    order: paging.value.order as 'asc' | 'desc',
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

function openCreate(): void {
    imported.value = undefined;
    router.push({ name: 'forms-new' });
}

function importSchema(schema: FormSchemaImport): void {
    error.value = undefined;
    imported.value = schema;
    router.push({ name: 'forms-new' });
}

function openResponses(form: CoreForm): void {
    editForm.value = form;
    router.push({ name: 'forms-responses', params: { formid: form.id } });
}

function completeFill(): void {
    const form = fillForm.value;
    fillForm.value = undefined;
    if (form) openResponses(form);
}

function openEdit(form: CoreForm): void {
    editForm.value = form;
    router.push({ name: 'forms-edit', params: { formid: form.id } });
}

function closeEditor(): void {
    imported.value = undefined;
    router.push({ name: 'forms' });
}

function goBack(): void {
    if (mode.value === 'response' && formid.value) {
        router.push({ name: 'forms-responses', params: { formid: formid.value } });
    } else {
        closeEditor();
    }
}

async function onSaved(): Promise<void> {
    closeEditor();
    await listForms();
}

async function deleteForm(form: CoreForm): Promise<void> {
    error.value = undefined;

    try {
        const res = await server.DELETE('/api/core/form/{:form}', {
            params: { path: { ':form': form.id } }
        });

        if (res.error) throw new Error(res.error.message);

        await listForms();
    } catch (err) {
        error.value = err instanceof Error ? err : new Error(String(err));
    }
}
</script>

<style>
.forms-page .forms-editor {
    max-width: 900px;
    margin: 0 auto;
}

.forms-page .forms-list thead th {
    position: sticky;
    top: 0;
    z-index: 1;
    background: var(--tblr-bg-surface);
}

.forms-page .forms-list-name {
    max-width: 400px;
}

.forms-page .forms-list-actions {
    width: 180px;
}
</style>

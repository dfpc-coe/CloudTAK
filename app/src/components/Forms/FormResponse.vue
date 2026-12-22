<template>
    <div class='flex-grow-1 overflow-auto form-response'>
        <div
            v-if='loading'
            class='d-flex align-items-center justify-content-center h-100'
        >
            <TablerLoading desc='Loading Response' />
        </div>
        <div
            v-else-if='error'
            class='d-flex align-items-center justify-content-center h-100'
        >
            <TablerAlert
                title='Response Error'
                :err='error'
            />
        </div>
        <div
            v-else-if='response'
            class='form-response-body px-3 py-3'
        >
            <div class='d-flex align-items-center gap-3 mb-3'>
                <div style='min-width: 0;'>
                    <div
                        class='fw-bold text-truncate'
                        v-text='response.username || "Unknown User"'
                    />
                    <div class='small text-secondary'>
                        Submitted <span
                            :title='response.created'
                            v-text='timeDiff(response.created)'
                        />
                        <template v-if='response.updated !== response.created'>
                            &middot; Updated <span
                                :title='response.updated'
                                v-text='timeDiff(response.updated)'
                            />
                        </template>
                    </div>
                </div>
                <span
                    v-if='response.events.length'
                    class='badge bg-blue-lt flex-shrink-0'
                    v-text='`${response.events.length} Event${response.events.length > 1 ? "s" : ""}`'
                />
                <div class='ms-auto btn-list flex-nowrap'>
                    <CopyButton
                        :text='url'
                        title='Copy Link'
                        :size='24'
                    />
                    <template v-if='canEdit'>
                        <TablerIconButton
                            title='Edit Response'
                            @click='editing = true'
                        >
                            <IconPencil
                                :size='24'
                                stroke='1'
                            />
                        </TablerIconButton>
                        <TablerDelete
                            displaytype='icon'
                            :size='24'
                            label='Delete Response'
                            title='Delete Response'
                            @delete='deleteResponse'
                        />
                    </template>
                </div>
            </div>

            <TablerSchema
                :schema='schema'
                :model-value='response.response'
                :disabled='true'
            />
        </div>

        <FormWizard
            v-if='editing && response'
            :forms='[props.form]'
            :response='response'
            title='Edit Response'
            @complete='completeEdit'
            @close='editing = false'
        />
    </div>
</template>

<script setup lang='ts'>
/**
 * FormResponse - a single Response to a Core Form at its own URL, rendered
 * read-only. A Response's submitter, the Form's author and System Admins
 * can edit or delete it
 */

import { ref, computed, watch } from 'vue';
import { useRouter } from 'vue-router';
import { server } from '../../std.ts';
import timeDiff from '../../timediff.ts';
import type { CoreForm, CoreFormResponse } from '../../types.ts';
import CopyButton from '../CloudTAK/util/CopyButton.vue';
import FormWizard from '../CloudTAK/util/FormWizard.vue';
import {
    IconPencil,
} from '@tabler/icons-vue';
import {
    TablerAlert,
    TablerSchema,
    TablerDelete,
    TablerLoading,
    TablerIconButton,
} from '@tak-ps/vue-tabler';

const props = defineProps<{
    form: CoreForm;
    responseid: string;
    profile: { username?: string; system_admin?: boolean };
}>();

const emit = defineEmits<{
    (e: 'deleted'): void;
}>();

const router = useRouter();

const loading = ref(true);
const error = ref<Error | undefined>();
const response = ref<CoreFormResponse | undefined>();
const editing = ref(false);

const url = computed<string>(() => {
    return window.location.origin + router.resolve({
        name: 'forms-response',
        params: { formid: props.form.id, responseid: props.responseid },
    }).href;
});

const schema = computed<Record<string, unknown>>(() => {
    return {
        type: 'object',
        properties: {},
        ...props.form.schema,
    };
});

const canEdit = computed<boolean>(() => {
    if (!response.value) return false;
    if (props.profile.system_admin) return true;
    if (!props.profile.username) return false;

    return response.value.username === props.profile.username
        || props.form.username === props.profile.username;
});

watch(() => [props.form.id, props.responseid], async () => {
    await refresh();
}, { immediate: true });

async function refresh(): Promise<void> {
    const id = props.responseid;

    loading.value = true;
    error.value = undefined;

    try {
        const res = await server.GET('/api/core/form/{:form}/response/{:response}', {
            params: {
                path: {
                    ':form': props.form.id,
                    ':response': id,
                }
            }
        });

        if (res.error) throw new Error(res.error.message);
        if (props.responseid !== id) return;

        response.value = res.data;
    } catch (err) {
        if (props.responseid !== id) return;
        response.value = undefined;
        error.value = err instanceof Error ? err : new Error(String(err));
    }

    loading.value = false;
}

async function completeEdit(): Promise<void> {
    editing.value = false;
    await refresh();
}

async function deleteResponse(): Promise<void> {
    error.value = undefined;

    try {
        const res = await server.DELETE('/api/core/form/{:form}/response/{:response}', {
            params: {
                path: {
                    ':form': props.form.id,
                    ':response': props.responseid,
                }
            }
        });

        if (res.error) throw new Error(res.error.message);

        emit('deleted');
    } catch (err) {
        error.value = err instanceof Error ? err : new Error(String(err));
    }
}

defineExpose({ loading, refresh });
</script>

<style>
.form-response .form-response-body {
    max-width: 900px;
    margin: 0 auto;
}
</style>

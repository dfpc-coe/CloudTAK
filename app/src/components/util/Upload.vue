<template>
    <div class='card-body'>
        <TablerInlineAlert
            v-if='props.sizeWarning'
            severity='warning'
            title='Uploads are limited to 5 GB'
        />
        <div
            class='row'
            :class='{ "d-none": file || props.immediate || props.initial }'
        >
            <div
                class='col-12 d-flex justify-content-center mb-3'
                v-text='props.label'
            />
            <div class='col-12 d-flex justify-content-center'>
                <div class='btn-list'>
                    <button
                        v-if='props.cancel'
                        class='btn btn-secondary'
                        @click='emit("cancel")'
                    >
                        Cancel
                    </button>
                    <button
                        class='btn btn-primary'
                        @click='fileInput?.click()'
                    >
                        Upload
                    </button>
                </div>
            </div>
            <form>
                <input
                    id='file'
                    ref='fileInput'
                    class='d-none'
                    type='file'
                    name='file'
                    :accept='props.mimetype'
                    @change='stage'
                    @cancel='emit("cancel")'
                >
            </form>
        </div>

        <div
            v-if='file && progress === 0'
            class='row'
        >
            <div class='d-flex align-items-center px-3 py-2'>
                <IconFile
                    :size='24'
                    stroke='1'
                />
                <span
                    class='mx-2 user-select-none'
                    v-text='file.name'
                />
            </div>
        </div>
        <div
            v-else-if='file && progress > 0 && progress < 100'
        >
            <TablerLoading :desc='`Uploading ${file.name} (${progress}%)`' />
            <TablerProgress :percent='progress / 100' />
        </div>
        <div
            v-else-if='file && progress === 100'
            class='row'
        >
            <div class='d-flex align-items-center px-3 py-2 text-success'>
                <IconFile
                    :size='24'
                    stroke='1'
                />
                <span
                    class='mx-2 user-select-none'
                    v-text='`${file.name} - Upload Complete`'
                />
            </div>
        </div>
    </div>
</template>

<script setup lang='ts'>
import { ref, onMounted } from 'vue';
import { Preferences } from '@capacitor/preferences';
import type { SharedFile } from '../../utils/share-intake.ts';
import {
    IconFile
} from '@tabler/icons-vue';
import {
    TablerInlineAlert,
    TablerLoading,
    TablerProgress
} from '@tak-ps/vue-tabler';

interface Props {
    url: URL;
    autoupload?: boolean;
    headers?: Record<string, string>;
    format?: 'formdata' | 'raw';
    method?: string;
    cancel?: boolean;
    label?: string;
    mimetype?: string;
    sizeWarning?: boolean;
    /** Open the file picker as soon as the component mounts instead of showing the Upload button */
    immediate?: boolean;
    /** Upload this natively received file as soon as the component mounts instead of prompting for one */
    initial?: SharedFile;
}

const props = withDefaults(defineProps<Props>(), {
    headers: () => ({}),
    autoupload: true,
    format: 'formdata',
    method: 'POST',
    cancel: true,
    label: 'Select a file to upload',
    mimetype: '*',
    sizeWarning: false,
    immediate: false,
    initial: undefined
});

const emit = defineEmits<{
    (e: 'cancel'): void;
    (e: 'error', response: Error): void;
    (e: 'staged', response: { name: string }): void;
    (e: 'done', response: unknown): void;
}>();


const file = ref<{
    name: string;
    file: File | SharedFile;
} | undefined>();
const progress = ref<number>(0);
const fileInput = ref<HTMLInputElement | null>(null);

// Mounting is a direct result of the user's click so the browser still
// treats the picker as user initiated. Dismissing it fires the input's
// cancel event, which lets the parent close the upload state
onMounted(() => {
    if (props.initial) {
        file.value = { name: props.initial.name, file: props.initial };
        emit('staged', { name: props.initial.name });
        upload().catch(() => { /* surfaced through the error event */ });
    } else if (props.immediate) {
        fileInput.value?.click();
    }
});

/**
 * Resets the component state and file input.
 */
function refresh() {
    file.value = undefined;
    progress.value = 0;

    const input = fileInput.value;
    if (input) {
        // Toggling the type is the reliable way to clear a file input's value
        input.type = 'text';
        input.type = 'file';
    }
}

/**
 * Handles the file upload process when a file is selected.
 */
function stage(event: Event) {
    const target = event.target as HTMLInputElement;
    if (!target.files?.length) return;

    const singleFile = target.files[0];
    file.value = {
        name: singleFile.name,
        file: singleFile
    }

    emit('staged', {
        name: file.value.name
    });

    if (!props.autoupload) return;

    upload();
}

function uploadError(xhr: XMLHttpRequest): string {
    try {
        const body = JSON.parse(xhr.responseText);
        if (body && typeof body.message === 'string') return `Upload Failed: ${body.message}`;
    } catch {
        // Non-JSON error body
    }

    return `Upload Failed: ${xhr.statusText || xhr.status}`;
}

async function upload(opts: {
    query?: Record<string, string>;
} = {}) {
    const currentFile = file.value;
    if (!currentFile) throw new Error('No file staged for upload');
    const { value: token } = await Preferences.get({ key: 'token' });

    const url = new URL(props.url.toString());

    if (opts.query) {
        Object.entries(opts.query).forEach(([key, value]) => {
            url.searchParams.append(key, value);
        });
    }

    const headers = {
        'X-Requested-With': 'XMLHttpRequest',
        ...props.headers,
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };

    const source = currentFile.file;

    if (!(source instanceof File)) {
        try {
            const responseData = await source.upload({
                url,
                method: props.method,
                headers,
                onProgress: (percent) => { progress.value = Math.max(1, Math.min(percent, 99)); }
            });

            progress.value = 100;
            emit('done', responseData);
            return responseData;
        } catch (error) {
            refresh();
            emit('error', error instanceof Error ? error : new Error(String(error)));
            throw error;
        }
    }

    return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();

        xhr.upload.onprogress = (event) => {
            if (event.lengthComputable) {
                const percentComplete = Math.round((event.loaded / event.total) * 100);
                progress.value = Math.min(percentComplete, 99);
            }
        };

        xhr.onload = () => {
            try {
                if (xhr.status >= 200 && xhr.status < 300) {
                    const responseData = JSON.parse(xhr.responseText);
                    progress.value = 100;
                    emit('done', responseData);
                    resolve(responseData);
                } else {
                    refresh();
                    const err = new Error(uploadError(xhr));
                    emit('error', err);
                    reject(err);
                }
            } catch (error) {
                refresh();
                emit('error', new Error('Failed to parse response'));
                reject(error);
            }
        };

        xhr.onerror = () => {
            refresh();
            emit('error', new Error('Upload failed'));
            reject(new Error('Upload failed'));
        };

        xhr.onabort = () => {
            refresh();
            emit('cancel');
            reject(new Error('Upload cancelled'));
        };

        xhr.open(props.method, url.toString());

        // Skip Content-Type for FormData so the browser sets the multipart boundary
        Object.entries(headers).forEach(([key, value]) => {
            if (props.format !== 'formdata' || key.toLowerCase() !== 'content-type') {
                xhr.setRequestHeader(key, value);
            }
        });

        try {
            if (props.format === 'formdata') {
                const formData = new FormData();
                formData.append('file', source);
                xhr.send(formData);
            } else if (props.format === 'raw') {
                xhr.send(source);
            } else {
                throw new Error('Unsupported upload format');
            }
        } catch (error) {
            refresh();
            console.error('Upload error:', error);
            emit('error', error instanceof Error ? error : new Error(String(error)));
            reject(error);
        }
    });
}

defineExpose({
    refresh,
    upload
});
</script>


<template>
    <TablerIconButton
        v-if='!target.secure'
        title='Only a secure Video Lease can be shared by link'
        :disabled='true'
        :hover='false'
    >
        <IconShare2
            :size='24'
            stroke='1'
        />
    </TablerIconButton>
    <TablerDropdown
        v-else
        :width='280'
        autoclose='false'
    >
        <template #default>
            <TablerIconButton title='Share Link'>
                <IconShare2
                    :size='24'
                    stroke='1'
                />
            </TablerIconButton>
        </template>
        <template #dropdown>
            <div class='px-3 py-2'>
                <div class='subheader mb-2'>
                    Link expires after
                </div>
                <div class='btn-group w-100'>
                    <button
                        v-for='option in SHARE_DURATIONS'
                        :key='option.seconds'
                        type='button'
                        class='btn btn-sm'
                        :class='{ active: duration === option.seconds }'
                        :disabled='loading'
                        @click='share(option.seconds)'
                        v-text='option.label'
                    />
                </div>

                <TablerLoading
                    v-if='loading'
                    class='mt-2'
                    :inline='true'
                    desc='Creating Link'
                />
                <TablerAlert
                    v-else-if='error'
                    class='mt-2 mb-0'
                    title='Share Error'
                    :compact='true'
                    :err='error'
                />
                <template v-else-if='link'>
                    <div class='d-flex align-items-center gap-2 mt-2'>
                        <input
                            class='form-control form-control-sm'
                            aria-label='Share Link'
                            readonly
                            :value='link.url'
                        >
                        <CopyButton
                            :text='link.url'
                            :size='24'
                        />
                    </div>
                    <div class='text-secondary small mt-2'>
                        <span v-if='copied'>Copied. </span>Anyone with this link can watch without a CloudTAK account until <span v-text='expires' />
                    </div>
                </template>
            </div>
        </template>
    </TablerDropdown>
</template>

<script setup lang='ts'>
import { ref, computed } from 'vue';
import { Clipboard } from '@capacitor/clipboard';
import { IconShare2 } from '@tabler/icons-vue';
import {
    TablerAlert,
    TablerDropdown,
    TablerIconButton,
    TablerLoading,
} from '@tak-ps/vue-tabler';
import { server } from '../../../std.ts';
import CopyButton from './CopyButton.vue';
import { SHARE_DURATIONS, type ShareTarget } from '../../util/video/protocol.ts';

const props = defineProps<{
    target: ShareTarget;
}>();

const duration = ref<number | undefined>();
const loading = ref(false);
const copied = ref(false);
const error = ref<Error | undefined>();
const link = ref<{ url: string; expiration: string } | undefined>();

const expires = computed(() => {
    return link.value ? new Date(link.value.expiration).toLocaleString() : '';
});

async function share(seconds: number): Promise<void> {
    duration.value = seconds;
    loading.value = true;
    copied.value = false;
    error.value = undefined;
    link.value = undefined;

    try {
        const res = await server.POST('/api/video/lease/{:lease}/share', {
            params: { path: { ':lease': props.target.lease } },
            body: {
                duration: seconds,
                username: props.target.username,
                password: props.target.password
            }
        });

        if (res.error) throw new Error(res.error.message);

        link.value = res.data;

        try {
            await Clipboard.write({ string: res.data.url });
            copied.value = true;
        } catch {
            // Browsers can refuse a clipboard write that follows a request - the link stays shown to copy
            copied.value = false;
        }
    } catch (err) {
        error.value = err instanceof Error ? err : new Error(String(err));
    } finally {
        loading.value = false;
    }
}
</script>

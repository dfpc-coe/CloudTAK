<template>
    <SlideDownHeader
        label='Permissions'
        :model-value='true'
    >
        <template #icon>
            <IconLock
                :size='18'
                stroke='1'
                color='#6b7990'
                class='ms-2 me-1'
            />
        </template>

        <div class='px-2 pt-2'>
            <div
                v-for='permission in permissions'
                :key='permission.resource'
                class='mb-2'
            >
                <div
                    v-if='disabled'
                    class='d-flex align-items-baseline'
                >
                    <code v-text='permission.resource' />
                    <span
                        v-if='permission.required'
                        class='ms-2 small text-red'
                    >required</span>
                </div>
                <TablerToggle
                    v-else
                    v-model='granted[permission.resource]'
                    :disabled='permission.required'
                    :label='permission.required ? `${permission.resource} (required)` : permission.resource'
                />
                <div
                    class='small text-secondary'
                    v-text='permission.description'
                />
            </div>
        </div>
    </SlideDownHeader>
</template>

<script setup lang='ts'>
import type { ETLTaskCapabilities } from '../../../types.ts';
import SlideDownHeader from '../../CloudTAK/util/SlideDownHeader.vue';
import { TablerToggle } from '@tak-ps/vue-tabler';
import { IconLock } from '@tabler/icons-vue';

withDefaults(defineProps<{
    permissions: ETLTaskCapabilities['permissions'];
    disabled?: boolean;
}>(), {
    disabled: false,
});

const granted = defineModel<Record<string, boolean>>({ default: () => ({}) });
</script>

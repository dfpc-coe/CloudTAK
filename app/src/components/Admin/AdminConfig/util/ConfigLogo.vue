<template>
    <ConfigRow
        :icon='icon'
        :title='title'
        :description='description'
    >
        <template #below>
            <TablerUploadLogo
                v-if='edit'
                :model-value='modelValue'
                :input-id='inputId'
                @update:model-value='emit("update:modelValue", $event)'
            />
            <img
                v-else-if='modelValue'
                :src='modelValue'
                :alt='title'
                class='config-logo rounded border p-2'
            >
            <span
                v-else
                class='text-secondary'
            >Not set</span>
        </template>
    </ConfigRow>
</template>

<script setup lang="ts">
import type { Component } from 'vue';
import { TablerUploadLogo } from '@tak-ps/vue-tabler';
import { IconPhoto } from '@tabler/icons-vue';
import ConfigRow from './ConfigRow.vue';

withDefaults(defineProps<{
    modelValue?: string;
    edit?: boolean;
    icon?: Component;
    title?: string;
    description?: string;
    inputId?: string;
}>(), {
    modelValue: '',
    edit: false,
    icon: () => IconPhoto,
    title: '',
    description: '',
    inputId: undefined,
});

const emit = defineEmits<{
    (e: 'update:modelValue', value: string): void;
}>();
</script>

<style scoped>
.config-logo {
    max-width: 100%;
    max-height: 6rem;
    object-fit: contain;
}
</style>

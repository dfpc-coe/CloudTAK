<template>
    <ConfigRow
        :icon='icon'
        :title='title'
        :description='description'
    >
        <template
            v-if='$slots.icon'
            #icon
        >
            <slot name='icon' />
        </template>
        <template #[placement]>
            <div
                v-if='!edit'
                class='d-flex align-items-center gap-2'
            >
                <span
                    v-if='type === "color" && !unset'
                    class='config-field-swatch rounded border flex-shrink-0'
                    :style='{ backgroundColor: String(modelValue) }'
                />
                <span
                    class='text-break'
                    :class='[
                        unset ? "text-secondary" : "fw-bold",
                        { "font-monospace": mono && !unset && !secret }
                    ]'
                >{{ display }}</span>
            </div>
            <div
                v-else
                class='d-flex align-items-start gap-2'
            >
                <div
                    :class='{ "flex-grow-1": !inline }'
                    :style='inline ? { width } : undefined'
                >
                    <TablerEnum
                        v-if='options'
                        :model-value='(modelValue as string)'
                        :options='(options as string[])'
                        @update:model-value='emit("update:modelValue", $event)'
                    />
                    <TablerInput
                        v-else
                        :model-value='(modelValue as string | number | null | undefined)'
                        :type='secret && rows === 1 ? "password" : type'
                        :rows='rows'
                        :step='step'
                        :min='min'
                        :max='max'
                        :placeholder='placeholder'
                        :error='error'
                        :autocomplete='secret ? "new-password" : "off"'
                        @update:model-value='emit("update:modelValue", $event)'
                        @submit='emit("submit")'
                    />
                </div>
                <span
                    v-if='unit'
                    class='config-field-unit user-select-none'
                >{{ unit }}</span>
                <slot name='actions' />
            </div>
        </template>
    </ConfigRow>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { Component } from 'vue';
import {
    TablerInput,
    TablerEnum,
} from '@tak-ps/vue-tabler';
import ConfigRow from './ConfigRow.vue';

const props = withDefaults(defineProps<{
    modelValue?: string | number | boolean | null;
    edit?: boolean;
    icon?: Component;
    title?: string;
    description?: string;
    type?: string;
    options?: ReadonlyArray<string | number | boolean>;
    inline?: boolean;
    width?: string;
    unit?: string;
    placeholder?: string;
    error?: string;
    mono?: boolean;
    secret?: boolean;
    rows?: number;
    step?: number | string;
    min?: number;
    max?: number;
    empty?: string;
}>(), {
    modelValue: undefined,
    edit: false,
    icon: undefined,
    title: '',
    description: '',
    type: 'text',
    options: undefined,
    inline: false,
    width: '6rem',
    unit: '',
    placeholder: '',
    error: '',
    mono: false,
    secret: false,
    rows: 1,
    step: undefined,
    min: undefined,
    max: undefined,
    empty: 'Not set',
});

const emit = defineEmits<{
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (e: 'update:modelValue', value: any): void;
    (e: 'submit'): void;
}>();

const placement = computed(() => props.inline ? 'default' : 'below');

const unset = computed(() => {
    return props.modelValue === undefined || props.modelValue === null || props.modelValue === '';
});

const display = computed(() => {
    if (unset.value) return props.empty;
    if (props.secret) return '•'.repeat(12);
    return props.unit ? `${props.modelValue} ${props.unit}` : String(props.modelValue);
});
</script>

<style scoped>
.config-field-swatch {
    width: 1.25rem;
    height: 1.25rem;
}

.config-field-unit {
    line-height: 2.25rem;
}
</style>

<template>
    <TablerSchema
        :model-value='modelValue'
        :schema='schema'
        :disabled='disabled'
        @update:model-value='emit("update:modelValue", $event)'
    >
        <template #widget-type='{ field, property, required, modelValue: value, update }'>
            <label
                class='form-label'
                :class='{ required }'
                v-text='field'
            />
            <div
                v-if='property.description'
                class='text-muted small mb-2'
                v-text='property.description'
            />
            <PropertyType
                v-if='value'
                :model-value='String(value)'
                :edit='!disabled'
                @update:model-value='update'
            />
            <div
                v-else-if='disabled'
                class='text-muted'
            >
                Not Set
            </div>
            <button
                v-else
                class='btn btn-sm'
                @click='update(DEFAULT_SIDC)'
            >
                Select Type
            </button>
        </template>
        <template #widget-icon='{ field, property, required, modelValue: value, update }'>
            <IconSelect
                :model-value='String(value || "")'
                :label='field'
                :required='Boolean(required)'
                :description='property.description'
                :disabled='disabled'
                @update:model-value='update'
            />
        </template>
        <template #widget-markdown='{ field, property, required, modelValue: value, update }'>
            <label
                class='form-label'
                :class='{ required }'
                v-text='field'
            />
            <div
                v-if='property.description'
                class='text-muted small mb-2'
                v-text='property.description'
            />
            <TablerMarkdown
                v-if='disabled'
                :autowrap='false'
                :breaks='true'
                :markdown='String(value || "")'
            />
            <TablerMarkdownEditor
                v-else
                :model-value='String(value || "")'
                :label='field'
                @update:model-value='update'
            />
        </template>
    </TablerSchema>
</template>

<script setup lang='ts'>
/**
 * SchemaInput - TablerSchema with the inputs of the `@widget` hints a JSON
 * Schema property may carry: `type` (2525E picker), `icon` (Iconset picker) and
 * `markdown` (rich text editor, rendered when disabled)
 */

import {
    TablerSchema,
    TablerMarkdown,
    TablerMarkdownEditor,
} from '@tak-ps/vue-tabler';
import PropertyType from '../CloudTAK/Property/PropertyType.vue';
import IconSelect from './IconSelect.vue';

withDefaults(defineProps<{
    modelValue: Record<string, unknown>;
    schema: Record<string, unknown>;
    disabled?: boolean;
}>(), {
    disabled: false,
});

const emit = defineEmits<{
    (e: 'update:modelValue', value: Record<string, unknown>): void;
}>();

// 2525E type the picker opens on
const DEFAULT_SIDC = '10034000001100000000';
</script>

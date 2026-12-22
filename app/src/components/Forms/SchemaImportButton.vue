<template>
    <TablerIconButton
        v-if='compact'
        title='Import JSON Schema'
        @click='input?.click()'
    >
        <IconFileImport
            :size='32'
            stroke='1'
        />
    </TablerIconButton>
    <button
        v-else
        class='btn btn-sm'
        @click='input?.click()'
    >
        <IconFileImport
            :size='16'
            stroke='1.5'
            class='me-1'
        />
        Import JSON Schema
    </button>
    <input
        ref='input'
        type='file'
        accept='.json,application/json,application/schema+json'
        class='d-none'
        @change='read'
    >
</template>

<script setup lang='ts'>
/**
 * SchemaImportButton - pick a JSON Schema file and emit it parsed into the
 * parts of a Core Form
 */

import { useTemplateRef } from 'vue';
import { parseFormSchema } from '../../utils/form-schema-import.ts';
import type { FormSchemaImport } from '../../utils/form-schema-import.ts';
import { IconFileImport } from '@tabler/icons-vue';
import { TablerIconButton } from '@tak-ps/vue-tabler';

withDefaults(defineProps<{
    /** Render as an icon only header button */
    compact?: boolean;
}>(), {
    compact: false,
});

const emit = defineEmits<{
    (e: 'import', schema: FormSchemaImport): void;
    (e: 'error', err: Error): void;
}>();

const input = useTemplateRef('input');

async function read(event: Event): Promise<void> {
    const target = event.target as HTMLInputElement;
    const file = target.files?.[0];
    target.value = '';

    if (!file) return;

    try {
        emit('import', parseFormSchema(await file.text()));
    } catch (err) {
        emit('error', err instanceof Error ? err : new Error(String(err)));
    }
}
</script>

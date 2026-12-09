<template>
    <div
        class='config-group'
        :class='{ "opacity-50": dimmed }'
    >
        <div
            v-if='label || $slots.actions'
            class='d-flex align-items-center justify-content-between mb-2 px-1'
        >
            <label class='subheader user-select-none'>{{ label }}</label>
            <slot name='actions' />
        </div>
        <div
            v-if='description'
            class='text-secondary small user-select-none mb-2 px-1'
        >
            {{ description }}
        </div>
        <div class='rounded border'>
            <div
                v-if='none'
                class='px-3 py-4 text-center text-secondary small user-select-none'
            >
                {{ none }}
            </div>
            <slot />
        </div>
    </div>
</template>

<script setup lang="ts">
withDefaults(defineProps<{
    label?: string;
    description?: string;
    none?: string;
    dimmed?: boolean;
}>(), {
    label: '',
    description: '',
    none: '',
    dimmed: false,
});
</script>

<style scoped>
.config-group + .config-group {
    margin-top: 1rem;
}
</style>

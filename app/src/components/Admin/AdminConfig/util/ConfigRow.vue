<template>
    <div class='config-row d-flex align-items-start gap-3 px-3 py-3'>
        <div
            v-if='icon || $slots.icon'
            class='config-row-icon d-flex align-items-center justify-content-center flex-shrink-0'
        >
            <slot name='icon'>
                <component
                    :is='icon'
                    :size='32'
                    stroke='1'
                />
            </slot>
        </div>
        <div class='config-row-body flex-grow-1'>
            <div
                v-if='title'
                class='fw-bold text-break user-select-none'
            >
                {{ title }}
            </div>
            <div
                v-if='description'
                class='text-secondary small text-break user-select-none'
            >
                {{ description }}
            </div>
            <div
                v-if='$slots.below'
                :class='{ "mt-2": title || description }'
            >
                <slot name='below' />
            </div>
        </div>
        <div
            v-if='$slots.default'
            class='d-flex align-items-start gap-2 flex-shrink-0'
        >
            <slot />
        </div>
    </div>
</template>

<script setup lang="ts">
import type { Component } from 'vue';

withDefaults(defineProps<{
    icon?: Component;
    title?: string;
    description?: string;
}>(), {
    icon: undefined,
    title: '',
    description: '',
});
</script>

<style scoped>
.config-row + .config-row {
    border-top: var(--tblr-border-width) solid var(--tblr-border-color);
}

.config-row-icon {
    width: 2rem;
    min-height: 2rem;
}

.config-row-body {
    min-width: 0;
}
</style>

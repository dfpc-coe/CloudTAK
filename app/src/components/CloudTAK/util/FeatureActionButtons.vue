<template>
    <TablerIconButton
        v-for='action in actions'
        :key='action.key'
        :title='action.label'
        @click='action.onClick?.()'
    >
        <component
            :is='action.icon'
            :size='size'
            stroke='1'
            :style='{ color: action.color }'
        />
    </TablerIconButton>
</template>

<script setup lang='ts'>
import { TablerIconButton } from '@tak-ps/vue-tabler';
import type { FeatureAction } from '../../../stores/modules/feature-actions.ts';

defineProps<{
    actions: FeatureAction[];
    size: number;
}>();
</script>

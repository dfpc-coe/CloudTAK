<template>
    <TablerIconButton
        :title='title'
        @click='emit("click")'
    >
        <IconPlus
            :size='20'
            stroke='1'
        />
    </TablerIconButton>
</template>

<script setup lang="ts">
import { TablerIconButton } from '@tak-ps/vue-tabler';
import { IconPlus } from '@tabler/icons-vue';

withDefaults(defineProps<{
    title?: string;
}>(), {
    title: 'Add',
});

const emit = defineEmits<{
    (e: 'click'): void;
}>();
</script>

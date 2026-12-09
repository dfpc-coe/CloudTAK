<template>
    <div class='config-remove d-flex align-items-center flex-shrink-0'>
        <TablerIconButton
            :title='title'
            @click='emit("click")'
        >
            <IconTrash
                :size='20'
                color='rgb(var(--tblr-danger-rgb))'
                stroke='1'
            />
        </TablerIconButton>
    </div>
</template>

<script setup lang="ts">
import { TablerIconButton } from '@tak-ps/vue-tabler';
import { IconTrash } from '@tabler/icons-vue';

withDefaults(defineProps<{
    title?: string;
}>(), {
    title: 'Remove',
});

const emit = defineEmits<{
    (e: 'click'): void;
}>();
</script>

<style scoped>
.config-remove {
    height: 2.25rem;
}
</style>

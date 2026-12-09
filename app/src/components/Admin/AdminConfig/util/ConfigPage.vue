<template>
    <div>
        <Teleport
            v-if='editable'
            defer
            to='#admin-config-actions'
        >
            <TablerIconButton
                v-if='!edit'
                title='Edit'
                @click.stop='edit = true'
            >
                <IconPencil
                    :size='32'
                    stroke='1'
                />
            </TablerIconButton>
            <div
                v-else
                class='d-flex gap-1'
            >
                <TablerIconButton
                    color='rgba(var(--tblr-primary-rgb), 0.14)'
                    title='Save'
                    @click.stop='emit("save")'
                >
                    <IconDeviceFloppy
                        :size='32'
                        color='rgb(var(--tblr-primary-rgb))'
                        stroke='1'
                    />
                </TablerIconButton>
                <TablerIconButton
                    title='Cancel'
                    @click.stop='cancel'
                >
                    <IconX
                        :size='32'
                        stroke='1'
                    />
                </TablerIconButton>
            </div>
        </Teleport>
        <div class='py-2 px-2'>
            <TablerLoading v-if='loading' />
            <template v-else>
                <TablerAlert
                    v-if='err'
                    :err='err'
                />
                <slot />
            </template>
        </div>
    </div>
</template>

<script setup lang="ts">
import {
    TablerLoading,
    TablerIconButton,
    TablerAlert,
} from '@tak-ps/vue-tabler';
import {
    IconPencil,
    IconDeviceFloppy,
    IconX,
} from '@tabler/icons-vue';

withDefaults(defineProps<{
    loading?: boolean;
    err?: Error | null;
    editable?: boolean;
}>(), {
    loading: false,
    err: null,
    editable: true,
});

const edit = defineModel<boolean>('edit', { default: false });

const emit = defineEmits<{
    (e: 'save'): void;
    (e: 'cancel'): void;
}>();

function cancel(): void {
    edit.value = false;
    emit('cancel');
}
</script>

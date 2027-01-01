<template>
    <button
        type='button'
        class='breadcrumb-row cloudtak-hover w-100 d-flex align-items-center rounded border px-2 py-2 text-start'
        title='Open Breadcrumb Trail'
        @click='open'
    >
        <IconRoute
            :size='32'
            stroke='1'
            class='flex-shrink-0'
        />

        <div
            class='flex-grow-1 mx-2'
            style='min-width: 0;'
        >
            <div
                class='text-truncate'
                v-text='callsign'
            />
            <div class='text-secondary small text-truncate'>
                From Breadcrumb Trail
            </div>
        </div>

        <IconChevronRight
            :size='18'
            stroke='1.5'
            class='flex-shrink-0'
        />
    </button>
</template>

<script setup lang='ts'>
import { useRouter } from 'vue-router';
import { IconChevronRight, IconRoute } from '@tabler/icons-vue';

const props = defineProps<{
    /** UID of the CoT whose trail the viewed point belongs to */
    uid: string;
    callsign: string;
}>();

const router = useRouter();

function open(): void {
    void router.push({ path: '/menu/history', query: { trail: props.uid } });
}
</script>

<style scoped>
.breadcrumb-row {
    background: transparent;
    color: inherit;
    cursor: pointer;
    transition: background-color 0.15s ease, border-color 0.15s ease;
}

.breadcrumb-row:hover,
.breadcrumb-row:focus-visible {
    border-color: var(--cloudtak-hover-border) !important;
    background: var(--cloudtak-hover-bg);
}
</style>

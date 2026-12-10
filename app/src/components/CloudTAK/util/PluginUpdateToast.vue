<template>
    <teleport to='body'>
        <div
            v-if='offered.length'
            class='plugin-update-toast cloudtak-panel position-fixed overflow-hidden'
            :style='`
                bottom: ${mapStore.toastOffset.y}px;
                right: ${mapStore.toastOffset.x}px;
            `'
            role='status'
            aria-live='polite'
            aria-atomic='true'
        >
            <div class='d-flex align-items-center gap-2 px-2 py-2'>
                <div class='plugin-update-toast-icon d-flex align-items-center justify-content-center rounded-circle flex-shrink-0'>
                    <IconPuzzle
                        :size='24'
                        stroke='1'
                    />
                </div>
                <div
                    class='flex-grow-1'
                    style='min-width: 0;'
                >
                    <div
                        class='fw-bold text-truncate'
                        v-text='title'
                    />
                    <div
                        class='text-secondary small'
                        v-text='body'
                    />
                    <div
                        v-if='error'
                        class='text-danger small'
                        v-text='error'
                    />
                </div>
            </div>
            <div class='d-flex justify-content-end gap-2 px-2 pb-2'>
                <button
                    v-if='!required'
                    class='btn btn-sm'
                    :disabled='busy'
                    @click='later'
                >
                    Later
                </button>
                <button
                    class='btn btn-sm btn-primary'
                    :disabled='busy'
                    @click='apply'
                >
                    Update now
                </button>
            </div>
        </div>
    </teleport>
</template>

<script setup lang='ts'>
import { ref, computed } from 'vue';
import { IconPuzzle } from '@tabler/icons-vue';
import { pluginUpdates, applyPluginUpdates } from '../../../plugin-loader.ts';
import { useMapStore } from '../../../stores/map.ts';

const LATER_KEY = 'cloudtak::plugin-update-later';

const mapStore = useMapStore();

const busy = ref(false);
const error = ref('');
const postponed = ref(new Set<string>(readPostponed()));

const offered = computed(() => {
    return Array.from(pluginUpdates.values()).filter((update) => {
        if (update.blocked) return false;
        return update.required || !postponed.value.has(String(update.plugin.sha256));
    });
});

const required = computed(() => offered.value.some((update) => update.required));

const title = computed(() => {
    if (offered.value.length === 1) return `${offered.value[0].plugin.name} was updated`;
    return `${offered.value.length} plugins were updated`;
});

const body = computed(() => {
    const action = required.value
        ? 'CloudTAK has to restart to keep using'
        : 'Restart CloudTAK to use the new version of';

    if (offered.value.length === 1) return `${action} it`;
    return `${action} ${offered.value.map((update) => update.plugin.name).join(', ')}`;
});

function readPostponed(): string[] {
    try {
        const stored: unknown = JSON.parse(sessionStorage.getItem(LATER_KEY) || '[]');
        return Array.isArray(stored) ? stored.map(String) : [];
    } catch {
        return [];
    }
}

function later() {
    for (const update of offered.value) {
        postponed.value.add(String(update.plugin.sha256));
    }

    error.value = '';

    try {
        sessionStorage.setItem(LATER_KEY, JSON.stringify(Array.from(postponed.value)));
    } catch {
        // Postponed for as long as this page lives
    }
}

async function apply() {
    busy.value = true;
    error.value = '';

    try {
        await applyPluginUpdates();
    } catch (err) {
        error.value = err instanceof Error ? err.message : String(err);
        busy.value = false;
    }
}
</script>

<style scoped>
.plugin-update-toast {
    z-index: 1090;
    width: min(340px, calc(100vw - 16px));
}

.plugin-update-toast-icon {
    width: 40px;
    height: 40px;
    background-color: var(--cloudtak-inset-bg);
    border: 1px solid var(--cloudtak-inset-border);
}
</style>

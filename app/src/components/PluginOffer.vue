<template>
    <div
        v-if='pluginOffers.size'
        class='d-flex align-items-center justify-content-center flex-wrap gap-2 px-3 pb-2'
        style='background: rgba(20,20,20,0.88); backdrop-filter: blur(6px); padding-top: calc(0.5rem + var(--status-bar-height, 0px));'
    >
        <IconPuzzle
            size='16'
            class='text-info flex-shrink-0'
        />
        <span class='text-white small'>
            Your administrator recommends <span v-text='label' />.
            Plugins are stored on this device and run with full access to CloudTAK
        </span>
        <button
            class='btn btn-sm btn-info py-0'
            :disabled='busy'
            @click='answer(acceptPluginOffers)'
        >
            Enable
        </button>
        <button
            class='btn btn-sm btn-outline-light py-0'
            :disabled='busy'
            @click='answer(declinePluginOffers)'
        >
            Not Now
        </button>
    </div>
</template>

<script setup lang='ts'>
import { ref, computed } from 'vue';
import { IconPuzzle } from '@tabler/icons-vue';
import { pluginOffers, acceptPluginOffers, declinePluginOffers } from '../plugin-loader.ts';

const busy = ref(false);

const label = computed(() => {
    const names = Array.from(pluginOffers.values(), (plugin) => plugin.name).sort((a, b) => a.localeCompare(b));

    return `the ${names.length === 1 ? 'plugin' : 'plugins'} ${new Intl.ListFormat('en').format(names)}`;
});

async function answer(action: () => Promise<void>) {
    busy.value = true;

    try {
        await action();
    } catch (err) {
        console.error('Failed to answer plugin offer', err);
    } finally {
        busy.value = false;
    }
}
</script>

<template>
    <MenuTemplate name='Query Mode'>
        <template #buttons>
            <FeatureActionButtons
                :actions='actions'
                :size='32'
            />
            <TablerIconButton
                title='Refresh'
                @click='refreshKey++'
            >
                <IconRefresh
                    :size='32'
                    stroke='1'
                />
            </TablerIconButton>
        </template>

        <Coordinate
            v-if='coords'
            :model-value='coords'
            :truncate='6'
            label-position='top'
            class='mx-2 py-2'
        />

        <template v-if='coords && coords.length >= 2'>
            <div class='px-2 py-2'>
                <button
                    class='btn btn-success w-100'
                    @click='openCreateEvent'
                >
                    Create Event
                </button>
            </div>

            <QueryReverse
                :key='`reverse-${refreshKey}`'
                :longitude='coords[0]'
                :latitude='coords[1]'
                class='py-2'
                @reverse='reverse = $event'
            />

            <component
                :is='panel.component'
                v-for='panel in queryPanels.items.value'
                :key='`${panel.key}-${refreshKey}`'
                :longitude='coords[0]'
                :latitude='coords[1]'
                class='py-2'
            />
        </template>
    </MenuTemplate>
</template>

<script setup lang='ts'>
import { ref, watch, computed } from 'vue';
import { useRoute } from 'vue-router';
import { useFloatStore } from '../../stores/float.ts';
import { useFeatureActions } from '../../stores/modules/feature-actions.ts';
import { queryPanels } from '../../stores/modules/query-panels.ts';
import type { SearchReverseReverse } from '../../types.ts';
import { IconRefresh } from '@tabler/icons-vue';
import QueryReverse from './Reverse.vue';
import {
    TablerIconButton
} from '@tak-ps/vue-tabler';
import Coordinate from '../../components/CloudTAK/util/Coordinate.vue';
import MenuTemplate from '../../components/CloudTAK/util/MenuTemplate.vue';
import FeatureActionButtons from '../../components/CloudTAK/util/FeatureActionButtons.vue';
import CreateCoreEntity from '../../components/CloudTAK/util/CreateCoreEntity.vue';

const route = useRoute();
const floatStore = useFloatStore();

const refreshKey = ref(0);
const reverse = ref<SearchReverseReverse['reverse']>(null);

const coords = computed<number[] | undefined>(() => {
    return route.params.coords
        ? String(route.params.coords).split(',').map(c => Number(c))
        : undefined
});

watch(coords, () => {
    reverse.value = null;
    refreshKey.value++;
});

function openCreateEvent(): void {
    if (!coords.value || coords.value.length < 2) return;

    const uid = 'create-event';
    if (floatStore.panes.has(uid)) return;

    floatStore.add({
        uid,
        name: 'Create Event',
        component: CreateCoreEntity,
        config: {
            coordinates: coords.value,
            location: reverse.value ? reverse.value.LongLabel : '',
        },
        height: 640,
        width: 600,
    });
}

const actions = useFeatureActions('toolbar', () => {
    if (!coords.value || coords.value.length < 2) return undefined;

    return {
        kind: 'point',
        name: reverse.value ? reverse.value.LongLabel : undefined,
        coordinates: [coords.value[0], coords.value[1]]
    };
});
</script>

<template>
    <div class='row g-2'>
        <div class='col-12'>
            <TablerInput
                v-model='filter'
                icon='search'
                placeholder='Filter basemap types'
            />
        </div>

        <div
            v-for='option in filteredOptions'
            :key='option.id'
            class='col-12 col-md-6 col-xl-4'
        >
            <StandardItem
                class='h-100 d-flex align-items-center gap-3 px-3 py-3'
                :class='modelValue === option.id ? "bg-blue" : ""'
                @click='select(option.id)'
            >
                <div class='d-flex align-items-center justify-content-center rounded-circle bg-black bg-opacity-25 p-2'>
                    <component
                        :is='option.icon'
                        :size='28'
                        stroke='1.5'
                    />
                </div>

                <div>
                    <div class='fw-semibold d-flex align-items-center gap-2'>
                        {{ option.label }}
                        <TablerBadge
                            v-if='option.beta'
                            class='rounded-pill small'
                            background-color='rgba(255, 171, 0, 0.15)'
                            border-color='rgba(255, 171, 0, 0.35)'
                            text-color='#c98500'
                        >
                            Beta
                        </TablerBadge>
                    </div>
                    <div class='small text-white-50'>
                        {{ option.description }}
                    </div>
                </div>
            </StandardItem>
        </div>
    </div>
</template>

<script setup lang='ts'>
import { computed, ref } from 'vue';
import StandardItem from '../../components/CloudTAK/util/StandardItem.vue';
import { BasemapTypeConfig } from './types.ts';
import type { BasemapSourceType } from './types.ts';
import {
    TablerBadge,
    TablerInput,
} from '@tak-ps/vue-tabler';

const props = withDefaults(defineProps<{
    modelValue?: BasemapSourceType | null;
    isSystemAdmin?: boolean;
}>(), {
    modelValue: null,
    isSystemAdmin: false,
});

const emit = defineEmits<{
    'update:modelValue': [value: BasemapSourceType];
    select: [value: BasemapSourceType];
}>();

const filter = ref('');

const options = computed(() => {
    return (Object.keys(BasemapTypeConfig) as BasemapSourceType[])
        .filter((id) => id !== 'hosted' || props.isSystemAdmin)
        .map((id) => ({
            id,
            label: BasemapTypeConfig[id].label,
            description: BasemapTypeConfig[id].description,
            icon: BasemapTypeConfig[id].icon,
            beta: BasemapTypeConfig[id].beta ?? false,
        }));
});

const filteredOptions = computed(() => {
    if (!filter.value) return options.value;

    const search = filter.value.toLowerCase();

    return options.value.filter((option) => {
        return option.label.toLowerCase().includes(search)
            || option.description.toLowerCase().includes(search);
    });
});

function select(value: BasemapSourceType): void {
    emit('update:modelValue', value);
    emit('select', value);
}
</script>

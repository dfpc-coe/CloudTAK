<template>
    <PropertyMeasureRow
        :label='label'
        :model-value='inMode'
        :unit='mode'
        :units='isHae ? MSL_UNITS : UNITS'
        @update:unit='mode = $event'
    />
</template>

<script setup lang='ts'>
import { ref, computed, watch, onMounted, type PropType } from 'vue';
import PropertyMeasureRow from '../util/PropertyMeasureRow.vue';
import type { UnitOption } from '../util/UnitSwitcher.vue';
import { haeToMsl } from '@tak-ps/node-cot/geoid';
import ProfileConfig from '../../../base/profile.ts';

const UNITS: Array<UnitOption> = [
    { value: 'feet', label: 'ft', title: 'Feet' },
    { value: 'meter', label: 'm', title: 'Meters' },
];

const MSL_UNITS: Array<UnitOption> = [
    { value: 'feet', label: 'ft MSL', title: 'Feet Above Mean Sea Level (EGM96)' },
    { value: 'meter', label: 'm MSL', title: 'Meters Above Mean Sea Level (EGM96)' },
];

const props = defineProps({
    label: {
        type: String,
        default: 'Elevation'
    },
    elevation: {
        type: Number,
        required: true
    },
    unit: {
        type: String,
        default: 'feet'
    },
    /** Longitude & Latitude of an elevation that is an HAE, which is then shown as MSL */
    coordinates: {
        type: Array as PropType<Array<number>>,
        default: undefined
    }
})

const mode = ref(props.unit);

onMounted(async () => {
    const displayElevation = await ProfileConfig.get('display_elevation');
    if (displayElevation?.value) mode.value = displayElevation.value;
});

watch(mode, async (val) => {
    const config = new ProfileConfig('display_elevation', val as 'feet' | 'meter');
    await config.commit(val as 'feet' | 'meter');
});

const UNKNOWN_ALTITUDE = 9999999;

const isHae = computed(() => {
    return !!props.coordinates
        && Number.isFinite(props.coordinates[0])
        && Number.isFinite(props.coordinates[1]);
});

const meters = computed(() => {
    if (isHae.value) {
        return haeToMsl(props.coordinates![0], props.coordinates![1], props.elevation);
    }

    return props.elevation;
});

const inMode = computed(() => {
    if (!Number.isFinite(props.elevation) || props.elevation === UNKNOWN_ALTITUDE) {
        return '--';
    } else if (mode.value === 'feet') {
        return Math.round(meters.value * 3.28084 * 100) / 100;
    } else if (mode.value === 'meter') {
        return Math.round(meters.value * 100) / 100;
    } else {
        return 'UNKNOWN';
    }
})
</script>

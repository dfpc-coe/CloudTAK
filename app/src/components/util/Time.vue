<template>
    <time
        :datetime='iso'
        :title='title'
        v-text='text'
    />
</template>
<script setup lang='ts'>
/**
 * A moment as text, in the time zone and on the clock the settings say (see `src/time.ts`). The tooltip has the
 * full time and the same moment in UTC.
 */
import { computed } from 'vue';
import { formatTime, formatTimeTitle } from '../../time.ts';
import type { TimeInput, TimeStyle } from '../../time.ts';
import { useTimeSettings } from '../../utils/time-settings.ts';

const props = withDefaults(defineProps<{
    date: TimeInput;
    /** How the time looks: `full`, `short`, `relative` or `iso` (see `src/time.ts`) */
    format?: TimeStyle;
}>(), {
    format: 'full',
});

const settings = useTimeSettings();

const options = computed(() => ({ style: props.format, timeZone: settings.timeZone.value, clock: settings.clock.value }));
const text = computed(() => formatTime(props.date, options.value));
const title = computed(() => formatTimeTitle(props.date, options.value));
const iso = computed(() => {
    const date = props.date instanceof Date ? props.date : new Date(props.date);
    return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
});
</script>

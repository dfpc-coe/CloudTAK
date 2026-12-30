<template>
    <svg
        v-if='props.team'
        :width='props.size ? props.size : 32'
        :height='props.size ? props.size : 32'
        viewBox='0 0 24 24'
        role='img'
        :aria-label='props.label ? `${props.team} ${props.label}` : props.team'
    >
        <circle
            cx='12'
            cy='12'
            r='10'
            :fill='teamColor ?? "currentColor"'
        />
        <path
            v-if='props.label === "+"'
            d='M10 5.5h4V10h4.5v4H14v4.5h-4V14H5.5v-4H10z'
            :fill='textColor'
        />
        <text
            v-else-if='props.label'
            x='12'
            y='12'
            dy='0.36em'
            text-anchor='middle'
            font-weight='700'
            :font-size='fontSize'
            :textLength='labelLength > 2 ? 17 : undefined'
            :lengthAdjust='labelLength > 2 ? "spacingAndGlyphs" : undefined'
            :fill='textColor'
            v-text='props.label'
        />
    </svg>
    <IconUserQuestion
        v-else
        :size='props.size ? props.size : 32'
        stroke='1'
    />
</template>

<script setup lang='ts'>
import { computed } from 'vue';
import { TEAM_COLORS, textColorFor } from '../../../utils/team-colors.ts';
import {
    IconUserQuestion,
} from '@tabler/icons-vue';

const props = defineProps<{
    team?: string,
    size?: number,
    /** Role letters, see roleLabel() */
    label?: string
}>();

const teamColor = computed(() => {
    if (!props.team) return undefined;

    return TEAM_COLORS[props.team];
});

const textColor = computed(() => textColorFor(teamColor.value ?? '#FFFFFF'));
const labelLength = computed(() => Array.from(props.label ?? '').length);
const fontSize = computed(() => {
    if (labelLength.value === 1) return 14;
    return labelLength.value === 2 ? 11 : 9;
});
</script>

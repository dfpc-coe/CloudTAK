<template>
    <span
        v-if='badge'
        class='own-team-badge flex-shrink-0'
        role='img'
        :aria-label='badge.title'
        :title='badge.title'
        :style='{ backgroundColor: badge.fill, borderColor: badge.stroke }'
        data-test='own-team'
    />
</template>

<script setup lang='ts'>
/**
 * Your own team colour, drawn as your dot looks to others. Your own position on the map is a
 * light blue arrow, which does not carry it
 */
import { computed, onBeforeUnmount, ref } from 'vue';
import { db, liveQuery } from '../../../database.ts';
import { TEAM_COLORS, strokeColorFor } from '../../../utils/team-colors.ts';

const own = ref<{ group?: string; role?: string }>({});

// Follows the profile as it is stored on the device, so a change of team or role shows at once
const subscription = liveQuery(() => db.profile.bulkGet(['tak_group', 'tak_role']))
    .subscribe(([group, role]) => {
        const text = (entry?: { value: unknown }): string | undefined => typeof entry?.value === 'string' && entry.value ? entry.value : undefined;
        own.value = { group: text(group), role: text(role) };
    });

onBeforeUnmount(() => subscription.unsubscribe());

const badge = computed(() => {
    const { group, role } = own.value;
    if (!group) return null;

    const fill = TEAM_COLORS[group] ?? '#ffffff';

    return {
        title: `${role ?? 'Team Member'}, ${group} team`,
        fill,
        stroke: strokeColorFor(fill)
    };
});
</script>

<style scoped>
.own-team-badge {
    display: inline-block;
    width: 16px;
    height: 16px;
    border: 1.5px solid;
    border-radius: 50%;
}
</style>

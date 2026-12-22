<template>
    <svg
        ref='root'
        class='radial-ring'
        :viewBox='`${-ARC.outer} ${-ARC.outer} ${ARC.outer * 2} ${ARC.outer * 2}`'
        :width='ARC.outer * 2'
        :height='ARC.outer * 2'
        role='menu'
        aria-label='Map actions'
        :style='{ transform: `translate(${offset.x}px, ${offset.y}px)` }'
        @contextmenu.prevent
        @keydown='onKeydown'
        @keyup.esc='onEscape'
    >
        <g
            :key='nested ? openId : "root"'
            class='radial-ring-group'
        >
            <g
                v-for='wedge in ring'
                :key='wedge.item.id'
                class='radial-ring-item'
                :class='{
                    "radial-ring-item--active": wedge.item.id === openId,
                    "radial-ring-item--danger": wedge.item.danger
                }'
                role='menuitem'
                tabindex='0'
                :data-id='wedge.item.id'
                :aria-label='wedge.item.label'
                :aria-haspopup='wedge.item.items ? "menu" : undefined'
                :aria-expanded='wedge.item.items ? wedge.item.id === openId : undefined'
                @click='select(wedge.item)'
            >
                <path
                    class='radial-ring-surface'
                    :d='wedge.path'
                />
                <path
                    class='radial-ring-wash'
                    :d='wedge.path'
                />
                <component
                    :is='wedge.item.icon'
                    :x='wedge.center.x - 11'
                    :y='wedge.center.y - 21'
                    :size='22'
                    stroke='2'
                    aria-hidden='true'
                />
                <text
                    :x='wedge.center.x'
                    :y='wedge.center.y + 16'
                >{{ wedge.item.label }}</text>
            </g>
        </g>

        <g
            v-if='arc.length'
            :key='openId'
            class='radial-ring-group radial-ring-arc'
            role='menu'
            :aria-label='open?.label'
        >
            <g
                v-for='wedge in arc'
                :key='wedge.item.id'
                class='radial-ring-item'
                :class='{ "radial-ring-item--danger": wedge.item.danger }'
                role='menuitem'
                tabindex='0'
                :data-id='wedge.item.id'
                :aria-label='wedge.item.label'
                @click='select(wedge.item)'
            >
                <path
                    class='radial-ring-surface'
                    :d='wedge.path'
                />
                <path
                    class='radial-ring-wash'
                    :d='wedge.path'
                />
                <component
                    :is='wedge.item.icon'
                    :x='wedge.center.x - 9'
                    :y='wedge.center.y - 18'
                    :size='18'
                    stroke='2'
                    aria-hidden='true'
                />
                <text
                    :x='wedge.center.x'
                    :y='wedge.center.y + 13'
                >{{ wedge.item.label }}</text>
            </g>
        </g>
    </svg>
</template>

<script setup lang='ts'>
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue';
import type { Component } from 'vue';
import { IconArrowLeft } from '@tabler/icons-vue';
import {
    ARC,
    arcSectors,
    ringSectors,
    sectorBounds,
    sectorCenter,
    sectorPath,
} from './geometry.ts';
import type { Bounds, Point, Sector } from './geometry.ts';

export interface RadialMenuItem {
    id: string;
    label: string;
    icon: Component;
    danger?: boolean;
    items?: RadialMenuItem[];
}

const props = withDefaults(defineProps<{
    items: RadialMenuItem[];
    offset?: Point;
    /** Replace the ring with nested items rather than fanning them out beside it */
    compact?: boolean;
}>(), {
    offset: () => ({ x: 0, y: 0 })
});

const emit = defineEmits<{
    select: [id: string];
    bounds: [bounds: Bounds];
}>();

const BACK: RadialMenuItem = { id: 'back', label: 'Back', icon: IconArrowLeft };

const root = useTemplateRef<SVGSVGElement>('root');
const openId = ref<string>();

const open = computed(() => props.items.find((item) => item.id === openId.value));
const nested = computed(() => props.compact ? open.value?.items : undefined);
const ringItems = computed(() => nested.value ? [BACK, ...nested.value] : props.items);
const ringShape = computed(() => ringSectors(ringItems.value.length));

const arcShape = computed(() => {
    if (nested.value || !open.value?.items) return [];
    return arcSectors(ringShape.value[props.items.indexOf(open.value)], open.value.items.length);
});

const ring = computed(() => wedges(ringItems.value, ringShape.value));
const arc = computed(() => wedges(arcShape.value.length ? open.value?.items || [] : [], arcShape.value));

watch([ringShape, arcShape], () => {
    emit('bounds', sectorBounds([...ringShape.value, ...arcShape.value]));
}, { immediate: true });

// Focusing without preventScroll can scroll the map container when the menu is near its edge
function focus() {
    focusItem(ringItems.value[0]?.id);
}

defineExpose({ focus });

function wedges(items: RadialMenuItem[], sectors: Sector[]) {
    return items.map((item, i) => ({
        item,
        path: sectorPath(sectors[i]),
        center: sectorCenter(sectors[i])
    }));
}

function focusItem(id?: string) {
    root.value?.querySelector<SVGGElement>(`[data-id="${id}"]`)?.focus({ preventScroll: true });
}

async function closeNested() {
    const id = openId.value;
    openId.value = undefined;
    await nextTick();
    focusItem(id);
}

async function select(item: RadialMenuItem) {
    if (item === BACK || (item.items && item.id === openId.value)) {
        await closeNested();
    } else if (item.items) {
        openId.value = item.id;
        await nextTick();
        // Swapping the ring removes the focused item
        if (nested.value) focusItem(nested.value[0].id);
    } else {
        emit('select', item.id);
    }
}

async function onKeydown(event: KeyboardEvent) {
    const current = (event.target as Element).closest<SVGGElement>('.radial-ring-item');
    if (!current) return;

    if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        current.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await nextTick();
        if (current.getAttribute('aria-expanded') === 'true' && arc.value.length) {
            focusItem(arc.value[0].item.id);
        }
        return;
    }

    const step = ['ArrowRight', 'ArrowDown'].includes(event.key) ? 1
        : ['ArrowLeft', 'ArrowUp'].includes(event.key) ? -1
        : 0;
    if (!step) return;

    event.preventDefault();
    const siblings = Array.from(current.parentElement!.querySelectorAll<SVGGElement>('.radial-ring-item'));
    siblings[(siblings.indexOf(current) + step + siblings.length) % siblings.length].focus({ preventScroll: true });
}

function onEscape(event: KeyboardEvent) {
    if (!openId.value) return;

    // The map closes the whole menu on Escape
    event.stopPropagation();
    void closeNested();
}
</script>

<style scoped>
.radial-ring {
    display: block;
    overflow: visible;
    pointer-events: none;
    filter: drop-shadow(0 1px 4px rgba(0, 0, 0, 0.35));
    transition: transform 0.15s ease-out;
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
}

.radial-ring-group {
    animation: radial-ring-in 0.15s ease-out;
}

.radial-ring-item {
    color: var(--cloudtak-surface-color);
    cursor: pointer;
    outline: none;
    pointer-events: auto;
    -webkit-tap-highlight-color: transparent;
}

.radial-ring-item > path {
    fill-rule: evenodd;
}

.radial-ring-surface {
    fill: var(--cloudtak-surface-bg);
}

.radial-ring-wash {
    fill: transparent;
    stroke: var(--cloudtak-surface-border);
    stroke-width: 1;
    transition: fill 0.15s ease;
}

.radial-ring-item > text {
    fill: currentColor;
    font-size: 12px;
    font-weight: 600;
    text-anchor: middle;
}

.radial-ring-arc .radial-ring-item > text {
    font-size: 11px;
}

.radial-ring-item--danger {
    color: var(--tblr-danger);
}

@media (hover: hover) {
    .radial-ring-item:hover > .radial-ring-wash {
        fill: var(--cloudtak-hover-bg);
    }
}

.radial-ring-item:active > .radial-ring-wash {
    fill: var(--cloudtak-hover-bg);
}

.radial-ring-item.radial-ring-item--active {
    color: var(--cloudtak-active-color);
}

.radial-ring-item.radial-ring-item--active > .radial-ring-wash {
    fill: var(--cloudtak-active-bg);
}

.radial-ring-item:focus-visible > .radial-ring-wash {
    stroke: currentColor;
    stroke-width: 2;
}

@keyframes radial-ring-in {
    from {
        opacity: 0;
        transform: scale(0.85);
    }
}

@media (prefers-reduced-motion: reduce) {
    .radial-ring {
        transition: none;
    }

    .radial-ring-group {
        animation: none;
    }
}
</style>

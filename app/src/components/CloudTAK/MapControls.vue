<template>
    <div
        v-if='groups.length'
        class='position-absolute cloudtak-left-controls'
    >
        <div
            v-for='group in groups'
            :key='group.key'
            class='cloudtak-ctrl-group cloudtak-panel'
            :data-group='group.key'
        >
            <div
                v-for='control in group.controls'
                :key='control.key'
                role='button'
                tabindex='0'
                class='cloudtak-ctrl-btn'
                :data-control='control.key'
                :title='control.title'
                :aria-label='control.badge ? `${control.title} - ${control.badge.label}` : control.title'
                @click='click(control)'
                @keydown.enter.prevent='click(control)'
                @keydown.space.prevent='click(control)'
            >
                <component
                    :is='control.icon'
                    :size='24'
                    stroke='2'
                    :color='control.color'
                />
                <div
                    v-if='control.label'
                    class='text-center cloudtak-ctrl-label'
                    v-text='control.label'
                />
                <span
                    v-if='control.badge'
                    class='cloudtak-ctrl-badge'
                    :class='{ "cloudtak-ctrl-badge--text": control.badge.text }'
                    :style='control.badge.color ? { backgroundColor: control.badge.color } : undefined'
                    :title='control.badge.label'
                    v-text='control.badge.text'
                />
            </div>
        </div>
    </div>
</template>

<script setup lang='ts'>
import { computed } from 'vue';
import { useMapStore } from '../../stores/map.ts';
import type { Control } from '../../stores/modules/controls.ts';

const mapStore = useMapStore();

const groups = computed(() => mapStore.controls.groups.value);

async function click(control: Control): Promise<void> {
    try {
        await control.onClick();
    } catch (err) {
        console.error(`Map control '${control.key}' failed`, err);
    }
}
</script>

<style>
/* Padded so the panel shadows are not clipped by the scroll container */
.cloudtak-left-controls {
    top: calc(68px + var(--status-bar-height, 0px));
    left: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 8px;
    max-height: calc(
        100dvh - 68px - var(--status-bar-height, 0px)
        - var(--map-gps-panel-size, 84px) - var(--map-gps-chip-size, 0px) - 16px - var(--map-bottom-inset, 0px)
    );
    overflow-y: auto;
    scrollbar-width: none;
}

.cloudtak-left-controls::-webkit-scrollbar {
    display: none;
}

/*
 * Drops the left controls below the navigation banner once it wraps to its own
 * row on small screens - `.cloudtak-navigating` itself is styled in style.scss
 * because it is rendered by `plugins/routes/Navigating.vue`.
 */
@media (max-width: 767.98px) {
    .cloudtak-left-controls--nav {
        top: calc(126px + var(--status-bar-height, 0px));
        max-height: calc(
            100dvh - 126px - var(--status-bar-height, 0px)
            - var(--map-gps-panel-size, 84px) - var(--map-gps-chip-size, 0px) - 16px - var(--map-bottom-inset, 0px)
        );
    }
}

.cloudtak-ctrl-group {
    display: flex;
    flex-direction: column;
    flex-shrink: 0;
    width: 40px;
    overflow: hidden;
}

.cloudtak-ctrl-btn {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    width: 100%;
    padding: 7px 0;
    cursor: pointer;
    color: inherit;
    transition: background-color 0.15s ease;
}

.cloudtak-ctrl-btn:focus-visible {
    outline: none;
}

.cloudtak-ctrl-btn:not(:first-child) {
    border-top: 1px solid var(--tblr-border-color);
}

html[data-bs-theme='dark'] .cloudtak-ctrl-btn:hover,
html[data-bs-theme='dark'] .cloudtak-ctrl-btn:focus-visible,
html[data-bs-theme='dark'] .cloudtak-ctrl-btn:focus-within {
    background-color: rgba(255, 255, 255, 0.12);
}

html[data-bs-theme='light'] .cloudtak-ctrl-btn:hover,
html[data-bs-theme='light'] .cloudtak-ctrl-btn:focus-visible,
html[data-bs-theme='light'] .cloudtak-ctrl-btn:focus-within {
    background-color: rgba(0, 0, 0, 0.06);
}

.cloudtak-ctrl-label {
    font-size: 11px;
    line-height: 1;
    margin-top: 2px;
}

.cloudtak-ctrl-badge {
    position: absolute;
    top: 4px;
    right: 4px;
    width: 9px;
    height: 9px;
    border-radius: 9px;
    border: 1px solid var(--cloudtak-panel-bg, transparent);
    background-color: var(--tblr-red, #d63939);
    pointer-events: none;
}

.cloudtak-ctrl-badge--text {
    top: 2px;
    right: 2px;
    width: auto;
    min-width: 14px;
    height: 14px;
    padding: 0 3px;
    font-size: 9px;
    font-weight: 600;
    line-height: 12px;
    text-align: center;
    color: #fff;
}
</style>

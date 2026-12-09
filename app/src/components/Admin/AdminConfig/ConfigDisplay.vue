<template>
    <ConfigPage
        v-model:edit='edit'
        :loading='loading'
        :err='err'
        @save='save'
        @cancel='fetch'
    >
        <ConfigGroup
            label='New User Defaults'
            description='Default display settings for new users. Existing users are not affected.'
        >
            <ConfigField
                v-for='key in displayKeys'
                :key='key'
                v-model='config[key]'
                :edit='edit'
                :icon='icons[key]'
                :title='labelForKey(key)'
                :options='displayOptions[key]'
                inline
                width='12rem'
            />
        </ConfigGroup>
    </ConfigPage>
</template>

<script setup lang="ts">
import { ref, onMounted } from 'vue';
import type { Component } from 'vue';
import { server } from '../../../std.ts';
import type { paths } from '@cloudtak/api-types';
import {
    IconClockX,
    IconRuler2,
    IconMountain,
    IconShape,
    IconGauge,
    IconWorld,
    IconZoomIn,
    IconSunMoon,
    IconMapPin,
    IconTextSize,
    IconRotate,
    IconRadioactive,
} from '@tabler/icons-vue';
import ConfigPage from './util/ConfigPage.vue';
import ConfigGroup from './util/ConfigGroup.vue';
import ConfigField from './util/ConfigField.vue';

type DisplayKey = 'stale' | 'distance' | 'elevation' | 'area' | 'speed' | 'projection' | 'zoom' | 'style' | 'coordinate' | 'text' | 'icon_rotation' | 'radiation_dose';
type DisplayConfigKey = `display::${DisplayKey}`;
type DisplayResponse = paths['/api/config/display']['get']['responses']['200']['content']['application/json'];
type DisplayConfig = {
    [K in DisplayConfigKey]: DisplayResponse[K extends `display::${infer S extends DisplayKey}` ? S : never]['value'];
};
type DisplayOptions = {
    [K in DisplayConfigKey]: DisplayResponse[K extends `display::${infer S extends DisplayKey}` ? S : never]['options'];
};

const displayKeys: DisplayConfigKey[] = [
    'display::stale',
    'display::distance',
    'display::elevation',
    'display::area',
    'display::speed',
    'display::projection',
    'display::zoom',
    'display::style',
    'display::coordinate',
    'display::text',
    'display::icon_rotation',
    'display::radiation_dose',
];

const icons: Record<DisplayConfigKey, Component> = {
    'display::stale': IconClockX,
    'display::distance': IconRuler2,
    'display::elevation': IconMountain,
    'display::area': IconShape,
    'display::speed': IconGauge,
    'display::projection': IconWorld,
    'display::zoom': IconZoomIn,
    'display::style': IconSunMoon,
    'display::coordinate': IconMapPin,
    'display::text': IconTextSize,
    'display::icon_rotation': IconRotate,
    'display::radiation_dose': IconRadioactive,
};

function createDisplayConfig(): DisplayConfig {
    return {
        'display::stale': '10 Minutes',
        'display::distance': 'mile',
        'display::elevation': 'feet',
        'display::area': 'acre',
        'display::speed': 'mi/h',
        'display::projection': 'globe',
        'display::zoom': 'conditional',
        'display::style': 'System Default',
        'display::coordinate': 'dd',
        'display::text': 'Medium',
        'display::icon_rotation': true,
        'display::radiation_dose': 'sieverts',
    };
}

function createDisplayOptions(): DisplayOptions {
    return {
        'display::stale': [],
        'display::distance': [],
        'display::elevation': [],
        'display::area': [],
        'display::speed': [],
        'display::projection': [],
        'display::zoom': [],
        'display::style': [],
        'display::coordinate': [],
        'display::text': [],
        'display::icon_rotation': [],
        'display::radiation_dose': [],
    };
}

function labelForKey(key: DisplayConfigKey): string {
    if (key === 'display::icon_rotation') return 'Rotate Icons with Course';
    if (key === 'display::coordinate') return 'Coordinate Format';
    if (key === 'display::style') return 'Light / Dark Style';

    return key
        .replace('display::', '')
        .replace(/_/g, ' ')
        .replace(/\b\w/g, (character) => character.toUpperCase());
}

const loading = ref<boolean>(false);
const edit = ref<boolean>(false);
const err = ref<Error | null>(null);

const config = ref<DisplayConfig>(createDisplayConfig());
const displayOptions = ref<DisplayOptions>(createDisplayOptions());

onMounted(() => {
     void fetch();
});

async function fetch(): Promise<void> {
    loading.value = true;
    err.value = null;
    config.value = createDisplayConfig();
    displayOptions.value = createDisplayOptions();

    try {
        const { data, error } = await server.GET('/api/config/display');
        if (error) throw new Error(error.message);

        displayOptions.value = {
            'display::stale': data.stale.options,
            'display::distance': data.distance.options,
            'display::elevation': data.elevation.options,
            'display::area': data.area.options,
            'display::speed': data.speed.options,
            'display::projection': data.projection.options,
            'display::zoom': data.zoom.options,
            'display::style': data.style.options,
            'display::coordinate': data.coordinate.options,
            'display::text': data.text.options,
            'display::icon_rotation': data.icon_rotation.options,
            'display::radiation_dose': data.radiation_dose.options,
        };

        config.value = {
            'display::stale': data.stale.value,
            'display::distance': data.distance.value,
            'display::elevation': data.elevation.value,
            'display::area': data.area.value,
            'display::speed': data.speed.value,
            'display::projection': data.projection.value,
            'display::zoom': data.zoom.value,
            'display::style': data.style.value,
            'display::coordinate': data.coordinate.value,
            'display::text': data.text.value,
            'display::icon_rotation': data.icon_rotation.value,
            'display::radiation_dose': data.radiation_dose.value,
        };
    } catch (error) {
        err.value = error instanceof Error ? error : new Error(String(error));
    }
    loading.value = false;
}

async function save(): Promise<void> {
    loading.value = true;
    err.value = null;
    try {
        const { error } = await server.PUT('/api/config', {
            body: config.value
        });
        if (error) throw new Error(error.message);
        
        await fetch();
        edit.value = false;
    } catch (error) {
        err.value = error instanceof Error ? error : new Error(String(error));
        console.error('Failed to save Display config:', error);
    }

    loading.value = false;
}
</script>

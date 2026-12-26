/* eslint-disable vue/one-component-per-file */
import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, reactive } from 'vue';

const isNativePlatform = vi.hoisted(() => vi.fn(() => false));
const device = vi.hoisted(() => ({ value: null as unknown as Record<string, unknown> }));

vi.mock('../../utils/capacitor.ts', () => ({
    isNativePlatform: () => isNativePlatform(),
    addAppLifecycleListeners: vi.fn(async () => () => {})
}));
vi.mock('../../stores/device.ts', () => ({ useDeviceStore: () => device.value }));
vi.mock('../../stores/map.ts', () => ({ useMapStore: () => ({}) }));
vi.mock('../../components/CloudTAK/util/MenuTemplate.vue', () => ({
    default: defineComponent({ render() { return h('div', this.$slots.default?.()); } })
}));
vi.mock('../../components/CloudTAK/util/StandardItem.vue', () => ({
    default: defineComponent({ render() { return h('div', this.$slots.default?.()); } })
}));
vi.mock('../../components/CloudTAK/util/LocationDisclosure.vue', () => ({
    default: defineComponent({ render() { return h('div'); } })
}));
vi.mock('@tak-ps/vue-tabler', () => {
    const plain = defineComponent({ render() { return h('div', this.$slots.default?.()); } });
    return { TablerBadge: plain, TablerIconButton: plain, TablerModal: plain };
});

import MenuSettingsPermissions from './MenuSettingsPermissions.vue';
import { NOTIFICATIONS_BLOCKED } from '../../utils/permission-blocked.ts';

async function open(notification: string) {
    device.value = {
        permissions: reactive({
            location: 'granted',
            backgroundLocation: 'granted',
            notification,
            orientation: 'granted',
            storage: 'granted',
            camera: 'granted',
            wakeLock: 'granted',
            fileSystem: 'granted'
        }),
        refreshPermissionStatuses: vi.fn(async () => {}),
        orientation: { hasPermissionRequest: () => true },
        notification: { request: vi.fn(async () => {}) }
    };

    const wrapper = mount(MenuSettingsPermissions);
    await flushPromises();
    return wrapper;
}

describe('Settings/MenuSettingsPermissions, notifications blocked by the browser', () => {
    beforeEach(() => {
        isNativePlatform.mockReturnValue(false);
    });

    it('explains a denied browser permission and does not offer another try', async () => {
        const wrapper = await open('denied');

        expect(wrapper.text()).toContain(NOTIFICATIONS_BLOCKED);
        expect(wrapper.text()).not.toContain('Re-request Permission');
        expect(wrapper.text()).not.toContain('Use the button below to try again');
    });

    it('still offers the request before the browser has been asked', async () => {
        const wrapper = await open('prompt');

        expect(wrapper.text()).not.toContain(NOTIFICATIONS_BLOCKED);
        expect(wrapper.text()).toContain('Request Permission');
    });

    it('leaves the phone app, which opens its settings, as it was', async () => {
        isNativePlatform.mockReturnValue(true);
        const wrapper = await open('denied');

        expect(wrapper.text()).not.toContain(NOTIFICATIONS_BLOCKED);
        expect(wrapper.text()).toContain('Notification access is currently blocked.');
        expect(wrapper.text()).toContain('Open Settings');
    });
});

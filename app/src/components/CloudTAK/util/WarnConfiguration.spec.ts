/* eslint-disable vue/one-component-per-file */
import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, reactive } from 'vue';

const isNativePlatform = vi.fn(() => false);
const device = vi.hoisted(() => ({ value: null as unknown as Record<string, unknown> }));

vi.mock('../../../utils/capacitor.ts', () => ({
    isNativePlatform: () => isNativePlatform()
}));
vi.mock('../../../stores/device.ts', () => ({ useDeviceStore: () => device.value }));
vi.mock('../../../stores/map.ts', () => ({ useMapStore: () => ({}) }));
vi.mock('../../../base/config.ts', () => ({ default: {} }));
vi.mock('../../../base/profile.ts', () => ({ default: {} }));
vi.mock('./StandardItem.vue', () => ({
    default: defineComponent({ render() { return h('div', this.$slots.default?.()); } })
}));
vi.mock('./LocationDisclosure.vue', () => ({ default: defineComponent({ render() { return h('div'); } }) }));
vi.mock('@tak-ps/vue-tabler', () => {
    const plain = defineComponent({ render() { return h('div', this.$slots.default?.()); } });
    return { TablerModal: plain, TablerInput: plain, TablerEnum: plain, TablerBadge: plain, TablerLoading: plain };
});

import WarnConfiguration, { isPermissionsWarningDismissed, setPermissionsWarningDismissed } from './WarnConfiguration.vue';
import { NOTIFICATIONS_BLOCKED } from '../../../utils/permission-blocked.ts';

describe('WarnConfiguration permissions dismissal', () => {
    beforeEach(() => {
        vi.mocked(localStorage.getItem).mockReset();
        vi.mocked(localStorage.setItem).mockReset();
        isNativePlatform.mockReturnValue(false);
    });

    it('is not dismissed by default', () => {
        vi.mocked(localStorage.getItem).mockReturnValue(null);
        expect(isPermissionsWarningDismissed()).toBe(false);
    });

    it('persists and reads the dismissal on web', () => {
        setPermissionsWarningDismissed();
        expect(localStorage.setItem).toHaveBeenCalledWith('cloudtak-permissions-dismissed', 'true');

        vi.mocked(localStorage.getItem).mockReturnValue('true');
        expect(isPermissionsWarningDismissed()).toBe(true);
    });

    it('never persists or honours the dismissal on native', () => {
        isNativePlatform.mockReturnValue(true);

        setPermissionsWarningDismissed();
        expect(localStorage.setItem).not.toHaveBeenCalled();

        vi.mocked(localStorage.getItem).mockReturnValue('true');
        expect(isPermissionsWarningDismissed()).toBe(false);
    });
});

describe('WarnConfiguration notifications blocked by the browser', () => {
    async function open(notification: string) {
        const permissions = reactive({ location: 'granted', notification } as Record<string, string>);
        device.value = {
            permissions,
            requiredPermissions: ['location', 'notification'],
            isPermissionSatisfied: (key: string) => permissions[key] === 'granted',
            hasRequiredPermissions: () => Object.values(permissions).every((state) => state === 'granted'),
            refreshPermissionStatuses: vi.fn(async () => {}),
            notification: { request: vi.fn(async () => {}) }
        };

        const wrapper = mount(WarnConfiguration, { props: { page: 'permissions' } });
        await flushPromises();
        return wrapper;
    }

    beforeEach(() => {
        isNativePlatform.mockReturnValue(false);
    });

    it('explains a denied browser permission instead of offering to try again', async () => {
        const wrapper = await open('denied');

        expect(wrapper.find('[data-test="permission-blocked"]').text()).toBe(NOTIFICATIONS_BLOCKED);
        expect(wrapper.text()).not.toContain('Re-request');
        expect(wrapper.text()).toContain('Denied');
        expect(wrapper.text()).toContain('Skip for now');
    });

    it('still asks when the browser has not been asked yet', async () => {
        const wrapper = await open('prompt');

        expect(wrapper.find('[data-test="permission-blocked"]').exists()).toBe(false);
        expect(wrapper.text()).toContain('Request Permission');
    });

    it('leaves the phone app, which opens its settings, as it was', async () => {
        isNativePlatform.mockReturnValue(true);
        const wrapper = await open('denied');

        expect(wrapper.find('[data-test="permission-blocked"]').exists()).toBe(false);
        expect(wrapper.text()).toContain('Open Settings');
    });
});

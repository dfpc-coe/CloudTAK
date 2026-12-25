import { describe, expect, it, vi } from 'vitest';
import { ref } from 'vue';
import { mount } from '@vue/test-utils';

const settings = vi.hoisted(() => ({ timeZone: null as unknown, clock: null as unknown }));
vi.mock('../../utils/time-settings.ts', () => ({
    useTimeSettings: () => ({ timeZone: settings.timeZone, clock: settings.clock }),
}));
import Time from './Time.vue';

const MOMENT = '2026-12-13T08:24:28.510Z';

describe('Time', () => {
    it('shows the moment in the zone and on the clock of the settings, with the UTC time in the tooltip', async () => {
        settings.timeZone = ref('Pacific/Auckland');
        settings.clock = ref('24 Hour');
        const wrapper = mount(Time, { props: { date: MOMENT } });
        expect(wrapper.text()).toMatch(/^2026-12-13 21:24 (NZDT|GMT\+13)$/);
        expect(wrapper.attributes('title')).toMatch(/\(2026-12-13 08:24 UTC\)$/);
        expect(wrapper.attributes('datetime')).toBe(MOMENT);
    });

    it('changes when a setting changes', async () => {
        const timeZone = ref('UTC');
        settings.timeZone = timeZone;
        settings.clock = ref('12 Hour');
        const wrapper = mount(Time, { props: { date: MOMENT } });
        expect(wrapper.text()).toBe('2026-12-13 8:24 AM UTC');
        timeZone.value = 'America/Los_Angeles';
        await wrapper.vm.$nextTick();
        expect(wrapper.text()).toMatch(/^2026-12-13 12:24 AM /);
    });

    it('says Invalid date for a value that is not a moment and has no datetime', () => {
        settings.timeZone = ref('UTC');
        settings.clock = ref('24 Hour');
        const wrapper = mount(Time, { props: { date: 'soon' } });
        expect(wrapper.text()).toBe('Invalid date');
        expect(wrapper.attributes('datetime')).toBeUndefined();
    });
});

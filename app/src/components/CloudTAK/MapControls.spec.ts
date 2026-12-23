import { mount, type VueWrapper } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { h, ref } from 'vue';
import ControlManager from '../../stores/modules/controls.ts';

const controls = new ControlManager();

vi.mock('../../stores/map.ts', () => ({
    useMapStore: () => ({ controls })
}));

import MapControls from './MapControls.vue';

describe('MapControls', () => {
    it('renders a panel per group with badges and runs the click handler', async () => {
        const wrapper = mount(MapControls);
        expect(wrapper.find('.cloudtak-left-controls').exists()).toBe(false);

        const onClick = vi.fn();
        const badge = ref<{ label: string, text?: string } | undefined>();
        const icon = { render: () => h('svg') };

        controls.addControl({ key: 'search', group: 'map', order: 100, icon, title: 'Search', onClick: () => undefined });
        controls.addControl({ key: 'status', icon, title: 'Status', badge, onClick });
        await wrapper.vm.$nextTick();

        expect(wrapper.findAll('.cloudtak-ctrl-group').map((group) => group.attributes('data-group'))).toEqual(['map', 'plugins']);

        const status = wrapper.find('[data-control="status"]');
        expect(status.attributes('aria-label')).toBe('Status');
        expect(status.find('.cloudtak-ctrl-badge').exists()).toBe(false);

        badge.value = { label: '3 alarms', text: '3' };
        await wrapper.vm.$nextTick();

        expect(status.attributes('aria-label')).toBe('Status - 3 alarms');
        expect(status.find('.cloudtak-ctrl-badge').text()).toBe('3');

        await status.trigger('click');
        await status.trigger('keydown', { key: 'Enter' });
        expect(onClick).toHaveBeenCalledTimes(2);
    });

    // Restored here rather than at the end of the test so a failed assertion cannot leak the stubs into other tests
    let mounted: VueWrapper | undefined;
    const stubbed: string[] = [];
    afterEach(() => {
        mounted?.unmount();
        mounted = undefined;
        for (const key of stubbed.splice(0)) delete (HTMLElement.prototype as unknown as Record<string, unknown>)[key];
    });

    it('shows a cue while the column is cut off by a short screen, and hides it at the end', async () => {
        const scrolled = { scrollTop: 0, clientHeight: 144, scrollHeight: 173 };
        for (const key of Object.keys(scrolled)) {
            stubbed.push(key);
            Object.defineProperty(HTMLElement.prototype, key, { configurable: true, get: () => scrolled[key as keyof typeof scrolled], set: (v: number) => { scrolled[key as keyof typeof scrolled] = v; } });
        }

        const wrapper = mount(MapControls, { attachTo: document.body });
        mounted = wrapper;
        await wrapper.vm.$nextTick();
        await wrapper.vm.$nextTick();
        expect(wrapper.find('.cloudtak-ctrl-more').exists()).toBe(true);

        scrolled.scrollTop = 29;
        await wrapper.find('.cloudtak-left-controls').trigger('scroll');
        expect(wrapper.find('.cloudtak-ctrl-more').exists()).toBe(false);
    });
});

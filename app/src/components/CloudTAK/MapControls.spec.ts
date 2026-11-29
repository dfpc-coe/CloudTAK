import { mount } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vitest';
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
});

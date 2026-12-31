import { flushPromises, mount } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vitest';
import PropertyElevation from './PropertyElevation.vue';
import CopyField from '../util/CopyField.vue';
import UnitSwitcher from '../util/UnitSwitcher.vue';

const labels = (wrapper: ReturnType<typeof mount>): string[] => wrapper.findAll('[role="menuitem"]').map(item => item.text());

vi.mock('../../../base/profile.ts', () => ({
    default: class {
        static get = vi.fn().mockResolvedValue(undefined);
        commit = vi.fn().mockResolvedValue(undefined);
    }
}));

describe('PropertyElevation', () => {
    it('shows only the unit tabs without coordinates', async () => {
        const wrapper = mount(PropertyElevation, { props: { elevation: 1609.3, unit: 'meter' } });
        await flushPromises();

        expect(labels(wrapper)).toEqual(['ft', 'm']);
        expect(wrapper.findComponent(CopyField).props('modelValue')).toBe(1609.3);
    });

    it('offers each unit as HAE and MSL when coordinates are given', async () => {
        const wrapper = mount(PropertyElevation, {
            props: { elevation: 1609.3, unit: 'meter', coordinates: [-104.99, 39.73, 1609.3] }
        });
        await flushPromises();

        const switcher = wrapper.findComponent(UnitSwitcher);
        const value = (): number => Number(wrapper.findComponent(CopyField).props('modelValue'));

        expect(labels(wrapper)).toEqual(['ft HAE', 'm HAE', 'ft MSL', 'm MSL']);
        expect(switcher.props('modelValue')).toBe('meter-hae');
        expect(value()).toBe(1609.3);

        switcher.vm.$emit('update:modelValue', 'meter-msl');
        await flushPromises();
        expect(Math.abs(value() - 1626.3)).toBeLessThan(1.5);

        switcher.vm.$emit('update:modelValue', 'feet-msl');
        await flushPromises();
        expect(Math.abs(value() - 1626.3 * 3.28084)).toBeLessThan(5);

        switcher.vm.$emit('update:modelValue', 'feet-hae');
        await flushPromises();
        expect(value()).toBe(Math.round(1609.3 * 3.28084 * 100) / 100);

        switcher.vm.$emit('update:modelValue', 'meter-hae');
        await flushPromises();
        expect(value()).toBe(1609.3);
    });

    it('leaves an unknown altitude blank in either datum', async () => {
        const wrapper = mount(PropertyElevation, {
            props: { elevation: 9999999, unit: 'meter', coordinates: [-104.99, 39.73] }
        });
        await flushPromises();

        expect(wrapper.findComponent(CopyField).props('modelValue')).toBe('--');
    });
});

import 'fake-indexeddb/auto';
import { flushPromises, mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import PropertyDistance from '../components/CloudTAK/Property/PropertyDistance.vue';
import PropertySpeed from '../components/CloudTAK/Property/PropertySpeed.vue';
import LineLength from '../components/CloudTAK/util/LineLength.vue';
import CopyField from '../components/CloudTAK/util/CopyField.vue';

const shown = (wrapper: ReturnType<typeof mount>) => Number(wrapper.findComponent(CopyField).props('modelValue'));

describe('nautical miles and knots', () => {
    it('shows and takes a distance in nautical miles', async () => {
        const wrapper = mount(PropertyDistance, { props: { modelValue: 1.852, unit: 'nautical mile', edit: true } });
        expect(shown(wrapper)).toBe(1);

        wrapper.findComponent(CopyField).vm.$emit('update:modelValue', '10');
        await flushPromises();
        expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([18.52]);
    });

    it('opens a line length in nautical miles', () => {
        // One degree of latitude is very nearly 60 nautical miles
        const wrapper = mount(LineLength, {
            props: { unit: 'nautical mile', geometry: { type: 'LineString', coordinates: [[174, -42], [174, -41]] } }
        });
        expect(shown(wrapper)).toBeCloseTo(60, 0);
        expect(wrapper.text()).toContain('NM');
    });

    it('keeps miles for a distance unit which has no tab of its own', () => {
        const wrapper = mount(LineLength, {
            props: { unit: 'furlong', geometry: { type: 'LineString', coordinates: [[174, -42], [174, -41]] } }
        });
        expect(shown(wrapper)).toBeCloseTo(69, 0);
    });

    it('shows a speed of metres per second in knots', () => {
        const wrapper = mount(PropertySpeed, { props: { speed: 10, unit: 'knots' } });
        expect(shown(wrapper)).toBe(19.44);
    });
});

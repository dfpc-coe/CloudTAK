import { mount } from '@vue/test-utils';
import { IconCopy, IconGitFork, IconListDetails } from '@tabler/icons-vue';
import { describe, expect, it } from 'vitest';
import RadialRing from './RadialRing.vue';

const items = [
    { id: 'view', label: 'Details', icon: IconListDetails },
    { id: 'geometry', label: 'Geometry', icon: IconGitFork, items: [
        { id: 'buffer', label: 'Buffer', icon: IconCopy },
        { id: 'copy', label: 'Copy', icon: IconCopy },
    ] },
];

function ring(compact = false) {
    return mount(RadialRing, { props: { items, compact }, attachTo: document.body });
}

describe('RadialRing', () => {
    it('labels each item and selects it on click', async () => {
        const wrapper = ring();
        expect(wrapper.findAll('text').map((text) => text.text())).toEqual(['Details', 'Geometry']);

        await wrapper.get('[data-id="view"]').trigger('click');
        expect(wrapper.emitted('select')).toEqual([['view']]);
        wrapper.unmount();
    });

    it('toggles the outer arc without hiding the ring', async () => {
        const wrapper = ring();
        const parent = wrapper.get('[data-id="geometry"]');

        await parent.trigger('click');
        expect(wrapper.emitted('select')).toBeUndefined();
        expect(wrapper.find('[data-id="view"]').exists()).toBe(true);
        expect(parent.attributes('aria-expanded')).toBe('true');
        expect(wrapper.emitted('bounds')).toHaveLength(2);

        await wrapper.get('[data-id="copy"]').trigger('click');
        expect(wrapper.emitted('select')).toEqual([['copy']]);

        await parent.trigger('click');
        expect(wrapper.find('[data-id="copy"]').exists()).toBe(false);
        wrapper.unmount();
    });

    it('swaps the whole ring when compact, with a way back', async () => {
        const wrapper = ring(true);
        const labels = () => wrapper.findAll('text').map((text) => text.text());

        await wrapper.get('[data-id="geometry"]').trigger('click');
        expect(labels()).toEqual(['Back', 'Buffer', 'Copy']);
        expect(document.activeElement?.getAttribute('data-id')).toBe('buffer');

        await wrapper.get('[data-id="back"]').trigger('click');
        expect(labels()).toEqual(['Details', 'Geometry']);
        expect(wrapper.emitted('select')).toBeUndefined();

        await wrapper.get('[data-id="geometry"]').trigger('click');
        await wrapper.get('[data-id="copy"]').trigger('click');
        expect(wrapper.emitted('select')).toEqual([['copy']]);

        await wrapper.get('[data-id="copy"]').trigger('keyup', { key: 'Escape' });
        expect(labels()).toEqual(['Details', 'Geometry']);
        wrapper.unmount();
    });

    it('supports the keyboard, with Escape closing the arc first', async () => {
        const wrapper = ring();
        const escapes: Event[] = [];
        const listener = (event: Event) => escapes.push(event);
        window.addEventListener('keyup', listener);

        const view = wrapper.get<SVGGElement>('[data-id="view"]');
        view.element.focus();
        await view.trigger('keydown', { key: 'ArrowRight' });
        expect(document.activeElement?.getAttribute('data-id')).toBe('geometry');

        await wrapper.get('[data-id="geometry"]').trigger('keydown', { key: 'Enter' });
        await wrapper.vm.$nextTick();
        expect(document.activeElement?.getAttribute('data-id')).toBe('buffer');

        await wrapper.get('[data-id="buffer"]').trigger('keyup', { key: 'Escape' });
        await wrapper.vm.$nextTick();
        expect(wrapper.find('[data-id="buffer"]').exists()).toBe(false);
        expect(document.activeElement?.getAttribute('data-id')).toBe('geometry');
        expect(escapes).toHaveLength(0);

        await wrapper.get('[data-id="geometry"]').trigger('keyup', { key: 'Escape' });
        expect(escapes).toHaveLength(1);

        window.removeEventListener('keyup', listener);
        wrapper.unmount();
    });
});

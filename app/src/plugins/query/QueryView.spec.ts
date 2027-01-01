import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { reactive } from 'vue';

const route = vi.hoisted(() => ({ params: { coords: '-105.5,39.5' } as Record<string, string> }));
const floatStore = vi.hoisted(() => ({ panes: new Map<string, unknown>(), add: vi.fn() }));

vi.mock('vue-router', async () => {
    const { reactive } = await import('vue');
    return { useRoute: () => reactive(route) };
});
vi.mock('../../stores/float.ts', () => ({ useFloatStore: () => floatStore }));
vi.mock('../../components/CloudTAK/util/CreateCoreEntity.vue', () => ({ default: {} }));
vi.mock('../../components/CloudTAK/util/Coordinate.vue', () => ({ default: { template: '<div />' } }));
vi.mock('../../components/CloudTAK/util/MenuTemplate.vue', () => ({
    default: { template: '<div><slot name="buttons" /><slot /></div>' }
}));
vi.mock('./Reverse.vue', () => ({
    default: {
        emits: ['reverse'],
        template: `<button class='reverse' @click='$emit("reverse", { LongLabel: "Main St" })' />`
    }
}));

import QueryView from './QueryView.vue';
import { featureActions } from '../../stores/modules/feature-actions.ts';
import type { FeatureActionContext } from '../../stores/modules/feature-actions.ts';
import { queryPanels } from '../../stores/modules/query-panels.ts';

const Panel = {
    props: ['longitude', 'latitude'],
    template: `<div class='panel'>{{ longitude }},{{ latitude }}</div>`
};

const clicked: FeatureActionContext[] = [];

queryPanels.add({ key: 'second', order: 200, component: Panel });
queryPanels.add({ key: 'first', order: 100, component: Panel });
featureActions.add({
    key: 'go',
    subjects: ['point'],
    toolbar: true,
    label: 'Go',
    icon: () => null,
    onClick: (ctx) => clicked.push(ctx)
});

beforeEach(() => {
    vi.clearAllMocks();
    clicked.length = 0;
    floatStore.panes.clear();
    route.params.coords = '-105.5,39.5';
});

describe('QueryView', () => {
    it('hands the queried point to every registered panel and action', async () => {
        const wrapper = mount(QueryView);
        await flushPromises();

        expect(wrapper.findAll('.panel').map((panel) => panel.text())).toEqual(['-105.5,39.5', '-105.5,39.5']);

        await wrapper.find('.reverse').trigger('click');
        await flushPromises();
        await wrapper.find('[title="Go"]').trigger('click');

        expect(clicked).toHaveLength(1);
        expect(clicked[0]).toMatchObject({
            surface: 'toolbar',
            subject: { kind: 'point', name: 'Main St', coordinates: [-105.5, 39.5] }
        });
    });

    it('creates an Event at the queried point once', async () => {
        const wrapper = mount(QueryView);
        await flushPromises();

        await wrapper.find('.reverse').trigger('click');
        await wrapper.find('button.btn-success').trigger('click');

        expect(floatStore.add).toHaveBeenCalledWith(expect.objectContaining({
            uid: 'create-event',
            config: { coordinates: [-105.5, 39.5], location: 'Main St' }
        }));

        floatStore.panes.set('create-event', {});
        await wrapper.find('button.btn-success').trigger('click');
        expect(floatStore.add).toHaveBeenCalledTimes(1);
    });

    it('offers nothing without a point', async () => {
        route.params = reactive({ coords: '' });

        const wrapper = mount(QueryView);
        await flushPromises();

        expect(wrapper.findAll('.panel')).toHaveLength(0);
        expect(wrapper.find('[title="Go"]').exists()).toBe(false);
    });
});

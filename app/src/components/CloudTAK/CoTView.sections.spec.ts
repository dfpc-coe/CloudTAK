import 'fake-indexeddb/auto';
import { mount, flushPromises } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vitest';
import { defineComponent, h, reactive } from 'vue';

const route = vi.hoisted(() => ({ current: undefined as unknown as { name: string; params: { uid: string } } }));
const get = vi.hoisted(() => vi.fn());

vi.mock('vue-router', async (importOriginal) => ({
    ...await importOriginal<typeof import('vue-router')>(),
    useRoute: () => route.current,
    useRouter: () => ({ push: vi.fn(), replace: vi.fn(), hasRoute: () => false })
}));
vi.mock('../../stores/map.ts', () => ({
    useMapStore: () => ({ worker: { db: { get, breadcrumb: { get: async () => false } } }, locked: [] })
}));
vi.mock('../../stores/device.ts', () => ({ useDeviceStore: () => ({ network: { isOnline: false } }) }));
vi.mock('../../utils/route-tab.ts', async () => {
    const { ref } = await import('vue');
    return { useRouteTab: () => ref('details') };
});
vi.mock('../../base/profile.ts', () => ({ default: { get: async () => undefined } }));
vi.mock('../../base/overlay.ts', () => ({ default: { from: async () => undefined } }));

import CoTView from './CoTView.vue';
import { cotSections } from '../../stores/modules/cot-sections.ts';

/** Records which marker each instance of a section was made for, and what it is showing now */
const mounted: string[] = [];

cotSections.add({
    key: 'probe',
    component: defineComponent({
        name: 'SectionProbe',
        props: { marker: { type: String, required: true } },
        setup(props) {
            mounted.push(props.marker);
            return () => h('div', { 'data-testid': 'probe' }, props.marker);
        }
    }),
    props: ({ cot }) => ({ marker: cot.id })
});

function marker(id: string) {
    return {
        id,
        path: '/',
        origin: { mode: 'Connection' },
        geometry: { type: 'Point', coordinates: [1, 2, 0] },
        properties: { id, callsign: id, type: 'a-f-G', center: [1, 2], links: [] },
        is_skittle: false, is_self: false, is_route: false, is_editable: false, is_machine_generated: false,
        reactivity: () => undefined,
        resolveType: async () => undefined,
        as_feature: () => ({})
    };
}

describe('CloudTAK/CoTView, the sections of the Details tab', () => {
    it('are made anew for each marker, so what one holds is never written to the next', async () => {
        route.current = reactive({ name: 'home-menu-cot', params: { uid: 'a' } });
        get.mockImplementation(async (uid: string) => marker(uid));

        const wrapper = mount(CoTView, { shallow: true, global: { stubs: { SectionProbe: false, MenuTemplate: { template: '<div><slot /></div>' } } } });
        await flushPromises();

        route.current.params.uid = 'b';
        await flushPromises();

        expect(wrapper.find('[data-testid="probe"]').text()).toBe('b');
        // An instance made for marker a must not be the one showing marker b
        expect(mounted.at(-1)).toBe('b');
    });
});

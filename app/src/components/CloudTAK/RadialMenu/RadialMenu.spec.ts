import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ get: vi.fn() }));
const subscription = vi.hoisted(() => ({ from: vi.fn() }));

const mapStore = vi.hoisted(() => ({
    radial: {
        mode: 'cot' as string | undefined,
        cot: { properties: { id: 'a' } } as unknown,
        lngLat: { lng: 1, lat: 2 } as { lng: number; lat: number } | undefined
    },
    worker: { db },
    map: {
        on: () => undefined,
        off: () => undefined,
        project: () => ({ x: 0, y: 0 }),
        getContainer: () => ({ clientWidth: 800, clientHeight: 600 })
    }
}));

vi.mock('maplibre-gl', () => ({
    Popup: class {
        lngLat: unknown;
        setLngLat(lngLat: unknown) { this.lngLat = lngLat; return this; }
        getLngLat() { return this.lngLat; }
        setOffset() { return this; }
        setDOMContent() { return this; }
        addTo() { return this; }
        on() { return this; }
        remove() { return undefined; }
    }
}));

vi.mock('../../../stores/map.ts', () => ({ useMapStore: () => mapStore }));
vi.mock('../../../stores/app.ts', () => ({ useAppStore: () => ({ isMobileDetected: false }) }));
vi.mock('../../../utils/elevation-stems.ts', () => ({ projectElevated: () => null }));
vi.mock('../../../base/subscription.ts', () => ({ default: subscription }));
vi.mock('../../../base/cot.ts', () => ({
    default: { renderedElevation: () => undefined },
    OriginMode: { CONNECTION: 'Connection', MISSION: 'Mission' }
}));
vi.mock('./RadialRing.vue', async () => {
    const { defineComponent, h } = await import('vue');
    return {
        default: defineComponent({
            props: { items: { type: Array, required: true } },
            emits: ['select', 'bounds'],
            setup(_, { expose }) {
                expose({ focus: () => undefined });
                return () => h('div');
            }
        })
    };
});

import RadialMenu from './RadialMenu.vue';
import RadialRing from './RadialRing.vue';
import type { RadialMenuItem } from './RadialRing.vue';
import { featureActions } from '../../../stores/modules/feature-actions.ts';
import type { FeatureActionContext } from '../../../stores/modules/feature-actions.ts';

const icon = {};
const clicked: FeatureActionContext[] = [];
const record = (ctx: FeatureActionContext) => { clicked.push(ctx); };

featureActions.add({ key: 'edit', order: 100, subjects: ['cot'], radial: true, label: 'Edit', icon, visible: ({ subject }) => subject.kind === 'cot' && subject.editable, onClick: record });
featureActions.add({ key: 'group', order: 200, subjects: ['cot'], radial: true, label: 'Group', icon });
featureActions.add({ key: 'child', order: 210, subjects: ['cot'], radial: { parent: 'group' }, label: 'Child', icon, onClick: record });
featureActions.add({ key: 'empty', order: 300, subjects: ['cot'], radial: true, label: 'Empty', icon });
featureActions.add({ key: 'orphan', order: 400, subjects: ['cot'], radial: { parent: 'missing' }, label: 'Orphan', icon, onClick: record });
featureActions.add({ key: 'menu-only', order: 500, subjects: ['cot'], menu: true, label: 'Menu', icon, onClick: record });
featureActions.add({ key: 'feature', order: 100, subjects: ['feature'], radial: true, label: 'Feature', icon, onClick: record });
featureActions.add({ key: 'point', order: 100, subjects: ['point'], radial: true, label: 'Point', icon, onClick: record });

async function open() {
    const wrapper = mount(RadialMenu);
    await flushPromises();

    const ring = wrapper.findComponent(RadialRing);
    return { wrapper, ring, items: ring.exists() ? ring.props('items') as RadialMenuItem[] : [] };
}

beforeEach(() => {
    vi.clearAllMocks();
    clicked.length = 0;
    mapStore.radial = { mode: 'cot', cot: { properties: { id: 'a' } }, lngLat: { lng: 1, lat: 2 } };
    db.get.mockResolvedValue({ id: 'a', origin: { mode: 'Connection' }, geometry: { type: 'Point', coordinates: [5, 6] }, properties: { id: 'a' } });
});

describe('RadialMenu', () => {
    it('nests actions under their parent and drops a parent left with nothing', async () => {
        const { wrapper, items } = await open();

        expect(items.map((item) => item.id)).toEqual(['edit', 'group', 'orphan']);
        expect(items[1].items?.map((item) => item.id)).toEqual(['child']);

        wrapper.unmount();
    });

    it('runs the selected action against the CoT, closing first', async () => {
        const { wrapper, ring } = await open();

        ring.vm.$emit('select', 'child');
        await flushPromises();

        expect(wrapper.emitted('close')).toHaveLength(1);
        expect(clicked[0]).toMatchObject({
            surface: 'radial',
            subject: { kind: 'cot', cot: { id: 'a' }, editable: true },
            lngLat: { lng: 1, lat: 2 }
        });

        wrapper.unmount();
    });

    it('takes whether a Data Sync CoT may be changed from the role of the user', async () => {
        db.get.mockResolvedValue({ id: 'a', origin: { mode: 'Mission', mode_id: 'guid' }, geometry: { type: 'Point', coordinates: [5, 6] }, properties: { id: 'a' } });

        subscription.from.mockResolvedValue({ role: { permissions: ['MISSION_READ'] } });
        const readonly = await open();
        expect(readonly.items.map((item) => item.id)).toEqual(['group', 'orphan']);
        readonly.wrapper.unmount();

        subscription.from.mockResolvedValue({ role: { permissions: ['MISSION_WRITE'] } });
        const writable = await open();
        expect(writable.items.map((item) => item.id)).toEqual(['edit', 'group', 'orphan']);
        writable.wrapper.unmount();
    });

    it('offers overlay features and empty spots their own actions', async () => {
        const feature = { properties: {}, layer: { id: 'overlay' } };

        mapStore.radial = { mode: 'feat', cot: feature, lngLat: { lng: 1, lat: 2 } };
        const feat = await open();
        expect(feat.items.map((item) => item.id)).toEqual(['feature']);
        feat.ring.vm.$emit('select', 'feature');
        await flushPromises();
        expect(clicked[0].subject).toEqual({ kind: 'feature', feature });
        feat.wrapper.unmount();

        mapStore.radial = { mode: 'context', cot: feature, lngLat: { lng: 3, lat: 4 } };
        const context = await open();
        expect(context.items.map((item) => item.id)).toEqual(['point']);
        context.ring.vm.$emit('select', 'point');
        await flushPromises();
        expect(clicked[1].subject).toEqual({ kind: 'point', coordinates: [3, 4], feature });
        context.wrapper.unmount();
    });

    it('closes when the marker is gone or nothing was clicked', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);

        db.get.mockResolvedValue(undefined);
        const gone = await open();
        expect(gone.wrapper.emitted('close')).toHaveLength(1);
        gone.wrapper.unmount();

        mapStore.radial = { mode: 'cot', cot: { properties: { id: 'a' } }, lngLat: undefined };
        const nowhere = await open();
        expect(nowhere.wrapper.emitted('close')).toHaveLength(1);
        nowhere.wrapper.unmount();
    });
});

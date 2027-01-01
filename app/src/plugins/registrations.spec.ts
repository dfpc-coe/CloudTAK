import { beforeEach, describe, expect, it, vi } from 'vitest';
import type COT from '../base/cot.ts';

const mapStore = vi.hoisted(() => ({
    locked: [] as string[],
    viewedFeature: undefined as unknown,
    draw: { edit: vi.fn() }
}));

const floatStore = vi.hoisted(() => ({ add: vi.fn(), addCOT: vi.fn() }));
const navigation = vi.hoisted(() => ({ isTarget: vi.fn(), toggle: vi.fn() }));
const clipboard = vi.hoisted(() => ({ clipboardReadAccess: vi.fn(), readFeatureFromClipboard: vi.fn() }));
const cut = vi.hoisted(() => ({ canCutOverlayFeature: vi.fn(), cutOverlayFeature: vi.fn() }));

vi.mock('../base/contact.ts', () => ({ default: {} }));
vi.mock('../base/chatroom.ts', () => ({ default: {} }));
vi.mock('./settings/MenuSettings.vue', () => ({ default: {} }));
vi.mock('../stores/map.ts', () => ({ useMapStore: () => mapStore }));
vi.mock('../stores/app.ts', () => ({ useAppStore: () => ({}) }));
vi.mock('../stores/float.ts', () => ({ useFloatStore: () => floatStore }));
vi.mock('../stores/device/clipboard.ts', () => clipboard);
vi.mock('../components/CloudTAK/util/featureCut.ts', () => cut);
vi.mock('./routes/navigation.ts', () => ({ useNavigationStore: () => navigation }));

import { installCorePlugins } from './index.ts';
import { OriginMode } from '../base/cot.ts';
import type { FeatureActionConfig, FeatureActionContext, FeatureSubject } from '../stores/modules/feature-actions.ts';
import type { CoTSectionConfig } from '../stores/modules/cot-sections.ts';
import router from '../router.ts';

const actions = new Map<string, FeatureActionConfig>();
const sections = new Map<string, CoTSectionConfig>();

installCorePlugins({
    feature: { actions: { add: (action: unknown) => { actions.set((action as FeatureActionConfig).key, action as FeatureActionConfig); }, remove: () => undefined } },
    cot: { sections: { add: (section) => { sections.set(section.key, section); }, remove: () => undefined } },
    query: { add: () => undefined, remove: () => undefined },
    routes: { add: () => undefined },
    menu: { add: () => undefined, remove: () => undefined },
    controls: { add: () => undefined, remove: () => undefined }
});

function fake(overrides: Record<string, unknown> = {}): COT {
    return {
        id: 'a',
        is_skittle: false,
        is_machine_generated: false,
        is_self: false,
        is_route: false,
        origin: { mode: OriginMode.CONNECTION },
        geometry: { type: 'Point', coordinates: [1, 2] },
        properties: { id: 'a', callsign: 'Alpha' },
        update: vi.fn(),
        toRoute: vi.fn(),
        ...overrides
    } as unknown as COT;
}

function ctx(subject: FeatureSubject, surface: FeatureActionContext['surface'] = 'radial'): FeatureActionContext {
    return { surface, subject, lngLat: { lng: 1, lat: 2 } };
}

function cot(overrides: Record<string, unknown> = {}, editable = true, surface: FeatureActionContext['surface'] = 'radial') {
    return ctx({ kind: 'cot', cot: fake(overrides), editable }, surface);
}

function label(key: string, context: FeatureActionContext): string {
    const value = actions.get(key)!.label;
    return typeof value === 'string' ? value : value(context);
}

const visible = (key: string, context: FeatureActionContext) => actions.get(key)!.visible!(context);
const click = (key: string, context: FeatureActionContext) => actions.get(key)!.onClick!(context);

beforeEach(() => {
    vi.clearAllMocks();
    mapStore.locked = [];
});

describe('core feature actions', () => {
    it('edit a CoT the user may change, but never a contact or machine generated marker from the map', () => {
        expect(visible('edit', cot())).toBe(true);
        expect(visible('edit', cot({}, false))).toBe(false);
        expect(visible('edit', cot({ is_skittle: true }))).toBe(false);
        expect(visible('edit', cot({ is_machine_generated: true }))).toBe(false);
        expect(visible('edit', cot({ is_skittle: true }, true, 'menu'))).toBe(true);

        expect(label('edit', cot())).toBe('Edit');
        expect(label('edit', cot({}, true, 'menu'))).toBe('Edit Geometry');

        const context = cot();
        click('edit', context);
        expect(mapStore.draw.edit).toHaveBeenCalledWith((context.subject as { cot: COT }).cot);
    });

    it('delete only what the user may change', () => {
        expect(visible('delete', cot())).toBe(true);
        expect(visible('delete', cot({}, false))).toBe(false);
        expect(actions.get('delete')!.radial).toEqual({ danger: true });
    });

    it('lock on to a point from the server connection', () => {
        expect(visible('lock-on', cot())).toBe(true);
        expect(visible('lock-on', cot({ origin: { mode: OriginMode.MISSION } }))).toBe(false);
        expect(visible('lock-on', cot({ geometry: { type: 'Polygon', coordinates: [] } }))).toBe(false);

        click('lock-on', cot());
        expect(mapStore.locked).toEqual(['a']);

        expect(label('lock', cot())).toBe('Unlock');
        expect(visible('lock', cot({ geometry: { type: 'LineString', coordinates: [] } }))).toBe(false);
    });

    it('offer the geometry tools a geometry supports', () => {
        const line = { geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] } };
        const polygon = { geometry: { type: 'Polygon', coordinates: [[[0, 0], [0, 1], [1, 1], [0, 0]]] } };

        expect(visible('geometry-split', cot(line))).toBe(true);
        expect(visible('geometry-split', cot())).toBe(false);
        expect(visible('geometry-buffer', cot({ geometry: { type: 'GeometryCollection' } }))).toBe(false);

        click('geometry-buffer', cot());
        expect(floatStore.add).toHaveBeenCalledWith(expect.objectContaining({ uid: 'geometry-buffer', config: { cotId: 'a' } }));

        expect(visible('orthogonalize', cot(polygon))).toBe(true);
        expect(visible('orthogonalize', cot(polygon, false))).toBe(false);
        expect(visible('orthogonalize', cot(line))).toBe(false);
        expect(visible('orthogonalize', cot({ ...polygon, properties: { shape: { ellipse: {} } } }))).toBe(false);

        const context = cot(polygon);
        click('orthogonalize', context);
        expect((context.subject as { cot: COT }).cot.update).toHaveBeenCalledWith({ geometry: expect.objectContaining({ type: 'Polygon' }) });

        expect(visible('route-convert', cot(line))).toBe(true);
        expect(visible('route-convert', cot({ ...line, is_route: true }))).toBe(false);
    });

    it('open the details of a CoT or an overlay feature', async () => {
        const push = vi.spyOn(router, 'push').mockResolvedValue(undefined);
        const feature = { id: 1, properties: {} } as never;

        await click('view', cot());
        expect(push).toHaveBeenLastCalledWith('/cot/a');

        await click('view', ctx({ kind: 'feature', feature }));
        expect(push).toHaveBeenLastCalledWith('/menu/feature');
        expect(mapStore.viewedFeature).toEqual(feature);

        cut.canCutOverlayFeature.mockReturnValue(true);
        expect(visible('cut', ctx({ kind: 'feature', feature }))).toBe(true);
        click('cut', ctx({ kind: 'feature', feature }));
        expect(cut.cutOverlayFeature).toHaveBeenCalledWith(mapStore, feature);

        await click('info', ctx({ kind: 'point', coordinates: [1, 2] }));
        expect(push).toHaveBeenLastCalledWith('/query/1%2C2');

        await click('route-new', ctx({ kind: 'point', coordinates: [1, 2] }, 'toolbar'));
        expect(push).toHaveBeenLastCalledWith('/menu/routes/new?end=1,2');

        await click('chat', cot({}, true, 'menu'));
        expect(push).toHaveBeenLastCalledWith('/menu/chats/new?callsign=Alpha&uid=a');

        push.mockRestore();
    });

    it('offer New only where a feature can be created and Paste only when the clipboard allows', async () => {
        expect(visible('new', ctx({ kind: 'point', coordinates: [1, 2] }))).toBe(false);
        expect(visible('new', ctx({ kind: 'point', coordinates: [1, 2], feature: {} as never }))).toBe(true);

        clipboard.clipboardReadAccess.mockResolvedValue('prompt');
        expect(await visible('paste', ctx({ kind: 'point', coordinates: [1, 2] }))).toBe(true);
        expect(clipboard.readFeatureFromClipboard).not.toHaveBeenCalled();

        clipboard.clipboardReadAccess.mockResolvedValue('granted');
        clipboard.readFeatureFromClipboard.mockResolvedValue(null);
        expect(await visible('paste', ctx({ kind: 'point', coordinates: [1, 2] }))).toBe(false);

        clipboard.clipboardReadAccess.mockResolvedValue('denied');
        expect(await visible('paste', ctx({ kind: 'point', coordinates: [1, 2] }))).toBe(false);
    });

    it('play a CoT that carries a video URL', () => {
        expect(visible('play', cot())).toBe(false);
        expect(visible('play', cot({ properties: { video: { url: '' } } }))).toBe(false);
        expect(visible('play', cot({ properties: { video: { url: 'rtsp://example' } } }))).toBe(true);
        expect(label('play', cot())).toBe('Play');
        expect(label('play', cot({}, true, 'toolbar'))).toBe('View Video Stream');

        click('play', cot());
        expect(floatStore.addCOT).toHaveBeenCalledWith('a');
    });

    it('chat with a contact other than the user', () => {
        expect(visible('chat', cot({ properties: { group: {} } }))).toBe(true);
        expect(visible('chat', cot({ properties: { group: {} }, is_self: true }))).toBe(false);
        expect(visible('chat', cot())).toBe(false);
    });

    it('navigate to a CoT by id and to anything else by its place', async () => {
        const entity: FeatureSubject = { kind: 'entity', id: 'e', name: 'Fire', coordinates: [3, 4] };
        const toolbar = actions.get('navigate')!.toolbar as { active: (context: FeatureActionContext) => boolean };

        navigation.isTarget.mockReturnValue(true);
        expect(label('navigate', cot({}, true, 'toolbar'))).toBe('End Navigation');
        expect(toolbar.active(ctx(entity, 'toolbar'))).toBe(true);
        expect(navigation.isTarget).toHaveBeenLastCalledWith(entity);

        navigation.isTarget.mockReturnValue(false);
        expect(label('navigate', cot({}, true, 'toolbar'))).toBe('Navigate');
        expect(navigation.isTarget).toHaveBeenLastCalledWith({ id: 'a' });

        await click('navigate', cot({}, true, 'toolbar'));
        expect(navigation.toggle).toHaveBeenLastCalledWith({ id: 'a' });

        expect(visible('navigate', ctx(entity, 'toolbar'))).toBe(true);
        expect(visible('navigate', cot({ geometry: { type: 'Polygon' } }, true, 'toolbar'))).toBe(false);
        expect(visible('navigate', cot({ geometry: { type: 'LineString' }, is_route: true }, true, 'toolbar'))).toBe(true);
    });
});

describe('core CoT sections', () => {
    const shown = (key: string, overrides: Record<string, unknown> = {}) => sections.get(key)!.visible!(fake(overrides));

    it('are drawn for the properties a CoT carries', () => {
        expect(shown('attachments')).toBe(true);
        expect(shown('attachments', { properties: { contact: {} } })).toBe(false);

        for (const [key, property] of [
            ['geofence', 'geofence'], ['links', 'links'], ['video', 'video'], ['sensor', 'sensor'],
            ['sensor-rad', 'radsensordetail'], ['sensor-chem', 'chemsensordetail'], ['sensor-bio', 'biosensordetail']
        ]) {
            expect(shown(key), key).toBe(false);
            expect(shown(key, { properties: { [property]: {} } }), key).toBe(true);
        }

        expect(shown('metadata', { properties: { takv: {} } })).toBe(false);
        expect(shown('metadata', { properties: { takv: { os: '1' } } })).toBe(true);
    });

    it('pass each component the props it takes', () => {
        const properties = {
            geofence: { tracking: true },
            radsensordetail: { a: 1 },
            chemsensordetail: { b: 2 },
            biosensordetail: { c: 3 }
        };
        const value = fake({ properties });
        const props = (key: string) => sections.get(key)!.props!({ cot: value, editable: true });

        expect(props('geofence')).toEqual({ geofence: properties.geofence });
        expect(props('links')).toEqual({ cot: value, edit: true });
        expect(props('sensor-rad')).toEqual({ radsensordetail: properties.radsensordetail });
        expect(props('sensor-chem')).toEqual({ chemsensordetail: properties.chemsensordetail });
        expect(props('sensor-bio')).toEqual({ biosensordetail: properties.biosensordetail });

        const attachments = props('attachments') as { modelValue: string[]; edit: boolean; 'onUpdate:modelValue': (hashes: string[]) => void };
        expect(attachments).toMatchObject({ modelValue: [], edit: true });

        attachments['onUpdate:modelValue'](['hash']);
        expect(value.properties.attachments).toEqual(['hash']);
        expect(value.update).toHaveBeenCalledWith({});
    });

    it('offer to add the property each edits', () => {
        const added = Array.from(sections.values())
            .filter((section) => section.add)
            .sort((a, b) => a.order! - b.order!)
            .map((section) => [section.add!.property, section.add!.value()]);

        expect(added).toEqual([
            ['attachments', []],
            ['geofence', { elevationMonitored: false, tracking: false }],
            ['links', []],
            ['video', { url: '' }],
            ['sensor', {}]
        ]);

        const geofence = sections.get('geofence')!.add!.visible!;
        expect(geofence(fake())).toBe(false);
        expect(geofence(fake({ geometry: { type: 'Polygon', coordinates: [] } }))).toBe(true);
    });
});

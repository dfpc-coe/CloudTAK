import { describe, it, expect, vi } from 'vitest';
import type { App } from 'vue';
import type { Router } from 'vue-router';
import type { Pinia } from 'pinia';

const menu = vi.hoisted(() => ({ addMenuItem: vi.fn(), removeMenuItem: vi.fn() }));

vi.mock('maplibre-gl', () => ({}));
vi.mock('./stores/map.ts', () => ({ useMapStore: () => ({ menu }) }));
vi.mock('./stores/float.ts', () => ({ useFloatStore: () => ({}) }));
vi.mock('./database.ts', () => ({ db: {}, FeatureHistorySource: {} }));
vi.mock('./base/feature-history.ts', () => ({ default: {} }));
vi.mock('./base/profile.ts', () => ({ default: {} }));
vi.mock('./std.ts', () => ({}));
vi.mock('./router.ts', () => ({ hasPath: () => true }));

import { PluginAPI } from '../plugin.ts';
import { featureActions } from './stores/modules/feature-actions.ts';
import { queryPanels } from './stores/modules/query-panels.ts';

describe('PluginAPI.release', () => {
    it('removes what a plugin registered and nothing else', () => {
        const root = new PluginAPI({} as App, {} as Router, {} as Pinia);
        const plugin = root.scoped();
        const other = root.scoped();

        root.query.add({ key: 'core', component: {} });
        other.query.add({ key: 'other', component: {} });
        plugin.query.add({ key: 'mine', component: {} });
        plugin.feature.actions.add({ key: 'mine', subjects: ['point'], radial: true, label: 'Mine', icon: {} });
        plugin.menu.add({ key: 'mine', label: 'Mine', route: '/menu/mine', tooltip: 'Mine', icon: {} });

        plugin.release();

        expect(queryPanels.items.value.map((panel) => panel.key)).toEqual(['core', 'other']);
        expect(featureActions.items.value).toEqual([]);
        expect(menu.removeMenuItem).toHaveBeenCalledWith('mine');

        menu.removeMenuItem.mockClear();
        plugin.release();
        root.release();

        expect(menu.removeMenuItem).not.toHaveBeenCalled();
        expect(queryPanels.items.value).toHaveLength(2);
    });
});

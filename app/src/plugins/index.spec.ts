import { describe, it, expect, vi } from 'vitest';

vi.mock('../base/contact.ts', () => ({ default: {} }));
vi.mock('../base/chatroom.ts', () => ({ default: {} }));
vi.mock('./settings/MenuSettings.vue', () => ({ default: {} }));
vi.mock('../stores/map.ts', () => ({ useMapStore: () => ({}) }));
vi.mock('../stores/app.ts', () => ({ useAppStore: () => ({}) }));

import { installCorePlugins } from './index.ts';
import type { MenuItemConfig } from '../stores/modules/menu.ts';
import type { ControlConfig } from '../stores/modules/controls.ts';
import type { FeatureActionConfig, FeatureActionSurface, FeatureSubjectKind } from '../stores/modules/feature-actions.ts';
import type { CoTSectionConfig } from '../stores/modules/cot-sections.ts';
import type { QueryPanelConfig } from '../stores/modules/query-panels.ts';
import router, { hasPath } from '../router.ts';

const menus: MenuItemConfig[] = [];
const controls: ControlConfig[] = [];
const actions: FeatureActionConfig[] = [];
const sections: CoTSectionConfig[] = [];
const panels: QueryPanelConfig[] = [];

const registries = {
    feature: { actions: { add: (action: unknown) => actions.push(action as FeatureActionConfig), remove: () => undefined } },
    cot: { sections: { add: (section: CoTSectionConfig) => sections.push(section), remove: () => undefined } },
    query: { add: (panel: QueryPanelConfig) => panels.push(panel), remove: () => undefined }
};

installCorePlugins({
    ...registries,
    routes: { add: () => undefined },
    menu: { add: (item) => menus.push(item), remove: () => undefined },
    controls: { add: (control) => controls.push(control), remove: () => undefined }
});

for (const items of [actions, sections, panels]) items.sort((a, b) => a.order! - b.order!);

function offered(surface: FeatureActionSurface, subject: FeatureSubjectKind): string[] {
    return actions
        .filter((action) => action[surface] && action.subjects.includes(subject))
        .map((action) => action.key);
}

menus.sort((a, b) => a.order! - b.order!);
controls.sort((a, b) => a.order! - b.order!);

describe('corePlugins', () => {
    it('have unique keys and positions', () => {
        for (const items of [menus, controls, sections, panels]) {
            expect(new Set(items.map((item) => item.key)).size).toBe(items.length);
            expect(new Set(items.map((item) => item.order)).size).toBe(items.length);
            expect(items.every((item) => typeof item.order === 'number')).toBe(true);
        }
    });

    it('register the map controls in display order in the map group', () => {
        expect(controls.map((control) => control.key)).toEqual([
            'search', 'compass', 'pitch', 'zoom-in', 'zoom-out', 'terrain', 'lock', 'livestream'
        ]);
        expect(controls.map((control) => control.order)).toEqual([100, 200, 300, 400, 500, 600, 700, 800]);
        expect(controls.every((control) => control.group === 'map')).toBe(true);
    });

    it('register the feature actions of each surface and subject in display order', () => {
        expect(new Set(actions.map((action) => action.key)).size).toBe(actions.length);

        expect(offered('radial', 'cot')).toEqual([
            'edit', 'delete', 'lock-on', 'play', 'geometry-change', 'geometry-split', 'geometry-buffer', 'copy', 'view'
        ]);
        expect(offered('radial', 'feature')).toEqual(['cut', 'view']);
        expect(offered('radial', 'point')).toEqual(['new', 'paste', 'info']);
        expect(offered('toolbar', 'cot')).toEqual(['navigate', 'lock', 'play']);
        expect(offered('menu', 'cot')).toEqual(['edit', 'chat', 'geometry-buffer', 'orthogonalize', 'route-convert']);
        expect(offered('toolbar', 'entity')).toEqual(['navigate']);
        expect(offered('toolbar', 'point')).toEqual(['navigate', 'route-new']);
    });

    it('register the CoT sections and Query panels in display order', () => {
        expect(sections.map((section) => section.key)).toEqual([
            'attachments', 'geofence', 'links', 'video', 'sensor', 'sensor-rad', 'sensor-chem', 'sensor-bio', 'metadata'
        ]);
        expect(panels.map((panel) => panel.key)).toEqual(['elevation', 'weather', 'sun', 'magnetic']);
    });

    it('register the route each menu item points at', () => {
        expect(hasPath(router, '/menu/features')).toBe(false);

        installCorePlugins({
            ...registries,
            routes: { add: (route, parent) => router.addRoute(parent!, route) },
            menu: { add: () => undefined, remove: () => undefined },
            controls: { add: () => undefined, remove: () => undefined }
        });

        for (const menu of menus) {
            if (menu.routeExternal) continue;
            expect(hasPath(router, menu.route), menu.key).toBe(true);
        }

        expect(router.resolve('/menu/missions/abc').matched.at(-2)?.name).toBe('home-menu-mission');
        expect(router.resolve('/menu/missions/new').name).toBe('home-menu-missions-new');
        expect(router.resolve('/menu/devices').matched.at(-1)?.redirect).toBeDefined();
        expect(router.hasRoute('home-menu-settings-plugins')).toBe(true);
    });

    // Keys are saved in each user's menu order and route names are used by
    // plugins and links: both must survive every release
    it('keep the keys and route names of 14.4.2', () => {
        expect(menus.map((menu) => menu.key)).toEqual([
            'features', 'overlays', 'contacts', 'basemaps', 'missions', 'packages',
            'channels', 'videos', 'chats', 'routes', 'files', 'iconsets',
            'connections', 'debugger', 'server', 'history', 'settings'
        ]);

        for (const name of [
            'home-menu-settings',
            'home-menu-settings-tokens',
            'home-menu-settings-passkeys',
            'home-menu-settings-sessions',
            'home-menu-settings-notifications',
            'home-menu-settings-paging',
            'home-menu-settings-callsign',
            'home-menu-settings-display',
            'home-menu-settings-plugins',
            'home-menu-settings-permissions',
            'home-menu-imports',
            'home-menu-files',
            'home-menu-packages',
            'home-menu-connections',
            'home-menu-videos',
            'home-menu-videos-remote-new',
            'home-menu-videos-live',
            'home-menu-debugger',
            'home-menu-package',
            'home-menu-import',
            'home-menu-basemaps',
            'home-menu-iconsets',
            'home-menu-iconset',
            'home-menu-iconset-icon',
            'home-menu-features',
            'home-menu-features-events',
            'home-menu-features-devices',
            'home-menu-features-deleted',
            'home-menu-feature',
            'home-menu-overlays',
            'home-menu-datas',
            'home-menu-contacts',
            'home-menu-features-devices',
            'home-menu-missions',
            'home-menu-missions-new',
            'home-menu-mission',
            'home-menu-mission-default',
            'home-menu-mission-info',
            'home-menu-mission-info',
            'home-menu-mission-users',
            'home-menu-mission-layers',
            'home-menu-mission-contents',
            'home-menu-mission-changes',
            'home-menu-mission-logs',
            'home-menu-mission-chats',
            'home-menu-channels',
            'home-menu-routes',
            'home-menu-routes-new',
            'home-menu-history',
            'home-menu-chats',
            'home-menu-chat',
            'home-menu-query',
        ]) {
            expect(router.hasRoute(name), name).toBe(true);
        }
    });
});

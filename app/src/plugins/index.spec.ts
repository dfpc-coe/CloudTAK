import { describe, it, expect, vi } from 'vitest';

vi.mock('../base/contact.ts', () => ({ default: {} }));
vi.mock('../base/chatroom.ts', () => ({ default: {} }));
vi.mock('./settings/MenuSettings.vue', () => ({ default: {} }));

import { corePlugins, installCorePlugins } from './index.ts';
import router, { hasPath } from '../router.ts';

describe('corePlugins', () => {
    it('have unique keys', () => {
        const keys = corePlugins.map((plugin) => plugin.menu.key);
        expect(new Set(keys).size).toBe(keys.length);
    });

    it('register the route each menu item points at', () => {
        const added: string[] = [];

        expect(hasPath(router, '/menu/features')).toBe(false);

        installCorePlugins({
            routes: { add: (route, parent) => router.addRoute(parent!, route) },
            menu: { add: (item) => added.push(item.key), remove: () => undefined }
        });

        expect(added).toEqual(corePlugins.map((plugin) => plugin.menu.key));

        for (const { menu } of corePlugins) {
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
        expect(corePlugins.map((plugin) => plugin.menu.key)).toEqual([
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
        ]) {
            expect(router.hasRoute(name), name).toBe(true);
        }
    });
});

import { describe, it, expect, vi } from 'vitest';

vi.mock('../base/contact.ts', () => ({ default: {} }));
vi.mock('../base/chatroom.ts', () => ({ default: {} }));
vi.mock('../components/CloudTAK/Menu/MenuSettings.vue', () => ({ default: {} }));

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
});

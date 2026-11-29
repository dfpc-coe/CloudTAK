import { describe, it, expect, vi } from 'vitest';

vi.mock('../base/contact.ts', () => ({ default: {} }));
vi.mock('../base/chatroom.ts', () => ({ default: {} }));

import { corePlugins } from './index.ts';
import router from '../router.ts';

describe('corePlugins', () => {
    it('have unique keys', () => {
        const keys = corePlugins.map((plugin) => plugin.menu.key);
        expect(new Set(keys).size).toBe(keys.length);
    });

    it('point at routes the router knows', () => {
        for (const { menu } of corePlugins) {
            if (menu.routeExternal) continue;
            expect(router.resolve(menu.route).matched.length, menu.key).toBeGreaterThan(0);
        }
    });
});

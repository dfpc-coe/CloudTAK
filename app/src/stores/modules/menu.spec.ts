import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ref } from 'vue';

const isNativePlatform = vi.fn(() => false);

vi.mock('../../utils/capacitor.ts', () => ({
    isNativePlatform: () => isNativePlatform()
}));

vi.mock('../../plugins/settings/MenuSettings.vue', () => ({ default: {} }));
vi.mock('../../base/profile.ts', () => ({ default: { get: vi.fn() } }));
vi.mock('../map.ts', () => ({ useMapStore: () => ({}) }));
vi.mock('../app.ts', () => ({ useAppStore: () => ({}) }));
const counts = vi.hoisted(() => ({
    chats: [] as Array<(count: number) => void>,
    contacts: [] as Array<(count: number) => void>
}));

vi.mock('../../base/contact.ts', () => ({
    default: { liveCount: () => ({ subscribe: (observer: { next: (count: number) => void }) => counts.contacts.push(observer.next) }) }
}));
vi.mock('../../base/chatroom.ts', () => ({
    default: { liveUnreadCount: () => ({ subscribe: (observer: { next: (count: number) => void }) => counts.chats.push(observer.next) }) }
}));

import Manager from './menu.ts';
import { installCorePlugins } from '../../plugins/index.ts';

class MenuManager extends Manager {
    constructor() {
        super();

        installCorePlugins({
            menu: {
                add: (item) => this.addMenuItem(item),
                remove: (key) => this.removeMenuItem(key)
            },
            routes: { add: () => undefined },
            controls: { add: () => undefined, remove: () => undefined },
            feature: { actions: { add: () => undefined, remove: () => undefined } },
            cot: { sections: { add: () => undefined, remove: () => undefined } },
            query: { add: () => undefined, remove: () => undefined }
        });
    }
}

describe('MenuManager.items', () => {
    beforeEach(() => {
        isNativePlatform.mockReturnValue(false);
    });

    it('includes external routes on the web', () => {
        const menu = new MenuManager();
        menu.isSystemAdmin.value = true;

        expect(menu.items.value.map((i) => i.key)).toContain('server');
    });

    it('lists a single features entry and ignores a stale devices preference', () => {
        const menu = new MenuManager();
        menu.preferenceOrder.value = [
            { key: 'devices', visibility: 'full' },
            { key: 'features', visibility: 'full' },
        ];

        const keys = menu.items.value.map((i) => i.key);
        expect(keys).not.toContain('devices');
        expect(keys[0]).toBe('features');
        expect(menu.items.value[0].route).toBe('/menu/features');
    });

    it('hides external routes on native platforms', () => {
        isNativePlatform.mockReturnValue(true);

        const menu = new MenuManager();
        menu.isSystemAdmin.value = true;
        menu.addMenuItem({
            key: 'plugin-external',
            label: 'Plugin',
            route: '/plugin',
            routeExternal: true,
            tooltip: 'Plugin',
            icon: { render: () => null }
        });

        const keys = menu.items.value.map((i) => i.key);
        expect(keys).not.toContain('server');
        expect(keys).not.toContain('plugin-external');
        expect(keys).toContain('settings');
    });

    const plugin = (key: string, extra = {}) => ({
        key,
        label: key,
        route: key,
        tooltip: key,
        icon: { render: () => null },
        ...extra
    });

    it('appends items without an order after the built-in items', () => {
        const menu = new MenuManager();
        menu.addMenuItem(plugin('first'));
        menu.addMenuItem(plugin('second'));

        const keys = menu.items.value.map((i) => i.key);
        expect(keys.slice(-3)).toEqual(['settings', 'first', 'second']);
    });

    it('places an ordered item among the built-in items', () => {
        const menu = new MenuManager();
        menu.addMenuItem(plugin('early', { order: 150 }));

        const keys = menu.items.value.map((i) => i.key);
        expect(keys.slice(0, 3)).toEqual(['features', 'early', 'overlays']);
    });

    it('keeps a saved order ahead of the default order', () => {
        const menu = new MenuManager();
        menu.preferenceOrder.value = [{ key: 'settings', visibility: 'full' }];
        menu.addMenuItem(plugin('early', { order: 150 }));

        const keys = menu.items.value.map((i) => i.key);
        expect(keys.slice(0, 3)).toEqual(['settings', 'features', 'early']);
    });

    it('replaces an item added twice and removes it by key', () => {
        const menu = new MenuManager();
        menu.addMenuItem(plugin('dup', { label: 'One' }));
        menu.addMenuItem(plugin('dup', { label: 'Two' }));

        const dups = menu.items.value.filter((i) => i.key === 'dup');
        expect(dups.map((i) => i.label)).toEqual(['Two']);

        menu.removeMenuItem('dup');
        expect(menu.items.value.map((i) => i.key)).not.toContain('dup');
    });

    it('resolves string, ref and getter badges', () => {
        const menu = new MenuManager();
        const count = ref<string | undefined>('1');
        let calls = 0;

        menu.addMenuItem(plugin('static', { badge: 'S' }));
        menu.addMenuItem(plugin('ref', { badge: count }));
        menu.addMenuItem(plugin('getter', { badge: () => String(++calls) }));

        const badge = (key: string) => menu.items.value.find((i) => i.key === key)?.badge;
        expect(badge('static')).toBe('S');
        expect(badge('ref')).toBe('1');
        expect(badge('getter')).toBe('1');

        count.value = '2';
        expect(badge('ref')).toBe('2');

        count.value = undefined;
        expect(badge('ref')).toBeUndefined();
    });

    it('follows the chat and contact counts', () => {
        const menu = new MenuManager();
        const badge = (key: string) => menu.items.value.find((i) => i.key === key)?.badge;

        expect(badge('chats')).toBeUndefined();
        expect(badge('contacts')).toBeUndefined();

        counts.chats.forEach((fn) => fn(3));
        counts.contacts.forEach((fn) => fn(120));

        expect(badge('chats')).toBe('3');
        expect(badge('contacts')).toBe('99+');
    });

    it('keeps sealed items when a plugin reuses and then removes their key', () => {
        const menu = new MenuManager();
        menu.seal();

        const keys = menu.items.value.map((i) => i.key);
        const label = () => menu.items.value.find((i) => i.key === 'history')?.label;

        menu.removeMenuItem('settings');
        expect(menu.items.value.map((i) => i.key)).toEqual(keys);

        menu.addMenuItem(plugin('history', { label: 'Plugin History' }));
        expect(label()).toBe('Plugin History');
        expect(menu.items.value.map((i) => i.key)).toEqual(keys);

        menu.removeMenuItem('history');
        expect(label()).toBe('History');
        expect(menu.items.value.map((i) => i.key)).toEqual(keys);
    });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { App } from 'vue';
import type { PluginAPI } from '../plugin.ts';
import type { Plugin } from './types.ts';

const store = vi.hoisted(() => ({
    pluginUrl: vi.fn(),
    listInstalledPlugins: vi.fn(),
    storePlugin: vi.fn(),
    removePlugin: vi.fn(),
    listDeclinedPlugins: vi.fn(),
    declinePlugin: vi.fn()
}));

const std = vi.hoisted(() => ({
    server: { GET: vi.fn() },
    getRuntimeToken: vi.fn()
}));

const capacitor = vi.hoisted(() => ({ addBackgroundStateListener: vi.fn(), isNativePlatform: vi.fn() }));

vi.mock('maplibre-gl', () => ({}));
vi.mock('@tak-ps/vue-tabler', () => ({}));
vi.mock('./utils/plugin-store.ts', () => store);
vi.mock('./utils/capacitor.ts', () => capacitor);
vi.mock('./std.ts', () => std);

const BUNDLE = 'data:text/javascript,' + encodeURIComponent(
    'export default { install: async () => ({ enable: async () => {}, disable: async () => {} }) }'
);

function manifest(overrides: Partial<Plugin> = {}): Plugin {
    return {
        id: '11111111-1111-4111-8111-111111111111',
        name: 'LiveWX',
        enabled: true,
        version: '1.0.0',
        sha256: 'aaa',
        cloudtak: null,
        ...overrides
    } as Plugin;
}

/** Answer the list with the plugins given and a lookup by id with `single` */
function serve(listed: Plugin[], single?: Plugin | number): void {
    std.server.GET.mockImplementation((path: string) => {
        if (path === '/api/plugin') {
            return Promise.resolve({ data: { total: listed.length, items: listed }, response: { status: 200 } });
        }

        if (typeof single === 'object') {
            return Promise.resolve({ data: single, response: { status: 200 } });
        }

        const status = single ?? 404;
        return Promise.resolve({ error: { message: 'Failed' }, response: { status } });
    });
}

async function loader(installed: Plugin | null = manifest()) {
    const mod = await import('./plugin-loader.ts');

    const api = { scoped: () => api } as unknown as PluginAPI;
    mod.initPluginLoader({} as App, api);

    store.listInstalledPlugins.mockResolvedValue(installed ? [installed] : []);
    if (installed) await mod.loadPlugin(installed);

    store.storePlugin.mockClear();

    return mod;
}

describe('plugin loader', () => {
    beforeEach(() => {
        vi.resetModules();
        vi.clearAllMocks();

        store.pluginUrl.mockResolvedValue(BUNDLE);
        store.storePlugin.mockResolvedValue(undefined);
        store.removePlugin.mockResolvedValue(undefined);
        store.listDeclinedPlugins.mockResolvedValue(new Set());
        store.declinePlugin.mockResolvedValue(undefined);
        capacitor.isNativePlatform.mockReturnValue(false);
        std.getRuntimeToken.mockResolvedValue('token');
        capacitor.addBackgroundStateListener.mockResolvedValue(() => undefined);

        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    it('records a plugin as installed when it is loaded', async () => {
        const mod = await import('./plugin-loader.ts');
        const api = { scoped: () => api } as unknown as PluginAPI;
        mod.initPluginLoader({} as App, api);

        await mod.loadPlugin(manifest());

        expect(store.storePlugin).toHaveBeenCalledWith(manifest());
        expect(mod.runningPlugins.get(manifest().id)).toEqual(manifest());
    });

    it('does not install a plugin this app cannot run', async () => {
        const mod = await loader(null);

        await expect(mod.loadPlugin(manifest({ cloudtak: '>=999.0.0' }))).rejects.toThrow(/requires CloudTAK/);
        expect(store.storePlugin).not.toHaveBeenCalled();
    });

    it('reports nothing when the server has the running bundle', async () => {
        const mod = await loader();
        serve([manifest()]);

        await mod.checkPlugins();

        expect(mod.pluginUpdates.size).toBe(0);
        expect(std.server.GET).toHaveBeenCalledTimes(1);
    });

    it('stores a bundle with a new sha256 for the next start, even when the version is unchanged', async () => {
        const mod = await loader();
        const latest = manifest({ sha256: 'bbb' });
        serve([latest]);

        await mod.checkPlugins();

        expect(store.storePlugin).toHaveBeenCalledWith(latest);
        expect(mod.pluginUpdates.get(latest.id)).toEqual({ plugin: latest, blocked: undefined });
        expect(mod.runningPlugins.get(latest.id)?.sha256).toBe('aaa');
    });

    it('keeps reporting an update that is stored but not yet running', async () => {
        const mod = await loader();
        const latest = manifest({ sha256: 'bbb' });
        serve([latest]);

        await mod.checkPlugins();
        store.listInstalledPlugins.mockResolvedValue([latest]);
        await mod.checkPlugins();

        expect(mod.pluginUpdates.has(latest.id)).toBe(true);
    });

    it('reports no update when the new bundle cannot be downloaded', async () => {
        const mod = await loader();
        serve([manifest({ sha256: 'bbb' })]);
        store.storePlugin.mockRejectedValue(new Error('offline'));

        await mod.checkPlugins();

        expect(store.removePlugin).not.toHaveBeenCalled();
        expect(mod.pluginUpdates.size).toBe(0);
        expect(mod.runningPlugins.has(manifest().id)).toBe(true);
    });

    it('does not store a bundle this app cannot run', async () => {
        const mod = await loader();
        serve([manifest({ sha256: 'bbb', cloudtak: '>=999.0.0' })]);

        await mod.checkPlugins();

        expect(store.storePlugin).not.toHaveBeenCalled();
        expect(mod.pluginUpdates.get(manifest().id)?.blocked).toMatch(/requires CloudTAK/);
    });

    it('loads the new bundle straight away when the installed one is not running', async () => {
        const mod = await loader(null);
        const latest = manifest({ sha256: 'bbb' });
        store.listInstalledPlugins.mockResolvedValue([manifest()]);
        serve([latest]);

        await mod.checkPlugins();

        expect(mod.runningPlugins.get(latest.id)?.sha256).toBe('bbb');
        expect(mod.pluginUpdates.size).toBe(0);
    });

    it('keeps a plugin when the server cannot be reached', async () => {
        const mod = await loader();
        std.server.GET.mockRejectedValue(new TypeError('Failed to fetch'));

        await mod.checkPlugins();

        expect(store.removePlugin).not.toHaveBeenCalled();
        expect(mod.runningPlugins.has(manifest().id)).toBe(true);
    });

    it('keeps a plugin missing from the list that the server still has', async () => {
        const mod = await loader();
        serve([], manifest());

        await mod.checkPlugins();

        expect(store.removePlugin).not.toHaveBeenCalled();
    });

    it('keeps a plugin when the lookup of one missing from the list fails', async () => {
        const mod = await loader();
        serve([], 500);

        await mod.checkPlugins();

        expect(store.removePlugin).not.toHaveBeenCalled();
    });

    it('unloads a plugin the server has removed', async () => {
        const mod = await loader();
        serve([], 404);

        await mod.checkPlugins();

        expect(store.removePlugin).toHaveBeenCalledWith(manifest().id);
        expect(mod.runningPlugins.size).toBe(0);
    });

    it('unloads a plugin the server has disabled', async () => {
        const mod = await loader();
        serve([], manifest({ enabled: false }));

        await mod.checkPlugins();

        expect(store.removePlugin).toHaveBeenCalledWith(manifest().id);
    });

    it('does not ask the server without a session', async () => {
        const mod = await loader();
        std.getRuntimeToken.mockResolvedValue(undefined);

        await mod.checkPlugins();

        expect(std.server.GET).not.toHaveBeenCalled();
    });

    it('loads a default plugin in a browser without asking', async () => {
        const mod = await loader(null);
        serve([manifest({ autoload: true }), manifest({ id: 'other', name: 'Other' })]);

        await mod.checkPlugins();

        expect([...mod.runningPlugins.keys()]).toEqual([manifest().id]);
        expect(store.storePlugin).toHaveBeenCalledWith(manifest({ autoload: true }));
        expect(mod.pluginOffers.size).toBe(0);
    });

    it('does not load a default plugin the user has declined', async () => {
        const mod = await loader(null);
        serve([manifest({ autoload: true })]);
        store.listDeclinedPlugins.mockResolvedValue(new Set([manifest().id]));

        await mod.checkPlugins();

        expect(mod.runningPlugins.size).toBe(0);
        expect(mod.pluginOffers.size).toBe(0);
    });

    it('does not load a default plugin this app cannot run', async () => {
        const mod = await loader(null);
        serve([manifest({ autoload: true, cloudtak: '>=999.0.0' })]);

        await mod.checkPlugins();

        expect(store.storePlugin).not.toHaveBeenCalled();
    });

    it('offers a default plugin on a native app and loads it once accepted', async () => {
        const mod = await loader(null);
        capacitor.isNativePlatform.mockReturnValue(true);
        serve([manifest({ autoload: true })]);

        await mod.checkPlugins();

        expect(mod.runningPlugins.size).toBe(0);
        expect(store.storePlugin).not.toHaveBeenCalled();
        expect([...mod.pluginOffers.keys()]).toEqual([manifest().id]);

        await mod.acceptPluginOffers();

        expect(mod.runningPlugins.has(manifest().id)).toBe(true);
        expect(mod.pluginOffers.size).toBe(0);
        expect(store.declinePlugin).not.toHaveBeenCalled();
    });

    it('records an offer that is turned down and loads nothing', async () => {
        const mod = await loader(null);
        capacitor.isNativePlatform.mockReturnValue(true);
        serve([manifest({ autoload: true })]);

        await mod.checkPlugins();
        await mod.declinePluginOffers();

        expect(store.declinePlugin).toHaveBeenCalledWith(manifest().id);
        expect(mod.pluginOffers.size).toBe(0);
        expect(mod.runningPlugins.size).toBe(0);
    });

    it('withdraws an offer the server no longer loads by default', async () => {
        const mod = await loader(null);
        capacitor.isNativePlatform.mockReturnValue(true);
        serve([manifest({ autoload: true })]);
        await mod.checkPlugins();

        serve([manifest()]);
        await mod.checkPlugins();

        expect(mod.pluginOffers.size).toBe(0);
    });

    it('records a plugin the user unloads as declined, but not one the server removes', async () => {
        const mod = await loader();
        serve([], 404);

        await mod.checkPlugins();
        expect(store.declinePlugin).not.toHaveBeenCalled();

        await mod.unloadPlugin(manifest().id, { declined: true });
        expect(store.declinePlugin).toHaveBeenCalledWith(manifest().id);
    });

    it('starts installed plugins from the device without waiting on the server', async () => {
        const mod = await loader(null);
        store.listInstalledPlugins.mockResolvedValue([manifest()]);
        std.server.GET.mockReturnValue(new Promise(() => undefined));

        void mod.startPlugins();

        await vi.waitFor(() => expect(mod.runningPlugins.has(manifest().id)).toBe(true));
    });
});

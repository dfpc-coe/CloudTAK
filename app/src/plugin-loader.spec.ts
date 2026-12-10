import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { App } from 'vue';
import type { PluginAPI } from '../plugin.ts';
import type { Plugin } from './types.ts';

const store = vi.hoisted(() => ({
    pluginUrl: vi.fn(),
    listStoredPlugins: vi.fn(),
    removeStoredPlugin: vi.fn(),
    stagePlugin: vi.fn()
}));

const pending = vi.hoisted(() => ({ feature: 0, subscription_feature: 0 }));

vi.mock('maplibre-gl', () => ({}));
vi.mock('@tak-ps/vue-tabler', () => ({}));
vi.mock('./utils/plugin-store.ts', () => store);
vi.mock('./utils/capacitor.ts', () => ({ addBackgroundStateListener: vi.fn() }));
vi.mock('./base/feature-outbox.ts', () => ({ isPendingFeature: vi.fn() }));
vi.mock('./std.ts', () => ({
    stdurl: (path: string) => new URL(path, 'http://localhost'),
    getRuntimeToken: () => Promise.resolve('token')
}));
vi.mock('./database.ts', () => ({
    db: {
        feature: { filter: () => ({ count: () => Promise.resolve(pending.feature) }) },
        subscription_feature: { filter: () => ({ count: () => Promise.resolve(pending.subscription_feature) }) }
    }
}));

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
        api_version: 1,
        cloudtak: null,
        ...overrides
    } as Plugin;
}

function serve(response: Plugin | number): void {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(typeof response === 'number'
        ? new Response('{}', { status: response })
        : new Response(JSON.stringify(response), { status: 200 })
    )));
}

async function loader(stored: Plugin | null = manifest()) {
    const mod = await import('./plugin-loader.ts');

    const api = { scoped: () => api } as unknown as PluginAPI;
    mod.initPluginLoader({} as App, api);

    store.listStoredPlugins.mockResolvedValue(stored ? [stored] : []);
    if (stored) await mod.loadPlugin(stored);

    return mod;
}

describe('plugin updates', () => {
    const reload = vi.fn();

    beforeEach(() => {
        vi.resetModules();
        vi.clearAllMocks();

        store.pluginUrl.mockResolvedValue(BUNDLE);
        store.stagePlugin.mockResolvedValue(true);
        store.removeStoredPlugin.mockResolvedValue(undefined);

        pending.feature = 0;
        pending.subscription_feature = 0;

        vi.stubGlobal('location', { reload });
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    });

    it('reports nothing when the server has the running bundle', async () => {
        const mod = await loader();
        serve(manifest());

        await mod.reconcilePlugins();

        expect(store.stagePlugin).not.toHaveBeenCalled();
        expect(mod.pluginUpdates.size).toBe(0);
    });

    it('stages a bundle with a new sha256, even when the version is unchanged', async () => {
        const mod = await loader();
        const latest = manifest({ sha256: 'bbb' });
        serve(latest);

        await mod.reconcilePlugins();

        expect(store.stagePlugin).toHaveBeenCalledWith(latest);
        expect(mod.pluginUpdates.get(latest.id)).toEqual({
            plugin: latest,
            staged: true,
            required: false,
            blocked: undefined
        });
        expect(mod.loadedPlugins.has(latest.id)).toBe(true);
    });

    it('keeps reporting an update that is staged but not yet running', async () => {
        const mod = await loader();
        const latest = manifest({ sha256: 'bbb' });
        serve(latest);

        await mod.reconcilePlugins();
        store.listStoredPlugins.mockResolvedValue([latest]);
        await mod.reconcilePlugins();

        expect(store.stagePlugin).toHaveBeenCalledTimes(1);
        expect(mod.pluginUpdates.get(latest.id)?.staged).toBe(true);
    });

    it('requires the update when the plugin API version is higher', async () => {
        const mod = await loader();
        serve(manifest({ sha256: 'bbb', api_version: 2 }));

        await mod.reconcilePlugins();

        expect(mod.pluginUpdates.get(manifest().id)?.required).toBe(true);
    });

    it('keeps the stored bundle when the new one cannot be downloaded', async () => {
        const mod = await loader();
        serve(manifest({ sha256: 'bbb' }));
        store.stagePlugin.mockRejectedValue(new Error('offline'));

        await mod.reconcilePlugins();

        expect(store.removeStoredPlugin).not.toHaveBeenCalled();
        expect(mod.pluginUpdates.get(manifest().id)?.staged).toBe(false);
        expect(mod.loadedPlugins.has(manifest().id)).toBe(true);
    });

    it('does not stage a bundle this app cannot run', async () => {
        const mod = await loader();
        serve(manifest({ sha256: 'bbb', cloudtak: '>=999.0.0' }));

        await mod.reconcilePlugins();

        expect(store.stagePlugin).not.toHaveBeenCalled();
        expect(mod.pluginUpdates.get(manifest().id)?.blocked).toMatch(/requires CloudTAK/);
    });

    it('loads the new bundle straight away when the stored one is not running', async () => {
        const mod = await loader(null);
        const latest = manifest({ sha256: 'bbb' });
        store.listStoredPlugins.mockResolvedValue([manifest()]);
        serve(latest);

        await mod.reconcilePlugins();

        expect(mod.loadedPlugins.has(latest.id)).toBe(true);
        expect(mod.pluginUpdates.size).toBe(0);
    });

    it('keeps a plugin when the server cannot be reached', async () => {
        const mod = await loader();
        vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))));

        await mod.reconcilePlugins();

        expect(store.removeStoredPlugin).not.toHaveBeenCalled();
        expect(mod.loadedPlugins.has(manifest().id)).toBe(true);
    });

    it('unloads a plugin the server has removed', async () => {
        const mod = await loader();
        serve(404);

        await mod.reconcilePlugins();

        expect(store.removeStoredPlugin).toHaveBeenCalledWith(manifest().id);
        expect(mod.loadedPlugins.size).toBe(0);
    });

    it('restarts onto staged updates', async () => {
        const mod = await loader();
        serve(manifest({ sha256: 'bbb' }));
        await mod.reconcilePlugins();

        await mod.applyPluginUpdates();

        expect(reload).toHaveBeenCalledTimes(1);
    });

    it('downloads an update that was not staged before restarting', async () => {
        const mod = await loader();
        serve(manifest({ sha256: 'bbb' }));
        store.stagePlugin.mockRejectedValueOnce(new Error('offline'));
        await mod.reconcilePlugins();

        await mod.applyPluginUpdates();

        expect(store.stagePlugin).toHaveBeenCalledTimes(2);
        expect(reload).toHaveBeenCalledTimes(1);
    });

    it('does not restart while changes are unsent', async () => {
        const mod = await loader();
        serve(manifest({ sha256: 'bbb' }));
        await mod.reconcilePlugins();
        pending.subscription_feature = 1;

        await expect(mod.applyPluginUpdates()).rejects.toThrow(/still being sent/);
        expect(reload).not.toHaveBeenCalled();
    });
});

import * as Vue from 'vue';
import * as VueRouter from 'vue-router';
import * as VueTabler from '@tak-ps/vue-tabler';
import * as MapLibre from 'maplibre-gl';
import satisfies from 'semver/functions/satisfies';
import { version } from '../package.json';
import type { PluginAPI, PluginStatic, PluginInstance, PluginIdentity } from '../plugin.ts';
import { server, getRuntimeToken } from './std.ts';
import type { Plugin } from './types.ts';
import { pluginUrl, listInstalledPlugins, storePlugin, removePlugin, listDeclinedPlugins, declinePlugin } from './utils/plugin-store.ts';
import { addBackgroundStateListener, isNativePlatform } from './utils/capacitor.ts';

const CHECK_TIMEOUT_MS = 30 * 1000;

let host: { app: Vue.App, api: PluginAPI } | undefined;
let enabled = false;

const instances = new Map<string, PluginInstance>();

/** Runtime plugins loaded in this session, by id, as the version each was loaded at */
export const runningPlugins = Vue.reactive(new Map<string, Plugin>());

export interface PluginUpdate {
    /** The version the server has */
    plugin: Plugin;
    /** Why this app cannot run it. Without one, the next start of the app runs it */
    blocked?: string;
}

/** Running plugins the server has a different bundle of, by id */
export const pluginUpdates = Vue.reactive(new Map<string, PluginUpdate>());

/**
 * Plugins the server loads by default that wait on the user to accept them, by id.
 * Only a native app offers: a browser loads them without asking
 */
export const pluginOffers = Vue.reactive(new Map<string, Plugin>());

export function initPluginLoader(app: Vue.App, api: PluginAPI): void {
    host = { app, api };

    // Modules a plugin bundle takes from the host instead of bundling, keyed by import specifier
    Object.assign(globalThis, {
        __CLOUDTAK__: {
            'vue': Vue,
            'vue-router': VueRouter,
            '@tak-ps/vue-tabler': VueTabler,
            'maplibre-gl': MapLibre
        }
    });
}

/** Enable or disable every installed plugin as the map loads and unloads */
export async function setPluginsEnabled(state: boolean): Promise<void> {
    enabled = state;

    for (const instance of instances.values()) {
        await (state ? instance.enable() : instance.disable());
    }
}

export async function installPlugin(id: string, plugin: PluginStatic, identity?: PluginIdentity): Promise<void> {
    if (!host) throw new Error('Plugin loader is not initialised');

    const instance = await plugin.install(host.app, identity ? host.api.scoped(identity) : host.api);
    if (enabled) await instance.enable();

    instances.set(id, instance);
}

/** Install the plugin on this device and run it - installing one is the user's consent to run it */
export async function loadPlugin(plugin: Plugin): Promise<void> {
    if (instances.has(plugin.id)) return;
    if (!plugin.sha256) throw new Error(`${plugin.name} has no bundle`);

    const reason = unsupported(plugin);
    if (reason) throw new Error(reason);

    await storePlugin(plugin);

    const mod = await import(/* @vite-ignore */ await pluginUrl(plugin)) as { default?: PluginStatic };
    if (typeof mod.default?.install !== 'function') {
        throw new Error(`${plugin.name} does not export a CloudTAK plugin`);
    }

    await installPlugin(plugin.id, mod.default, plugin);
    runningPlugins.set(plugin.id, plugin);
    pluginOffers.delete(plugin.id);
}

function unsupported(plugin: Plugin): string | undefined {
    if (plugin.cloudtak && !satisfies(version, plugin.cloudtak, { includePrerelease: true })) {
        return `${plugin.name} requires CloudTAK ${plugin.cloudtak}, this is ${version}`;
    }

    return undefined;
}

/**
 * @param opts.declined - The user is unloading it, so it is not loaded or offered by default again
 */
export async function unloadPlugin(id: string, opts: { declined?: boolean } = {}): Promise<void> {
    if (opts.declined) await declinePlugin(id);

    await removePlugin(id);

    runningPlugins.delete(id);
    pluginUpdates.delete(id);

    const instance = instances.get(id);
    if (!instance) return;

    instances.delete(id);

    await instance.disable();
}

let checking: Promise<void> | undefined;

/**
 * Ask the server about its plugins: unload the installed ones it has removed
 * or disabled, store the new bundle of those it has replaced, which the
 * next start of the app runs, and load or offer the ones it loads by default.
 * Never rejects, and a plugin is kept as it is whenever the server cannot be asked
 */
export function checkPlugins(): Promise<void> {
    checking ??= check()
        .catch((err: unknown) => { console.warn('Failed to check plugins', err); })
        .finally(() => { checking = undefined; });

    return checking;
}

async function check(): Promise<void> {
    if (!await getRuntimeToken()) return;

    const installed = await listInstalledPlugins();

    const signal = AbortSignal.timeout(CHECK_TIMEOUT_MS);

    const res = await server.GET('/api/plugin', {
        params: {
            query: { enabled: true, filter: '', limit: 100, page: 0, sort: 'name', order: 'asc' }
        },
        signal
    });

    if (res.error) throw new Error(res.error.message || 'Failed to list plugins');

    const listed = new Map(res.data.items.map((plugin) => [plugin.id, plugin]));

    for (const stored of installed) {
        try {
            const latest = listed.get(stored.id) ?? await fetchPlugin(stored.id, signal);

            if (!latest?.enabled) await unloadPlugin(stored.id);
            else await update(latest);
        } catch (err) {
            console.warn(`Failed to check plugin '${stored.name}'`, err);
        }
    }

    await autoload(res.data.items, new Set(installed.map((plugin) => plugin.id)));
}

async function autoload(listed: Plugin[], installed: Set<string>): Promise<void> {
    const declined = await listDeclinedPlugins();

    const wanted = listed.filter((plugin) => {
        return plugin.autoload
            && plugin.sha256
            && !installed.has(plugin.id)
            && !instances.has(plugin.id)
            && !declined.has(plugin.id)
            && !unsupported(plugin);
    });

    for (const id of pluginOffers.keys()) {
        if (!wanted.some((plugin) => plugin.id === id)) pluginOffers.delete(id);
    }

    for (const plugin of wanted) {
        if (isNativePlatform()) {
            pluginOffers.set(plugin.id, plugin);
            continue;
        }

        try {
            await loadPlugin(plugin);
        } catch (err) {
            console.warn(`Failed to load plugin '${plugin.name}'`, err);
        }
    }
}

/** Load every offered plugin. One that fails is offered again by the next check */
export async function acceptPluginOffers(): Promise<void> {
    for (const plugin of [...pluginOffers.values()]) {
        try {
            await loadPlugin(plugin);
        } catch (err) {
            console.error(`Failed to load plugin '${plugin.name}'`, err);
        }

        pluginOffers.delete(plugin.id);
    }
}

/** Turn down every offered plugin for good. Each can still be loaded from the Plugins settings */
export async function declinePluginOffers(): Promise<void> {
    for (const id of [...pluginOffers.keys()]) {
        await declinePlugin(id);
        pluginOffers.delete(id);
    }
}

/** The server's record of a plugin, or undefined once it has none */
async function fetchPlugin(id: string, signal: AbortSignal): Promise<Plugin | undefined> {
    const res = await server.GET('/api/plugin/{:plugin}', {
        params: { path: { ':plugin': id } },
        signal
    });

    if (res.response.status === 404) return undefined;
    if (res.error) throw new Error(res.error.message || 'Failed to get plugin');

    return res.data;
}

async function update(latest: Plugin): Promise<void> {
    if (!latest.sha256) return;

    const blocked = unsupported(latest);

    if (!blocked) {
        if (instances.has(latest.id)) await storePlugin(latest);
        else await loadPlugin(latest);
    }

    if (runningPlugins.get(latest.id)?.sha256 === latest.sha256) {
        pluginUpdates.delete(latest.id);
    } else if (runningPlugins.has(latest.id)) {
        pluginUpdates.set(latest.id, { plugin: latest, blocked });
    }
}

/**
 * Load every installed plugin from the device, then check them against the
 * server now and each time the app returns to the foreground. Never
 * rejects, so that the app can start without waiting on it
 */
export async function startPlugins(): Promise<void> {
    try {
        for (const plugin of await listInstalledPlugins()) {
            try {
                await loadPlugin(plugin);
            } catch (err) {
                console.error(`Failed to load plugin '${plugin.name}'`, err);
            }
        }

        await checkPlugins();

        await addBackgroundStateListener((isBackgrounded) => {
            if (!isBackgrounded) void checkPlugins();
        });
    } catch (err) {
        console.error('Failed to start plugins', err);
    }
}

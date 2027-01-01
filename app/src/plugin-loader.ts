import * as Vue from 'vue';
import * as VueRouter from 'vue-router';
import * as VueTabler from '@tak-ps/vue-tabler';
import * as MapLibre from 'maplibre-gl';
import satisfies from 'semver/functions/satisfies';
import { version } from '../package.json';
import type { PluginAPI, PluginStatic, PluginInstance, PluginIdentity } from '../plugin.ts';
import { server, getRuntimeToken } from './std.ts';
import type { Plugin } from './types.ts';
import { pluginUrl, listInstalledPlugins, storePlugin, removePlugin } from './utils/plugin-store.ts';
import { addBackgroundStateListener } from './utils/capacitor.ts';

const CHECK_TIMEOUT_MS = 30 * 1000;

let host: { app: Vue.App, api: PluginAPI } | undefined;
let enabled = false;

const instances = new Map<string, { instance: PluginInstance, api: PluginAPI }>();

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

    for (const { instance, api } of instances.values()) {
        if (state) {
            await instance.enable();
        } else {
            await disable(instance, api);
        }
    }
}

async function disable(instance: PluginInstance, api: PluginAPI): Promise<void> {
    try {
        await instance.disable();
    } finally {
        api.release();
    }
}

export async function installPlugin(id: string, plugin: PluginStatic, identity?: PluginIdentity): Promise<void> {
    if (!host) throw new Error('Plugin loader is not initialised');

    const api = host.api.scoped(identity);
    const instance = await plugin.install(host.app, api);
    if (enabled) await instance.enable();

    instances.set(id, { instance, api });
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
}

function unsupported(plugin: Plugin): string | undefined {
    if (plugin.cloudtak && !satisfies(version, plugin.cloudtak, { includePrerelease: true })) {
        return `${plugin.name} requires CloudTAK ${plugin.cloudtak}, this is ${version}`;
    }

    return undefined;
}

export async function unloadPlugin(id: string): Promise<void> {
    await removePlugin(id);

    runningPlugins.delete(id);
    pluginUpdates.delete(id);

    const running = instances.get(id);
    if (!running) return;

    instances.delete(id);

    await disable(running.instance, running.api);
}

/** Unload every runtime plugin, resolving true when any had been running */
export async function unloadPlugins(): Promise<boolean> {
    const ids = Array.from(runningPlugins.keys());

    for (const id of ids) {
        try {
            await unloadPlugin(id);
        } catch (err) {
            console.warn(`Failed to unload plugin '${id}'`, err);
        }
    }

    return ids.length > 0;
}

let checking: Promise<void> | undefined;

/**
 * Ask the server about the installed plugins: unload those it has removed
 * or disabled and store the new bundle of those it has replaced, which the
 * next start of the app runs. Never rejects, and a plugin is kept as it is
 * whenever the server cannot be asked
 */
export function checkPlugins(): Promise<void> {
    checking ??= check()
        .catch((err: unknown) => { console.warn('Failed to check plugins', err); })
        .finally(() => { checking = undefined; });

    return checking;
}

async function check(): Promise<void> {
    const installed = await listInstalledPlugins();
    if (!installed.length || !await getRuntimeToken()) return;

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

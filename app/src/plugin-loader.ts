import * as Vue from 'vue';
import * as VueRouter from 'vue-router';
import * as VueTabler from '@tak-ps/vue-tabler';
import * as MapLibre from 'maplibre-gl';
import satisfies from 'semver/functions/satisfies';
import { version } from '../package.json';
import type { PluginAPI, PluginStatic, PluginInstance, PluginIdentity } from '../plugin.ts';
import { stdurl, getRuntimeToken } from './std.ts';
import type { Plugin } from './types.ts';
import { pluginUrl, listStoredPlugins, removeStoredPlugin, stagePlugin } from './utils/plugin-store.ts';
import { addBackgroundStateListener } from './utils/capacitor.ts';
import { isPendingFeature } from './base/feature-outbox.ts';
import { db } from './database.ts';

const CHECK_INTERVAL_MS = 20 * 60 * 1000;
const CHECK_THROTTLE_MS = 60 * 1000;

let host: { app: Vue.App, api: PluginAPI } | undefined;
let enabled = false;

const instances = new Map<string, PluginInstance>();

/** Manifest of each runtime plugin as it was loaded in this session */
const running = new Map<string, Plugin>();

export interface PluginUpdate {
    /** The version the server has */
    plugin: Plugin;
    /** Stored on the device, so the next start of the app runs it */
    staged: boolean;
    /** The running version was built for an older plugin API */
    required: boolean;
    /** Why this app cannot run the new version, when it cannot */
    blocked?: string;
}

/** Runtime plugins running a bundle the server has since replaced, by id */
export const pluginUpdates = Vue.reactive(new Map<string, PluginUpdate>());

/** Ids of the runtime plugins loaded in this session */
export const loadedPlugins = Vue.reactive(new Set<string>());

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

export async function loadPlugin(plugin: Plugin): Promise<void> {
    if (instances.has(plugin.id)) return;
    if (!plugin.sha256) throw new Error(`${plugin.name} has no bundle`);

    const reason = unsupported(plugin);
    if (reason) throw new Error(reason);

    const mod = await import(/* @vite-ignore */ await pluginUrl(plugin)) as { default?: PluginStatic };
    if (typeof mod.default?.install !== 'function') {
        throw new Error(`${plugin.name} does not export a CloudTAK plugin`);
    }

    await installPlugin(plugin.id, mod.default, plugin);
    running.set(plugin.id, plugin);
    loadedPlugins.add(plugin.id);
}

function unsupported(plugin: Plugin): string | undefined {
    if (plugin.cloudtak && !satisfies(version, plugin.cloudtak, { includePrerelease: true })) {
        return `${plugin.name} requires CloudTAK ${plugin.cloudtak}, this is ${version}`;
    }

    return undefined;
}

export async function unloadPlugin(id: string): Promise<void> {
    await removeStoredPlugin(id);

    running.delete(id);
    pluginUpdates.delete(id);

    const instance = instances.get(id);
    if (!instance) return;

    instances.delete(id);
    loadedPlugins.delete(id);

    await instance.disable();
}

let reconciling: Promise<void> | undefined;
let reconciled = 0;

/**
 * Unload and delete stored plugins the server has removed or disabled,
 * and download the new bundle of those it has replaced.
 * A plugin is kept as it is whenever the server cannot be asked
 */
export function reconcilePlugins(): Promise<void> {
    reconciling ??= reconcile().finally(() => {
        reconciling = undefined;
        reconciled = Date.now();
    });

    return reconciling;
}

async function reconcile(): Promise<void> {
    const token = await getRuntimeToken();
    if (!token) return;

    for (const stored of await listStoredPlugins()) {
        try {
            const res = await fetch(stdurl(`/api/plugin/${stored.id}`), {
                headers: { Authorization: `Bearer ${token}` }
            });

            if (res.status === 404) {
                await unloadPlugin(stored.id);
            } else if (res.ok) {
                const latest = await res.json() as Plugin;

                if (latest.enabled === false) await unloadPlugin(stored.id);
                else await update(stored, latest);
            }
        } catch (err) {
            console.warn(`Failed to check plugin '${stored.name}'`, err);
        }
    }
}

async function update(stored: Plugin, latest: Plugin): Promise<void> {
    if (!latest.sha256) return;

    const current = running.get(stored.id) ?? stored;
    const blocked = unsupported(latest);

    let staged = latest.sha256 === stored.sha256;
    if (!staged && !blocked) {
        try {
            staged = await stagePlugin(latest);
        } catch (err) {
            console.warn(`Failed to download the update of plugin '${latest.name}'`, err);
        }
    }

    if (staged && !instances.has(stored.id)) {
        try {
            await loadPlugin(latest);
        } catch (err) {
            console.error(`Failed to load plugin '${latest.name}'`, err);
        }
    }

    if (latest.sha256 === (running.get(stored.id) ?? current).sha256) {
        pluginUpdates.delete(stored.id);
    } else {
        pluginUpdates.set(stored.id, {
            plugin: latest,
            staged,
            required: latest.api_version > current.api_version,
            blocked
        });
    }
}

async function hasUnsentChanges(): Promise<boolean> {
    const pending = await Promise.all([
        db.feature.filter(isPendingFeature).count(),
        db.subscription_feature.filter(isPendingFeature).count()
    ]);

    return pending.some((count) => count > 0);
}

/**
 * Restart the app onto the new bundle of every plugin with an update.
 * Rejects, leaving the app running, while the user has unsent changes
 * or when no new bundle could be downloaded
 */
export async function applyPluginUpdates(): Promise<void> {
    if (await hasUnsentChanges()) {
        throw new Error('Changes are still being sent to the server, try again once they have synced');
    }

    for (const pending of pluginUpdates.values()) {
        if (!pending.staged && !pending.blocked) {
            pending.staged = await stagePlugin(pending.plugin);
        }
    }

    if (!Array.from(pluginUpdates.values()).some((pending) => pending.staged)) {
        throw new Error('No plugin update is ready to install');
    }

    window.location.reload();
}

/** Reconcile unless the server was asked moments ago */
export function checkPluginUpdates(): void {
    if (Date.now() - reconciled >= CHECK_THROTTLE_MS) void reconcilePlugins();
}

/**
 * Check for plugin updates when the app returns to the foreground or
 * regains focus or its network, and on a slow timer. Returns a function that stops it
 */
export async function watchPluginUpdates(): Promise<() => void> {
    const timer = setInterval(checkPluginUpdates, CHECK_INTERVAL_MS);
    window.addEventListener('focus', checkPluginUpdates);
    window.addEventListener('online', checkPluginUpdates);

    const removeBackgroundListener = await addBackgroundStateListener((isBackgrounded) => {
        if (!isBackgrounded) checkPluginUpdates();
    });

    return () => {
        clearInterval(timer);
        window.removeEventListener('focus', checkPluginUpdates);
        window.removeEventListener('online', checkPluginUpdates);
        removeBackgroundListener();
    };
}

/** Load every plugin stored on the device - storing one is the user's consent to run it */
export async function autoloadPlugins(): Promise<void> {
    for (const plugin of await listStoredPlugins()) {
        try {
            await loadPlugin(plugin);
        } catch (err) {
            console.error(`Failed to load plugin '${plugin.name}'`, err);
        }
    }
}

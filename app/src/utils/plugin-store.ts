/*
* Plugins installed on this device. The database row of a plugin is the
* record of what runs when the app starts. Its bundle is kept beside it so
* that it loads without a connection: the app's data directory on iOS and
* Android, the Origin Private File System in a browser
*/

import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { stdurl, getRuntimeToken } from '../std.ts';
import type { Plugin } from '../types.ts';
import { db } from '../database.ts';

const PLUGINS_DIR = 'Plugins';
const MANIFEST = 'plugin.json';

/**
 * One directory per plugin id holding its bundle.
 * Every method rejects when what it is asked for is not stored
 */
interface PluginFiles {
    ids(): Promise<string[]>;
    names(id: string): Promise<string[]>;
    read(id: string, name: string): Promise<string>;
    write(id: string, name: string, data: string): Promise<void>;
    /** URL the file can be imported from */
    url(id: string, name: string): Promise<string>;
    remove(id: string): Promise<void>;
    removeFile(id: string, name: string): Promise<void>;
}

function nativePath(...parts: string[]) {
    return {
        directory: Directory.Data,
        path: [PLUGINS_DIR, ...parts].join('/')
    };
}

const native: PluginFiles = {
    async ids() {
        const { files } = await Filesystem.readdir(nativePath());
        return files.filter((file) => file.type === 'directory').map((file) => file.name);
    },

    async names(id) {
        const { files } = await Filesystem.readdir(nativePath(id));
        return files.filter((file) => file.type === 'file').map((file) => file.name);
    },

    async read(id, name) {
        const { data } = await Filesystem.readFile({ ...nativePath(id, name), encoding: Encoding.UTF8 });
        return String(data);
    },

    async write(id, name, data) {
        await Filesystem.writeFile({ ...nativePath(id, name), data, encoding: Encoding.UTF8, recursive: true });
    },

    async url(id, name) {
        const { uri } = await Filesystem.stat(nativePath(id, name));
        return Capacitor.convertFileSrc(uri);
    },

    async remove(id) {
        await Filesystem.rmdir({ ...nativePath(id), recursive: true });
    },

    async removeFile(id, name) {
        await Filesystem.deleteFile(nativePath(id, name));
    }
};

async function opfsDir(id?: string, create = false): Promise<FileSystemDirectoryHandle> {
    const root = await navigator.storage.getDirectory();
    const plugins = await root.getDirectoryHandle(PLUGINS_DIR, { create });

    return id ? plugins.getDirectoryHandle(id, { create }) : plugins;
}

async function opfsFile(id: string, name: string): Promise<File> {
    const dir = await opfsDir(id);
    return (await dir.getFileHandle(name)).getFile();
}

const opfs: PluginFiles = {
    async ids() {
        const ids: string[] = [];
        for await (const entry of (await opfsDir()).values()) {
            if (entry.kind === 'directory') ids.push(entry.name);
        }

        return ids;
    },

    async names(id) {
        const names: string[] = [];
        for await (const entry of (await opfsDir(id)).values()) {
            if (entry.kind === 'file') names.push(entry.name);
        }

        return names;
    },

    async read(id, name) {
        return (await opfsFile(id, name)).text();
    },

    async write(id, name, data) {
        const dir = await opfsDir(id, true);
        const writable = await (await dir.getFileHandle(name, { create: true })).createWritable();

        try {
            await writable.write(data);
        } finally {
            await writable.close();
        }
    },

    async url(id, name) {
        return URL.createObjectURL(new Blob([await opfsFile(id, name)], { type: 'text/javascript' }));
    },

    async remove(id) {
        await (await opfsDir()).removeEntry(id, { recursive: true });
    },

    async removeFile(id, name) {
        await (await opfsDir(id)).removeEntry(name);
    }
};

function supportsOpfs(): boolean {
    return typeof navigator !== 'undefined'
        && typeof navigator.storage?.getDirectory === 'function'
        && typeof FileSystemFileHandle !== 'undefined'
        && 'createWritable' in FileSystemFileHandle.prototype;
}

function store(): PluginFiles | undefined {
    if (Capacitor.isNativePlatform()) return native;
    if (supportsOpfs()) return opfs;
    return undefined;
}

const missing = () => undefined;

function bundleName(plugin: Plugin): string {
    return `${plugin.sha256}.js`;
}

function bundleUrl(plugin: Plugin): URL {
    const url = stdurl(`/api/plugin/${plugin.id}/bundle`);
    url.searchParams.set('sha256', String(plugin.sha256));
    return url;
}

async function sha256(text: string): Promise<string> {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function download(plugin: Plugin): Promise<string> {
    const token = await getRuntimeToken();
    const res = await fetch(bundleUrl(plugin), {
        headers: token ? { Authorization: `Bearer ${token}` } : {}
    });

    if (!res.ok) throw new Error(`Failed to download ${plugin.name}: ${res.status}`);

    const source = await res.text();
    if (await sha256(source) !== plugin.sha256) {
        throw new Error(`${plugin.name} bundle does not match its sha256`);
    }

    return source;
}

let adopted: Promise<void> | undefined;

// Installs recorded as a manifest file beside the bundle move into the database
async function adopt(files: PluginFiles): Promise<void> {
    for (const id of await files.ids().catch(() => [])) {
        const manifest = await files.read(id, MANIFEST).catch(missing);
        if (manifest === undefined) continue;

        try {
            const plugin = JSON.parse(manifest) as Plugin;
            if (!await db.plugin.get(plugin.id)) await db.plugin.put(plugin);
        } catch (err) {
            if (!(err instanceof SyntaxError)) throw err;
        }

        await files.removeFile(id, MANIFEST).catch(missing);
    }
}

/**
 * Plugins that run when the app starts
 */
export async function listInstalledPlugins(): Promise<Plugin[]> {
    const files = store();
    if (files) {
        await (adopted ??= adopt(files).catch((err) => {
            console.warn('Failed to read stored plugin manifests', err);
        }));
    }

    const plugins = await db.plugin.toArray();

    return plugins.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Record the version given as the one that runs when the app starts,
 * downloading and verifying its bundle wherever the platform can keep one.
 * Other bundles of the plugin are only deleted once the record is written
 */
export async function storePlugin(plugin: Plugin): Promise<void> {
    const files = store();
    const name = bundleName(plugin);
    const names = files ? await files.names(plugin.id).catch(() => []) : [];

    if (files && !names.includes(name)) {
        await files.write(plugin.id, name, await download(plugin));
    }

    await db.plugin.put({ ...plugin });
    await db.plugin_declined.delete(plugin.id);

    for (const stale of names) {
        if (stale !== name) await files?.removeFile(plugin.id, stale).catch(missing);
    }
}

/**
 * URL the bundle of an installed plugin can be imported from. A platform
 * with nowhere to keep bundles downloads it each time
 */
export async function pluginUrl(plugin: Plugin): Promise<string> {
    const files = store();
    if (files) return files.url(plugin.id, bundleName(plugin));

    return URL.createObjectURL(new Blob([await download(plugin)], { type: 'text/javascript' }));
}

export async function removePlugin(id: string): Promise<void> {
    await db.plugin.delete(id);
    await store()?.remove(id).catch(missing);
}

/**
 * Ids of the plugins the user has turned down or unloaded on this device,
 * which are never loaded or offered by default again
 */
export async function listDeclinedPlugins(): Promise<Set<string>> {
    return new Set(await db.plugin_declined.toCollection().primaryKeys());
}

export async function declinePlugin(id: string): Promise<void> {
    await db.plugin_declined.put({ id });
}

/**
 * Delete every stored bundle
 */
export async function clearPluginFiles(): Promise<void> {
    const files = store();
    if (!files) return;

    for (const id of await files.ids().catch(() => [])) {
        await files.remove(id).catch(missing);
    }
}

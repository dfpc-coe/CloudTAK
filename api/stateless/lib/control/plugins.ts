import Stream from 'node:stream';
import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { sql } from 'drizzle-orm';
import type { InferSelectModel } from 'drizzle-orm';
import Err from '@openaddresses/batch-error';
import type { GenericListInput } from '@openaddresses/batch-generic';
import { AuthUserAccess } from '../../../common/auth.js';
import type { AuthUser } from '../../../common/auth.js';
import S3 from '../../../common/aws/s3.js';
import type { Plugin } from '../../../common/schema.js';
import type ConfigStateless from '../../config.js';
import { readUpload } from '../plugin-bundle.js';

type PluginRow = InferSelectModel<typeof Plugin>;

const SETTING_MAX_BYTES = 1024 * 1024;
const SETTINGS_MAX_BYTES = 5 * 1024 * 1024;
const SETTINGS_MAX_KEYS = 1000;

export default class PluginControl {
    config: ConfigStateless;

    constructor(config: ConfigStateless) {
        this.config = config;
    }

    #bundleKey(id: string, version: string): string {
        return `plugin/${id}/${version}/index.js`;
    }

    /** Only System Administrators are shown disabled Plugins */
    async list(user: AuthUser, query: Omit<GenericListInput, 'where'> & {
        filter: string;
        enabled?: boolean;
    }) {
        return await this.config.models.Plugin.filtered({
            ...query,
            enabled: user.access === AuthUserAccess.ADMIN ? query.enabled : true,
        });
    }

    /** A disabled Plugin does not exist as far as anyone but a System Administrator is concerned */
    async from(user: AuthUser, id: string): Promise<PluginRow> {
        const plugin = await this.config.models.Plugin.from(id);

        if (!plugin.enabled && user.access !== AuthUserAccess.ADMIN) {
            throw new Err(404, null, 'Plugin Not Found');
        }

        return plugin;
    }

    async update(id: string, input: { enabled?: boolean; autoload?: boolean }): Promise<PluginRow> {
        const existing = await this.config.models.Plugin.from(id);

        if (input.enabled && !existing.sha256) {
            throw new Err(400, null, 'A bundle must be uploaded before a Plugin can be enabled');
        }

        return await this.config.models.Plugin.commit(existing.id, {
            enabled: input.enabled,
            autoload: input.autoload,
            updated: sql`Now()`,
        });
    }

    async delete(id: string): Promise<void> {
        const plugin = await this.config.models.Plugin.from(id);

        await S3.del(`plugin/${plugin.id}/`, { recurse: true });
        await this.config.models.Plugin.delete(plugin.id);
    }

    /** Create the Plugin named in the uploaded bundle's manifest or replace its current version */
    async upload(user: AuthUser, req: IncomingMessage): Promise<PluginRow> {
        const { manifest, index } = await readUpload(req);

        const existing = await this.config.models.Plugin.byName(manifest.name);

        if (existing?.version === manifest.version) {
            throw new Err(400, null, `${manifest.name} ${manifest.version} has already been uploaded`);
        }

        const id = existing?.id ?? randomUUID();
        const key = this.#bundleKey(id, manifest.version);

        const fields = {
            description: manifest.description ?? '',
            author: manifest.author ?? '',
            license: manifest.license ?? '',
            homepage: manifest.homepage ?? '',
            logo: manifest.logo ?? null,
            cloudtak: manifest.cloudtak ?? null,
            version: manifest.version,
            sha256: manifest.sha256,
            size: index.length,
            username: user.email,
        };

        await S3.put(key, Stream.Readable.from([index]));

        let plugin;
        try {
            plugin = existing
                ? await this.config.models.Plugin.commit(id, { ...fields, updated: sql`Now()` })
                : await this.config.models.Plugin.generate({ id, name: manifest.name, ...fields });
        } catch (err) {
            await S3.del(key);
            throw err;
        }

        if (existing?.version) await S3.del(this.#bundleKey(id, existing.version));

        return plugin;
    }

    /**
     * @param sha256 - When given, the bundle must still be this one
     */
    async bundle(plugin: PluginRow, sha256?: string) {
        if (!plugin.version || !plugin.sha256) {
            throw new Err(404, null, 'Plugin has no bundle');
        }

        if (sha256 && sha256 !== plugin.sha256) {
            throw new Err(404, null, 'Plugin bundle has changed');
        }

        return {
            sha256: plugin.sha256,
            get: () => S3.getObject(this.#bundleKey(plugin.id, String(plugin.version))),
        };
    }

    async settings(plugin: PluginRow) {
        const items = await this.config.models.PluginSetting.summaries(plugin.id);

        return {
            total: items.length,
            size: items.reduce((size, item) => size + item.size, 0),
            limit: SETTINGS_MAX_BYTES,
            items,
        };
    }

    async setting(plugin: PluginRow, key: string) {
        const setting = await this.config.models.PluginSetting.get(plugin.id, key);

        if (!setting) throw new Err(404, null, 'Plugin Setting Not Found');

        return { ...setting, value: JSON.parse(setting.value) as unknown };
    }

    async putSetting(user: AuthUser, plugin: PluginRow, key: string, input: unknown) {
        const value = JSON.stringify(input);
        if (value === undefined) throw new Err(400, null, 'A value is required');

        const size = Buffer.byteLength(value);
        if (size > SETTING_MAX_BYTES) {
            throw new Err(400, null, `Value is ${size} bytes, the limit is ${SETTING_MAX_BYTES} bytes`);
        }

        const setting = await this.config.models.PluginSetting.put({
            plugin: plugin.id,
            key,
            value,
            size,
            username: user.email,
        }, (used) => {
            if (used.keys >= SETTINGS_MAX_KEYS) {
                throw new Err(400, null, `A Plugin can store at most ${SETTINGS_MAX_KEYS} keys`);
            }

            if (used.size + size > SETTINGS_MAX_BYTES) {
                throw new Err(400, null, `Value would bring the Plugin to ${used.size + size} bytes, the limit is ${SETTINGS_MAX_BYTES} bytes`);
            }
        });

        return { ...setting, value: JSON.parse(setting.value) as unknown };
    }

    async deleteSetting(plugin: PluginRow, key: string): Promise<void> {
        if (!await this.config.models.PluginSetting.remove(plugin.id, key)) {
            throw new Err(404, null, 'Plugin Setting Not Found');
        }
    }
}

import Stream from 'node:stream';
import { randomUUID } from 'node:crypto';
import { Type } from '@sinclair/typebox';
import { sql, eq, and, ne } from 'drizzle-orm';
import Schema from '@openaddresses/batch-schema';
import Err from '@openaddresses/batch-error';
import { Param } from '@openaddresses/batch-generic';
import Auth, { AuthUserAccess } from '../../common/auth.js';
import S3 from '../../common/aws/s3.js';
import type ConfigStateless from '../config.js';
import { Plugin, PluginSetting } from '../../common/schema.js';
import { PluginResponse, PluginSettingKey, PluginSettingSummary, PluginSettingResponse, StandardResponse } from '../../common/types.js';
import * as Default from '../lib/limits.js';
import { readUpload, PLUGIN_API_VERSION } from '../lib/plugin-bundle.js';

function bundleKey(id: string, version: string): string {
    return `plugin/${id}/${version}/index.js`;
}

const SETTING_MAX_BYTES = 1024 * 1024;
const SETTINGS_MAX_BYTES = 5 * 1024 * 1024;
const SETTINGS_MAX_KEYS = 1000;

const settingSummary = {
    key: PluginSetting.key,
    created: PluginSetting.created,
    updated: PluginSetting.updated,
    size: PluginSetting.size,
    username: PluginSetting.username,
};

// Selected as text because the jsonb column type re-parses string values
const settingColumns = {
    ...settingSummary,
    value: sql<string>`${PluginSetting.value}::TEXT`,
};

export default async function router(schema: Schema, config: ConfigStateless) {
    async function visiblePlugin(req: Parameters<typeof Auth.as_user>[1], id: string) {
        const user = await Auth.as_user(config, req);
        const plugin = await config.models.Plugin.from(id);

        if (!plugin.enabled && user.access !== AuthUserAccess.ADMIN) {
            throw new Err(404, null, 'Plugin Not Found');
        }

        return { user, plugin };
    }

    await schema.get('/plugin', {
        name: 'List Plugins',
        group: 'Plugin',
        description: 'List Plugins. Only System Administrators are shown disabled Plugins',
        query: Type.Object({
            limit: Default.Limit,
            page: Default.Page,
            order: Default.Order,
            sort: Type.String({
                default: 'name',
                enum: Object.keys(Plugin),
            }),
            filter: Default.Filter,
            enabled: Type.Optional(Type.Boolean({
                description: 'Filter by enabled state',
            })),
        }),
        res: Type.Object({
            total: Type.Integer(),
            items: Type.Array(PluginResponse),
        }),
    }, async (req, res) => {
        try {
            const user = await Auth.as_user(config, req);

            const enabled = user.access === AuthUserAccess.ADMIN ? req.query.enabled : true;

            const list = await config.models.Plugin.list({
                limit: req.query.limit,
                page: req.query.page,
                order: req.query.order,
                sort: req.query.sort,
                where: sql`
                    name ~* ${req.query.filter}
                    AND (${Param(enabled)}::BOOLEAN IS NULL OR ${Param(enabled)}::BOOLEAN = enabled)
                `,
            });

            res.json(list);
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/plugin/:plugin', {
        name: 'Get Plugin',
        group: 'Plugin',
        description: 'Get a Plugin',
        params: Type.Object({
            plugin: Type.String({ format: 'uuid' }),
        }),
        res: PluginResponse,
    }, async (req, res) => {
        try {
            const user = await Auth.as_user(config, req);

            const plugin = await config.models.Plugin.from(req.params.plugin);

            if (!plugin.enabled && user.access !== AuthUserAccess.ADMIN) {
                throw new Err(404, null, 'Plugin Not Found');
            }

            res.json(plugin);
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.patch('/plugin/:plugin', {
        name: 'Update Plugin',
        group: 'Plugin',
        description: 'Enable or disable a Plugin',
        params: Type.Object({
            plugin: Type.String({ format: 'uuid' }),
        }),
        body: Type.Object({
            enabled: Type.Optional(Type.Boolean()),
        }),
        res: PluginResponse,
        security: Auth.security({ admin: true }),
    }, async (req, res) => {
        try {
            await Auth.as_user(config, req);

            const existing = await config.models.Plugin.from(req.params.plugin);

            if (req.body.enabled && !existing.sha256) {
                throw new Err(400, null, 'A bundle must be uploaded before a Plugin can be enabled');
            }

            const plugin = await config.models.Plugin.commit(existing.id, {
                ...req.body,
                updated: sql`Now()`,
            });

            res.json(plugin);
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.delete('/plugin/:plugin', {
        name: 'Delete Plugin',
        group: 'Plugin',
        description: 'Delete a Plugin, its bundles and its settings',
        params: Type.Object({
            plugin: Type.String({ format: 'uuid' }),
        }),
        res: StandardResponse,
        security: Auth.security({ admin: true }),
    }, async (req, res) => {
        try {
            await Auth.as_user(config, req);

            const plugin = await config.models.Plugin.from(req.params.plugin);

            await S3.del(`plugin/${plugin.id}/`, { recurse: true });
            await config.models.Plugin.delete(plugin.id);

            res.json({
                status: 200,
                message: 'Plugin Deleted',
            });
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.post('/plugin/bundle', {
        name: 'Upload Bundle',
        group: 'Plugin',
        description: 'Upload a Plugin bundle as a .tar.gz containing manifest.json and index.js. Creates the Plugin named in the manifest or replaces its current version',
        body: {
            'multipart/form-data': true,
        },
        res: PluginResponse,
        security: Auth.security({ admin: true }),
    }, async (req, res) => {
        try {
            const user = await Auth.as_user(config, req);

            const { manifest, index } = await readUpload(req);

            const existing = (await config.models.Plugin.list({
                limit: 1,
                where: sql`name = ${manifest.name}`,
            })).items[0];

            if (existing?.version === manifest.version) {
                throw new Err(400, null, `${manifest.name} ${manifest.version} has already been uploaded`);
            }

            const id = existing?.id ?? randomUUID();
            const key = bundleKey(id, manifest.version);

            const fields = {
                description: manifest.description ?? '',
                author: manifest.author ?? '',
                license: manifest.license ?? '',
                homepage: manifest.homepage ?? '',
                logo: manifest.logo ?? null,
                api_version: manifest.api_version ?? PLUGIN_API_VERSION,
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
                    ? await config.models.Plugin.commit(id, { ...fields, updated: sql`Now()` })
                    : await config.models.Plugin.generate({ id, name: manifest.name, ...fields });
            } catch (err) {
                await S3.del(key);
                throw err;
            }

            if (existing?.version) await S3.del(bundleKey(id, existing.version));

            res.json(plugin);
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/plugin/:plugin/bundle', {
        name: 'Get Bundle',
        group: 'Plugin',
        description: 'Get the ES module bundle of a Plugin. Passing the current sha256 makes the response immutably cacheable',
        params: Type.Object({
            plugin: Type.String({ format: 'uuid' }),
        }),
        query: Type.Object({
            token: Type.Optional(Type.String()),
            sha256: Type.Optional(Type.String()),
        }),
        security: Auth.security({ token: true }),
    }, async (req, res) => {
        try {
            const user = await Auth.as_user(config, req);

            const plugin = await config.models.Plugin.from(req.params.plugin);

            if (!plugin.enabled && user.access !== AuthUserAccess.ADMIN) {
                throw new Err(404, null, 'Plugin Not Found');
            }

            if (!plugin.version || !plugin.sha256) {
                throw new Err(404, null, 'Plugin has no bundle');
            }

            if (req.query.sha256 && req.query.sha256 !== plugin.sha256) {
                throw new Err(404, null, 'Plugin bundle has changed');
            }

            res.set('ETag', `"${plugin.sha256}"`);
            res.set('Cache-Control', req.query.sha256 ? 'private, max-age=31536000, immutable' : 'private, no-cache');

            if (req.headers['if-none-match'] === `"${plugin.sha256}"`) {
                res.status(304).end();
                return;
            }

            const object = await S3.getObject(bundleKey(plugin.id, plugin.version));

            if (object.contentLength !== undefined) res.set('Content-Length', String(object.contentLength));
            res.set('Content-Type', 'text/javascript; charset=utf-8');

            object.body.pipe(res);
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/plugin/:plugin/settings', {
        name: 'List Settings',
        group: 'PluginSetting',
        description: 'List the keys a Plugin has stored on the server',
        params: Type.Object({
            plugin: Type.String({ format: 'uuid' }),
        }),
        res: Type.Object({
            total: Type.Integer(),
            size: Type.Integer({ description: 'Bytes used by every value of the Plugin' }),
            limit: Type.Integer({ description: 'Bytes the Plugin may store in total' }),
            items: Type.Array(PluginSettingSummary),
        }),
    }, async (req, res) => {
        try {
            const { plugin } = await visiblePlugin(req, req.params.plugin);

            const items = await config.pg.select(settingSummary)
                .from(PluginSetting)
                .where(eq(PluginSetting.plugin, plugin.id))
                .orderBy(PluginSetting.key);

            res.json({
                total: items.length,
                size: items.reduce((size, item) => size + item.size, 0),
                limit: SETTINGS_MAX_BYTES,
                items,
            });
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/plugin/:plugin/settings/:key', {
        name: 'Get Setting',
        group: 'PluginSetting',
        description: 'Get a value a Plugin has stored on the server',
        params: Type.Object({
            plugin: Type.String({ format: 'uuid' }),
            key: PluginSettingKey,
        }),
        res: PluginSettingResponse,
    }, async (req, res) => {
        try {
            const { plugin } = await visiblePlugin(req, req.params.plugin);

            const [setting] = await config.pg.select(settingColumns)
                .from(PluginSetting)
                .where(and(
                    eq(PluginSetting.plugin, plugin.id),
                    eq(PluginSetting.key, req.params.key),
                ));

            if (!setting) throw new Err(404, null, 'Plugin Setting Not Found');

            res.json({ ...setting, value: JSON.parse(setting.value) });
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.put('/plugin/:plugin/settings/:key', {
        name: 'Put Setting',
        group: 'PluginSetting',
        description: 'Create or replace a value a Plugin stores on the server',
        params: Type.Object({
            plugin: Type.String({ format: 'uuid' }),
            key: PluginSettingKey,
        }),
        body: Type.Object({
            value: Type.Unknown({ description: 'Any JSON value' }),
        }),
        res: PluginSettingResponse,
        security: Auth.security({ admin: true }),
    }, async (req, res) => {
        try {
            const { user, plugin } = await visiblePlugin(req, req.params.plugin);

            const value = JSON.stringify(req.body.value);
            if (value === undefined) throw new Err(400, null, 'A value is required');

            const size = Buffer.byteLength(value);
            if (size > SETTING_MAX_BYTES) {
                throw new Err(400, null, `Value is ${size} bytes, the limit is ${SETTING_MAX_BYTES} bytes`);
            }

            const setting = await config.pg.transaction(async (tx) => {
                await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`plugin_setting:${plugin.id}`}::TEXT))`);

                const [used] = await tx.select({
                    keys: sql<number>`Count(*)::INT`,
                    size: sql<number>`Coalesce(Sum(${PluginSetting.size}), 0)::INT`,
                })
                    .from(PluginSetting)
                    .where(and(
                        eq(PluginSetting.plugin, plugin.id),
                        ne(PluginSetting.key, req.params.key),
                    ));

                if (used.keys >= SETTINGS_MAX_KEYS) {
                    throw new Err(400, null, `A Plugin can store at most ${SETTINGS_MAX_KEYS} keys`);
                }

                if (used.size + size > SETTINGS_MAX_BYTES) {
                    throw new Err(400, null, `Value would bring the Plugin to ${used.size + size} bytes, the limit is ${SETTINGS_MAX_BYTES} bytes`);
                }

                const [row] = await tx.insert(PluginSetting)
                    .values({
                        plugin: plugin.id,
                        key: req.params.key,
                        value: sql`${value}::TEXT::JSONB`,
                        size,
                        username: user.email,
                    })
                    .onConflictDoUpdate({
                        target: [PluginSetting.plugin, PluginSetting.key],
                        set: {
                            value: sql`${value}::TEXT::JSONB`,
                            size,
                            username: user.email,
                            updated: sql`Now()`,
                        },
                    })
                    .returning(settingColumns);

                return row;
            });

            res.json({ ...setting, value: JSON.parse(setting.value) });
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.delete('/plugin/:plugin/settings/:key', {
        name: 'Delete Setting',
        group: 'PluginSetting',
        description: 'Delete a value a Plugin has stored on the server',
        params: Type.Object({
            plugin: Type.String({ format: 'uuid' }),
            key: PluginSettingKey,
        }),
        res: StandardResponse,
        security: Auth.security({ admin: true }),
    }, async (req, res) => {
        try {
            const { plugin } = await visiblePlugin(req, req.params.plugin);

            const deleted = await config.pg.delete(PluginSetting)
                .where(and(
                    eq(PluginSetting.plugin, plugin.id),
                    eq(PluginSetting.key, req.params.key),
                ))
                .returning({ key: PluginSetting.key });

            if (!deleted.length) throw new Err(404, null, 'Plugin Setting Not Found');

            res.json({
                status: 200,
                message: 'Plugin Setting Deleted',
            });
        } catch (err) {
            Err.respond(err, res);
        }
    });
}

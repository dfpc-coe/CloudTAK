import { Type } from '@sinclair/typebox';
import Schema from '@openaddresses/batch-schema';
import Err from '@openaddresses/batch-error';
import Auth from '../../common/auth.js';
import type ConfigStateless from '../config.js';
import { Plugin } from '../../common/schema.js';
import { PluginResponse, PluginSettingKey, PluginSettingSummary, PluginSettingResponse, StandardResponse } from '../../common/types.js';
import * as Default from '../lib/constants.js';
import PluginControl from '../lib/control/plugins.js';

export default async function router(schema: Schema, config: ConfigStateless) {
    const pluginControl = new PluginControl(config);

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

            res.json(await pluginControl.list(user, req.query));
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

            res.json(await pluginControl.from(user, req.params.plugin));
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.patch('/plugin/:plugin', {
        name: 'Update Plugin',
        group: 'Plugin',
        description: 'Enable or disable a Plugin, or change whether clients load it by default',
        params: Type.Object({
            plugin: Type.String({ format: 'uuid' }),
        }),
        body: Type.Object({
            enabled: Type.Optional(Type.Boolean()),
            autoload: Type.Optional(Type.Boolean({
                description: 'Clients load the Plugin without the user asking, or offer it where a store requires consent',
            })),
        }),
        res: PluginResponse,
        security: Auth.security({ admin: true }),
    }, async (req, res) => {
        try {
            await Auth.as_user(config, req);

            res.json(await pluginControl.update(req.params.plugin, req.body));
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

            await pluginControl.delete(req.params.plugin);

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

            res.json(await pluginControl.upload(user, req));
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

            const plugin = await pluginControl.from(user, req.params.plugin);
            const bundle = await pluginControl.bundle(plugin, req.query.sha256);

            res.set('ETag', `"${bundle.sha256}"`);
            res.set('Cache-Control', req.query.sha256 ? 'private, max-age=31536000, immutable' : 'private, no-cache');

            if (req.headers['if-none-match'] === `"${bundle.sha256}"`) {
                res.status(304).end();
                return;
            }

            const object = await bundle.get();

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
            const user = await Auth.as_user(config, req);

            const plugin = await pluginControl.from(user, req.params.plugin);

            res.json(await pluginControl.settings(plugin));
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
            const user = await Auth.as_user(config, req);

            const plugin = await pluginControl.from(user, req.params.plugin);

            res.json(await pluginControl.setting(plugin, req.params.key));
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
            const user = await Auth.as_user(config, req);

            const plugin = await pluginControl.from(user, req.params.plugin);

            res.json(await pluginControl.putSetting(user, plugin, req.params.key, req.body.value));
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
            const user = await Auth.as_user(config, req);

            const plugin = await pluginControl.from(user, req.params.plugin);

            await pluginControl.deleteSetting(plugin, req.params.key);

            res.json({
                status: 200,
                message: 'Plugin Setting Deleted',
            });
        } catch (err) {
            Err.respond(err, res);
        }
    });
}

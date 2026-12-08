import Err from '@openaddresses/batch-error';
import { fromProtocol } from '../lib/factory-basemap.js';
import Auth, { AuthUserAccess, AuthUser, ResourceCreationScope, AuthResourceAccess } from '../../common/auth.js';
import { Busboy } from '@fastify/busboy';
import type ConfigStateless from '../config.js';
import { Response } from 'express';
import stream2buffer from '../lib/stream.js';
import bboxPolygon from '@turf/bbox-polygon';
import Schema from '@openaddresses/batch-schema';
import { validateTemplate, renderTemplate } from '../../common/style.js';
import { Geometry, BBox } from 'geojson';
import { Static, Type } from '@sinclair/typebox';
import { StandardResponse, BasemapArgs, MultiGeoJSONFeature, MultiGeoJSONFeatureCollection, AugmentedBasemapResponse, AugmentedBasemapWithChildrenResponse, OptionalTileJSON, BasemapImportRequest, BasemapImportIconset } from '../../common/types.js';
import { BasemapCollection } from '../../common/models/Basemap.js';
import { Basemap as BasemapParser, Feature } from '@tak-ps/node-cot';
import { Basemap } from '../../common/schema.js';
import { Basemap_Format, Basemap_Protocol, Basemap_Scheme, Basemap_Type, Basemap_FeatureAction, AllBoolean, AllBooleanCast, BasemapTerrain_Encoding } from '../../common/enums.js';
import BasemapControl from '../lib/control/basemap.js';
import IconsetControl from '../../common/control/iconset.js';
import * as Default from '../lib/constants.js';

export default async function router(schema: Schema, config: ConfigStateless) {
    const basemapControl = new BasemapControl(config);
    const iconsetControl = new IconsetControl(config);

    await schema.put('/basemap', {
        name: 'Import Basemaps',
        group: 'BaseMap',
        description: `
            If the Content-Type is text/plain, then assume the body contains a TileJSON, WMTS Capabilities or MapLibre StyleJSON URL
            If the Content-Type is application/json, then assume the body contains a URL import request
            Alternatively, if the Content-Type is a MultiPart upload, assume the input is a TAK XML document

            Both return as many BaseMap fields as possible to use in the creation of a new BaseMap

            A StyleJSON URL resolves the vector source its layers draw from, returning those layers as the "style"

            When the upstream source styles features with images, they are returned as an unsaved "iconset"
            whose icons the returned style references as <iconset uid>:<icon name>

            Parts of the upstream styling that could not be imported are listed in "warnings"
        `,
        body: {
            'text/plain': Type.String(),
            'application/json': BasemapImportRequest,
            'multipart/form-data': true,
        },
        res: OptionalTileJSON,
    }, async (req, res) => {
        try {
            await Auth.is_auth(config, req);
            const contentType = req.headers['content-type'];

            if (contentType && contentType.startsWith('multipart/form-data')) {
                const bb = new Busboy({
                    headers: {
                        'content-type': contentType,
                    },
                    limits: {
                        files: 1,
                    },
                });

                let filePromise: Promise<Buffer> | undefined;

                bb.on('file', (_fieldname, file) => {
                    filePromise = stream2buffer(file);
                }).on('finish', async () => {
                    try {
                        if (!filePromise) {
                            throw new Err(400, null, 'No XML file received');
                        }

                        const buffer = await filePromise;

                        res.json(basemapControl.importXML(buffer.toString('utf8')));
                    } catch (err) {
                        Err.respond(err, res);
                    }
                });

                req.pipe(bb);
            } else if (contentType && contentType.startsWith('text/plain')) {
                const imported = await basemapControl.import(String(req.body));
                res.json(imported);
            } else if (contentType && contentType.startsWith('application/json')) {
                if (!req.body || typeof req.body !== 'object' || !('url' in req.body) || typeof (req.body as Record<string, unknown>).url !== 'string') {
                    throw new Err(400, null, 'Invalid import request');
                }

                const imported = await basemapControl.import((req.body as Static<typeof BasemapImportRequest>).url, (req.body as Static<typeof BasemapImportRequest>).auth);
                res.json(imported);
            } else {
                throw new Err(400, null, 'Unsupported Content-Type');
            }
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/basemap', {
        name: 'List Basemaps',
        group: 'BaseMap',
        description: 'List BaseMaps',
        query: Type.Object({
            scope: Type.Optional(Type.Enum(ResourceCreationScope)),
            impersonate: Type.Optional(Type.Union([
                Type.Boolean({ description: 'List all of the given resource, regardless of ACL' }),
                Type.String({ description: 'Filter the given resource by a given username' }),
            ])),
            limit: Default.Limit,
            page: Default.Page,
            order: Default.Order,
            type: Type.Optional(Type.Union([
                Type.Enum(Basemap_Type),
                Type.Array(Type.Enum(Basemap_Type)),
            ])),
            sort: Type.String({
                default: 'created',
                enum: Object.keys(Basemap),
            }),
            filter: Default.Filter,
            collection: Type.Optional(Type.String({
                description: 'Only show Basemaps belonging to a given collection',
            })),
            overlay: Type.Boolean({ default: false }),
            hidden: Type.Enum(AllBoolean, { default: AllBoolean.FALSE }),
            snapping: Type.Optional(Type.Boolean()),
        }),
        res: Type.Object({
            total: Type.Integer(),
            collections: Type.Array(BasemapCollection),
            items: Type.Array(AugmentedBasemapResponse),
        }),
    }, async (req, res) => {
        try {
            const query = {
                limit: req.query.limit,
                page: req.query.page,
                order: req.query.order,
                sort: req.query.sort,
                filter: req.query.filter,
                type: req.query.type,
                collection: req.query.collection,
                overlay: req.query.overlay,
                hidden: AllBooleanCast(req.query.hidden),
                snapping: req.query.snapping,
                scope: req.query.scope,
            };

            if (req.query.impersonate) {
                await Auth.as_user(config, req, { admin: true });

                res.json(await basemapControl.list({
                    ...query,
                    username: req.query.impersonate === true ? null : req.query.impersonate,
                }));
            } else {
                const user = await Auth.as_user(config, req);

                res.json(await basemapControl.list({
                    ...query,
                    visible: user.email,
                }));
            }
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.post('/basemap', {
        name: 'Create Basemap',
        group: 'BaseMap',
        description: 'Register a new basemap',
        query: Type.Object({
            impersonate: Type.Optional(Type.String({ description: 'Filter the given resource by a given username' })),
        }),
        body: Type.Object({
            name: Default.NameField,
            parent: Type.Optional(Type.Integer({
                minimum: 1,
                description: 'Create this Basemap/Overlay as a child of the given parent Basemap/Overlay - only a single level of nesting is supported',
            })),
            sharing_enabled: Type.Boolean({
                default: true,
                description: 'Allow CloudTAK users to share this layer with other users',
            }),
            snapping_enabled: Type.Boolean({
                default: false,
                description: 'Allow CloudTAK line editing to snap to features in this basemap',
            }),
            snapping_layer: Type.Optional(Type.String({
                description: 'The Vector Tile layer to snap to',
            })),
            collection: Type.Optional(Type.Union([Type.Null(), Type.String()])),
            scope: Type.Enum(ResourceCreationScope, { default: ResourceCreationScope.USER }),
            url: Type.String(),
            overlay: Type.Boolean({ default: false }),
            hidden: Type.Boolean({ default: false }),
            tilesize: Type.Integer({ default: 256, minimum: 256, maximum: 512 }),
            attribution: Type.Optional(Type.Union([Type.Null(), Type.String()])),
            encoding: Type.Optional(Type.Enum(BasemapTerrain_Encoding)),
            frequency: Type.Optional(Type.Union([Type.Null(), Type.Integer()])),
            minzoom: Type.Optional(Type.Integer()),
            maxzoom: Type.Optional(Type.Integer()),
            format: Type.Optional(Type.Enum(Basemap_Format)),
            protocol: Type.Enum(Basemap_Protocol),
            style: Type.Optional(Type.Enum(Basemap_Scheme)),
            type: Type.Optional(Type.Enum(Basemap_Type)),
            bounds: Type.Optional(Type.Array(Type.Number(), { minItems: 4, maxItems: 4 })),
            center: Type.Optional(Type.Array(Type.Number(), {
                minItems: 2,
                maxItems: 3,
                description: 'TileJSON 3.0.0 center as [longitude, latitude, zoom] - the zoom element is optional',
            })),
            styles: Type.Optional(Type.Array(Type.Unknown())),
            title: Type.Optional(Type.String()),
            iconset: Type.Optional(Type.Union([Type.Null(), Type.String(), BasemapImportIconset], {
                description: 'UID of an existing Iconset, or an Iconset with its Icons to create alongside the Basemap',
            })),
            tilejson: Type.Optional(Type.String()),
            args: Type.Optional(BasemapArgs),
        }),
        res: AugmentedBasemapResponse,
    }, async (req, res) => {
        try {
            const user = req.query.impersonate
                ? await Auth.impersonate(config, req, req.query.impersonate)
                : await Auth.as_user(config, req);

            if (req.body.parent !== undefined) {
                await basemapControl.validateParent(req.body.parent, user);
            }

            let bounds: Geometry | undefined = undefined;
            if (req.body.bounds) {
                bounds = bboxPolygon(req.body.bounds as BBox).geometry;
                delete req.body.bounds;
            }

            fromProtocol(req.body.protocol).isValidURL(req.body.url);

            if (req.body.title) validateTemplate(req.body.title);

            if (req.body.protocol === Basemap_Protocol.MapServer && !req.body.type) {
                req.body.type = await basemapControl.mapServerType(req.body.url);
            }

            const collection = req.body.collection === '' ? null : req.body.collection;

            let username: string | null = null;
            if (user.access !== AuthUserAccess.ADMIN && req.body.scope === ResourceCreationScope.SERVER) {
                throw new Err(400, null, 'Only Server Admins can create Server scoped basemaps');
            } else if (user.access === AuthUserAccess.USER || req.body.scope === ResourceCreationScope.USER) {
                username = user.email;
            }

            if (req.body.type !== Basemap_Type.VECTOR && req.body.snapping_enabled) {
                throw new Err(400, null, 'Snapping can only be enabled on Vector basemaps');
            } else if (req.body.snapping_enabled && !req.body.snapping_layer) {
                throw new Err(400, null, 'A snapping_layer must be provided when enabling snapping');
            } else if (req.body.snapping_enabled) {
                const url = new URL(config.PMTILES_URL);
                if (!req.body.url.includes(url.hostname)) {
                    throw new Err(400, null, 'Snapping can only be enabled on S3 hosted Basemaps');
                }
            }

            const { iconset, ...body } = req.body;

            if (iconset && typeof iconset === 'object' && req.body.type !== Basemap_Type.VECTOR) {
                throw new Err(400, null, 'An Iconset can only be created alongside a Vector basemap');
            }

            const iconsetUid = iconset && typeof iconset === 'object'
                ? await basemapControl.createIconset(iconset, username)
                : iconset;

            let basemap;
            try {
                basemap = await config.models.Basemap.generate({
                    ...body,
                    iconset: iconsetUid,
                    collection,
                    bounds,
                    username,
                });
            } catch (err) {
                if (iconset && typeof iconset === 'object') await iconsetControl.delete(iconset.uid);
                throw err;
            }

            if (req.body.sharing_enabled) {
                basemap = await config.models.Basemap.commit(basemap.id, {
                    sharing_token: basemapControl.sharingToken(basemap.id),
                });
            }

            res.json(basemapControl.augment(basemap));
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.patch('/basemap/:basemapid', {
        name: 'Update Basemap',
        group: 'BaseMap',
        description: 'Update a basemap',
        params: Type.Object({
            basemapid: Type.Integer({ minimum: 1 }),
        }),
        query: Type.Object({
            impersonate: Type.Optional(Type.String({ description: 'Filter the given resource by a given username' })),
        }),
        body: Type.Object({
            name: Type.Optional(Default.NameField),
            parent: Type.Optional(Type.Union([Type.Null(), Type.Integer({ minimum: 1 })], {
                description: 'Make this Basemap/Overlay a child of the given parent Basemap/Overlay - only a single level of nesting is supported',
            })),
            sharing_enabled: Type.Optional(Type.Boolean()),
            snapping_enabled: Type.Optional(Type.Boolean({
                description: 'Allow CloudTAK line editing to snap to features in this basemap',
            })),
            snapping_layer: Type.Optional(Type.String({
                description: 'The Vector Tile layer to snap to',
            })),
            collection: Type.Optional(Type.Union([Type.Null(), Type.String()])),
            overlay: Type.Optional(Type.Boolean()),
            hidden: Type.Optional(Type.Boolean()),
            scope: Type.Optional(Type.Enum(ResourceCreationScope)),
            url: Type.Optional(Type.String()),
            tilesize: Type.Optional(Type.Integer({ minimum: 256, maximum: 512 })),
            attribution: Type.Optional(Type.Union([Type.Null(), Type.String()])),
            frequency: Type.Optional(Type.Union([Type.Null(), Type.Integer()])),
            minzoom: Type.Optional(Type.Integer()),
            maxzoom: Type.Optional(Type.Integer()),
            encoding: Type.Optional(Type.Enum(BasemapTerrain_Encoding)),
            format: Type.Optional(Type.Enum(Basemap_Format)),
            protocol: Type.Optional(Type.Enum(Basemap_Protocol)),
            style: Type.Optional(Type.Enum(Basemap_Scheme)),
            type: Type.Optional(Type.Enum(Basemap_Type)),
            bounds: Type.Optional(Type.Array(Type.Number(), { minItems: 4, maxItems: 4 })),
            center: Type.Optional(Type.Array(Type.Number(), {
                minItems: 2,
                maxItems: 3,
                description: 'TileJSON 3.0.0 center as [longitude, latitude, zoom] - the zoom element is optional',
            })),
            styles: Type.Optional(Type.Array(Type.Unknown())),
            title: Type.Optional(Type.String()),
            iconset: Type.Optional(Type.Union([Type.Null(), Type.String()])),
            tilejson: Type.Optional(Type.String()),
            args: Type.Optional(BasemapArgs),
        }),
        res: AugmentedBasemapResponse,
    }, async (req, res) => {
        try {
            const user = req.query.impersonate
                ? await Auth.impersonate(config, req, req.query.impersonate)
                : await Auth.as_user(config, req);

            let bounds: Geometry | undefined = undefined;
            if (req.body.bounds) bounds = bboxPolygon(req.body.bounds as BBox).geometry;

            const existing = await config.models.Basemap.from(req.params.basemapid);

            if (req.body.parent !== undefined && req.body.parent !== null && req.body.parent !== existing.parent) {
                if (req.body.parent === Number(req.params.basemapid)) {
                    throw new Err(400, null, 'A Basemap cannot be its own parent');
                }

                await basemapControl.validateParent(req.body.parent, user);

                if (await basemapControl.hasChildren(req.params.basemapid)) {
                    throw new Err(400, null, 'Basemaps can only be nested a single level deep');
                }
            }

            if (req.body.url) fromProtocol(req.body.protocol ?? existing.protocol).isValidURL(req.body.url);

            if (req.body.title) validateTemplate(req.body.title);

            const collection = req.body.collection === '' ? null : req.body.collection;

            if (existing.username && existing.username !== user.email && user.access === AuthUserAccess.USER) {
                throw new Err(400, null, 'You don\'t have permission to access this resource');
            } else if (!existing.username && (user.access !== AuthUserAccess.ADMIN && !user.impersonate)) {
                throw new Err(400, null, 'Only System Admin can edit Server Resources');
            }

            let username: string | null = existing.username;
            if (
                req.body.scope !== undefined
                && req.body.scope === ResourceCreationScope.SERVER
                && (!user.impersonate && user.access !== AuthUserAccess.ADMIN)
            ) {
                throw new Err(400, null, 'Only Server Admins can edit scoped basemaps');
            } else if (req.body.scope !== undefined && user.access === AuthUserAccess.ADMIN && req.body.scope === ResourceCreationScope.SERVER) {
                username = null;
            } else if ((req.body.scope && user.access === AuthUserAccess.USER) || req.body.scope === ResourceCreationScope.USER) {
                username = user.email;
            }

            const type = req.body.type || existing.type;
            const url = req.body.url || existing.url;

            if (type !== Basemap_Type.VECTOR && req.body.snapping_enabled) {
                throw new Err(400, null, 'Snapping can only be enabled on Vector basemaps');
            } else if (req.body.snapping_enabled && !req.body.snapping_layer) {
                throw new Err(400, null, 'A snapping_layer must be provided when enabling snapping');
            } else if (req.body.snapping_enabled) {
                const u = new URL(Object.keys(config.PMTILES_URL || '').length ? config.PMTILES_URL : 'http://localhost:5001');
                if (!url.includes(u.hostname)) {
                    throw new Err(400, null, 'Snapping can only be enabled on S3 hosted Basemaps');
                }
            }

            let basemap = await config.models.Basemap.update(req.params.basemapid, {
                username,
                ...req.body,
                collection,
                bounds,
            });

            if (req.body.sharing_enabled !== undefined) {
                if (req.body.sharing_enabled) {
                    basemap = await config.models.Basemap.commit(basemap.id, {
                        sharing_token: basemap.sharing_token || basemapControl.sharingToken(basemap.id),
                    });
                } else {
                    basemap = await config.models.Basemap.commit(basemap.id, {
                        sharing_token: null,
                    });
                }
            }

            res.json(basemapControl.augment(basemap));
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/basemap/:basemapid', {
        name: 'Get Basemap',
        group: 'BaseMap',
        description: 'Get a basemap',
        params: Type.Object({
            basemapid: Type.Integer({ minimum: 1 }),
        }),
        query: Type.Object({
            download: Type.Optional(Type.Boolean()),
            format: Type.Optional(Type.String()),
            token: Type.Optional(Type.String()),
        }),
        res: Type.Union([AugmentedBasemapWithChildrenResponse, Type.String()]),
        security: Auth.security({ resources: [AuthResourceAccess.BASEMAP], token: true }),
    }, async (req, res) => {
        try {
            const auth = await Auth.is_auth(config, req, {
                resources: [
                    { access: AuthResourceAccess.BASEMAP, id: req.params.basemapid },
                ],
            });

            const basemap = await config.models.Basemap.from(req.params.basemapid);

            basemapControl.assertAccess(auth, basemap);

            if (req.query.download) {
                res.setHeader('Content-Disposition', `attachment; filename="${basemap.name}.${req.query.format}"`);
            }

            if (req.query.format === 'xml') {
                res.setHeader('Content-Type', 'text/xml');

                const xml: string = (new BasemapParser({
                    customMapSource: {
                        name: { _text: basemap.name },
                        minZoom: { _text: basemap.minzoom },
                        maxZoom: { _text: basemap.maxzoom },
                        tileType: { _text: basemap.format },
                        tileUpdate: { _text: 'None' },
                        url: { _text: fromProtocol(basemap.protocol, basemap).proxyShare(config) },
                        backgroundColor: { _text: '#000000' },
                    },
                })).to_xml();

                res.send(xml);
            } else {
                res.json({
                    ...basemapControl.augment(basemap),
                    children: auth instanceof AuthUser ? await basemapControl.children(basemap.id, auth) : [],
                });
            }
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.post('/basemap/:basemapid/feature', {
        name: 'Lasso Basemap Features',
        group: 'BaseMap',
        description: 'Lasso Basemap Features',
        params: Type.Object({
            basemapid: Type.Integer({ minimum: 1 }),
        }),
        body: Type.Object({
            polygon: Feature.Polygon,
        }),
        res: MultiGeoJSONFeatureCollection,
        security: Auth.security({ token: true }),
    }, async (req, res) => {
        try {
            const user = await Auth.as_user(config, req);

            const basemap = await config.models.Basemap.from(req.params.basemapid);

            if (basemap.username && basemap.username !== user.email && user.access === AuthUserAccess.USER) {
                throw new Err(400, null, 'You don\'t have permission to access this resource');
            }

            const protocol = fromProtocol(basemap.protocol, basemap);

            if (!protocol.actions().feature.includes(Basemap_FeatureAction.QUERY)) {
                throw new Err(400, null, 'Feature querying is not supported by this basemap protocol');
            }

            const fc = await protocol.featureQuery!(
                req.body.polygon,
            );

            if (basemap.title) {
                for (const feat of fc.features) {
                    if (feat.properties) {
                        const resolved = renderTemplate(basemap.title, feat.properties);
                        if (resolved) feat.properties.title = resolved;
                    }
                }
            }

            res.json(fc);
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/basemap/:basemapid/feature/:featureid', {
        name: 'Get Basemap Feature',
        group: 'BaseMap',
        description: 'Get a basemap feature',
        params: Type.Object({
            basemapid: Type.Integer({ minimum: 1 }),
            featureid: Type.String(),
        }),
        res: MultiGeoJSONFeature,
        security: Auth.security({ token: true }),
    }, async (req, res) => {
        try {
            const user = await Auth.as_user(config, req);

            const basemap = await config.models.Basemap.from(req.params.basemapid);

            if (basemap.username && basemap.username !== user.email && user.access === AuthUserAccess.USER) {
                throw new Err(400, null, 'You don\'t have permission to access this resource');
            }

            const protocol = fromProtocol(basemap.protocol, basemap);

            if (!protocol.actions().feature.includes(Basemap_FeatureAction.FETCH)) {
                throw new Err(400, null, 'Feature fetching is not supported by this basemap protocol');
            }

            const feat = await protocol.featureFetch!(req.params.featureid);

            if (basemap.title && feat.properties) {
                const resolved = renderTemplate(basemap.title, feat.properties);
                if (resolved) feat.properties.title = resolved;
            }

            res.json(feat);
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.delete('/basemap/:basemapid', {
        name: 'Delete Basemap',
        group: 'BaseMap',
        description: 'Delete a basemap',
        params: Type.Object({
            basemapid: Type.Integer({ minimum: 1 }),
        }),
        res: StandardResponse,
    }, async (req, res: Response) => {
        try {
            const user = await Auth.as_user(config, req);

            const basemap = await config.models.Basemap.from(req.params.basemapid);

            if (basemap.username && basemap.username !== user.email && user.access === AuthUserAccess.USER) {
                throw new Err(400, null, 'You don\'t have permission to access this resource');
            } else if (!basemap.username && user.access !== AuthUserAccess.ADMIN) {
                throw new Err(400, null, 'Only System Admin can edit Server Resource');
            }

            const defaultBasemap = await config.models.Setting.typed('map::basemap', -1);

            if (Number(defaultBasemap.value) === basemap.id) {
                throw new Err(400, null, 'Cannot delete default basemap');
            }

            const defaultTerrain = await config.models.Setting.typed('map::terrain', -1);

            if (Number(defaultTerrain.value) === basemap.id) {
                throw new Err(400, null, 'Cannot delete default terrain basemap');
            }

            const basemapFavs = await config.models.Setting.typed('map::basemap::favs', null);

            if ((basemapFavs.value || []).some(fav => fav.id === basemap.id)) {
                throw new Err(400, null, 'Cannot delete favourite basemap');
            }

            await config.models.Basemap.delete(req.params.basemapid);

            res.json({
                status: 200,
                message: 'Basemap Deleted',
            });
        } catch (err) {
            Err.respond(err, res);
        }
    });
}

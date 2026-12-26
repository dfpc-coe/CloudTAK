import { Type, Static } from '@sinclair/typebox';
import { CoTParser } from '@tak-ps/node-cot';
import tokml from 'tokml';
import { coordEach } from '@turf/meta';
import { GenerateUpsert } from '@openaddresses/batch-generic';
import type ConfigStateless from '../config.js';
import Schema from '@openaddresses/batch-schema';
import Err from '@openaddresses/batch-error';
import Auth from '../../common/auth.js';
import { ProfileFeature } from '../../common/schema.js';
import { StandardResponse, FeatureResponse, GeoJSONFeatureCollection, GeoJSONFeature } from '../../common/types.js';
import { ExportFeatureFormat } from '../../common/enums.js';
import { enabledGeofence, isUserPuck, isDegenerateGeometry } from '../lib/control/feature.js';
import ConnectionEvents, { ConnectionEventDataType, ConnectionEventAction } from '../lib/connection-events.js';
import { sql } from 'drizzle-orm';
import * as Default from '../lib/constants.js';
import { ProfileFeatureControl } from '../../common/control/personal.js';

export default async function router(schema: Schema, config: ConfigStateless) {
    const featureControl = new ProfileFeatureControl(config);

    await schema.get('/profile/feature', {
        name: 'Get Features',
        group: 'ProfileFeature',
        description: `
            Return a list of Profile Features
        `,
        query: Type.Object({
            format: Type.Enum(ExportFeatureFormat, {
                default: ExportFeatureFormat.GEOJSON,
            }),
            deleted: Type.Boolean({
                default: false,
                description: 'Return Deleted Features',
            }),
            download: Type.Boolean({
                default: false,
                description: 'Set Content-Disposition to download the file',
            }),
            filter: Type.Optional(Type.String({
                description: 'Filter features by callsign (case-insensitive)',
            })),
            token: Type.Optional(Type.String()),
            limit: Type.Integer({ default: 1000 }),
            sort: Type.String({
                default: 'id',
                enum: Object.keys(ProfileFeature),
            }),
            page: Default.Page,
            order: Default.Order,
        }),
        res: Type.Object({
            total: Type.Integer(),
            items: Type.Array(FeatureResponse),
        }),
        security: Auth.security({ token: true }),
    }, async (req, res) => {
        try {
            const user = await Auth.as_user(config, req);

            const list = await config.models.ProfileFeature.list({
                limit: req.query.limit,
                page: req.query.page,
                order: req.query.order,
                sort: req.query.sort,
                where: sql`
                    username = ${user.email}
                    AND deleted = ${req.query.deleted}
                    ${req.query.filter ? sql`AND properties->>'callsign' ILIKE ${'%' + req.query.filter + '%'}` : sql``}
                `,
            });

            if (!req.query.download) {
                res.json({
                    total: list.total,
                    items: list.items.map((feat) => {
                        feat.properties.archived = true;

                        return {
                            id: feat.id,
                            path: feat.path,
                            type: 'Feature',
                            properties: feat.properties,
                            geometry: feat.geometry,
                        } as Static<typeof FeatureResponse>;
                    }),
                });
            } else {
                const filename = `${user.email}-export-${new Date().toISOString()}`;

                res.setHeader('Content-Disposition', `attachment; filename="${filename}.${req.query.format}"`);

                const feats: Static<typeof GeoJSONFeatureCollection> = {
                    type: 'FeatureCollection',
                    features: list.items.map((feat) => {
                        return {
                            id: feat.id,
                            path: feat.path,
                            type: 'Feature',
                            properties: feat.properties,
                            geometry: feat.geometry,
                        } as Static<typeof GeoJSONFeature>;
                    }),
                };

                if (req.query.format === ExportFeatureFormat.GEOJSON) {
                    res.set('Content-Type', 'application/geo+json');
                    const output = Buffer.from(JSON.stringify(feats, null, 4));

                    res.set('Content-Length', String(Buffer.byteLength(output)));
                    res.write(output);
                    res.end();
                } else if (req.query.format === ExportFeatureFormat.KML) {
                    res.set('Content-Type', 'application/vnd.google-earth.kml+xml');

                    const output = Buffer.from(tokml(feats, {
                        documentName: filename,
                        documentDescription: 'Exported from CloudTAK',
                        simplestyle: true,
                        name: 'callsign',
                        description: 'remarks',
                    }));

                    res.set('Content-Length', String(Buffer.byteLength(output)));
                    res.write(output);
                    res.end();
                } else {
                    throw new Err(400, null, `Unknown Export Format: ${String(req.query.format)}`);
                }
            }
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.delete('/profile/feature', {
        name: 'Delete Feature',
        group: 'ProfileFeature',
        description: 'Delete multiple features',
        query: Type.Object({
            path: Type.Optional(Type.String()),
            permanent: Type.Boolean({
                default: false,
                description: 'Permanently delete features instead of archiving them',
            }),
        }),
        res: StandardResponse,
        security: Auth.security(),
    }, async (req, res) => {
        try {
            const user = await Auth.as_user(config, req);

            if (req.query.permanent) {
                if (req.query.path) {
                    await config.models.ProfileFeature.delete(sql`
                        starts_with(path, ${req.query.path})
                        AND username = ${user.email}
                    `);
                } else {
                    await config.models.ProfileFeature.delete(sql`
                        username = ${user.email}
                    `);
                }
            } else {
                if (req.query.path) {
                    try {
                        await config.models.ProfileFeature.commit(sql`
                            starts_with(path, ${req.query.path})
                            AND username = ${user.email}
                        `, {
                            deleted: true,
                            properties: sql`jsonb_set(${ProfileFeature.properties}, '{time}', to_jsonb(${new Date().toISOString()}::text))`,
                        });
                    } catch (err) {
                        // Ignore features not found
                        if (!(err instanceof Error) || !('status' in err) || ('status' in err && err.status !== 404)) {
                            throw err;
                        }
                    }
                } else {
                    try {
                        await config.models.ProfileFeature.commit(sql`
                            username = ${user.email}
                        `, {
                            deleted: true,
                            properties: sql`jsonb_set(${ProfileFeature.properties}, '{time}', to_jsonb(${new Date().toISOString()}::text))`,
                        });
                    } catch (err) {
                        if (!(err instanceof Error) || !('status' in err) || ('status' in err && err.status !== 404)) {
                            throw err;
                        }
                    }
                }
            }

            ConnectionEvents.user(config, user, ConnectionEventDataType.FEATURE, ConnectionEventAction.DELETE);

            res.json({
                status: 200,
                message: 'Features Deleted',
            });
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.put('/profile/feature', {
        name: 'Upsert Feature',
        group: 'ProfileFeature',
        description: `
            Create or modify a feature
        `,
        query: Type.Object({
            broadcast: Type.Boolean({
                default: false,
                description: `
                    Broadcast featues as CoTs to connected WebSocket clients
                    Used primarily by the Events Task for importing DataPackage CoTs
                `,
            }),
            submit: Type.Boolean({
                default: false,
                description: 'Submit the feature as a CoT to the TAK Server on the user\'s connection',
            }),
            archive: Type.Boolean({
                default: true,
                description: `
                    Save the feature to the database
                    Disable for live/ephemeral features that are only submitted and/or broadcast
                `,
            }),
        }),
        body: FeatureResponse,
        res: FeatureResponse,
        security: Auth.security(),
    }, async (req, res) => {
        try {
            const user = await Auth.as_user(config, req);

            coordEach(req.body.geometry, (coords) => {
                if (coords.length === 2) coords.push(0);
                return coords;
            });

            const hubOpts = {
                connection: user.email,
                write: req.query.submit,
                broadcast: req.query.broadcast,
                ensureProfile: req.query.submit,
                ifPooled: !req.query.submit,
            };

            if (!req.query.archive) {
                if (!req.query.submit && !req.query.broadcast) {
                    throw new Err(400, null, 'Either submit or broadcast must be set if archive is disabled');
                }

                await config.hub.submitCots({
                    ...hubOpts,
                    cots: [await CoTParser.from_geojson(req.body)],
                });

                res.json(req.body);
                return;
            }

            if (isUserPuck(req.body.id, req.body.properties)) {
                throw new Err(400, null, 'User markers cannot be saved as features');
            }

            if (isDegenerateGeometry(req.body.geometry)) {
                throw new Err(400, null, 'Geometry does not have enough positions');
            }

            // Saving to database implies archived
            req.body.properties.archived = true;

            const feat: Static<typeof FeatureResponse> = {
                type: 'Feature',
                ...(await config.models.ProfileFeature.generate({
                    id: req.body.id,
                    path: req.body.path,
                    deleted: false, // Putting a feature implies not deleted
                    username: user.email,
                    enabled_geofence: enabledGeofence(req.body.properties),
                    properties: req.body.properties,
                    geometry: req.body.geometry,
                }, {
                    upsert: GenerateUpsert.UPDATE,
                    upsertTarget: [ProfileFeature.username, ProfileFeature.id],
                })),
            } as Static<typeof FeatureResponse>;

            if (req.query.submit || req.query.broadcast) {
                await config.hub.submitCots({
                    ...hubOpts,
                    cots: [await CoTParser.from_geojson(feat)],
                });
            }

            ConnectionEvents.user(config, user, ConnectionEventDataType.FEATURE, ConnectionEventAction.UPDATE, feat.id, feat);

            res.json(feat);
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.delete('/profile/feature/:id', {
        name: 'Delete Feature',
        group: 'ProfileFeature',
        description: `
            Delete a feature
        `,
        query: Type.Object({
            permanent: Type.Boolean({
                default: false,
                description: 'Permanently delete features instead of archiving them',
            }),
        }),
        params: Type.Object({
            id: Type.String(),
        }),
        res: StandardResponse,
        security: Auth.security(),
    }, async (req, res) => {
        try {
            const user = await Auth.as_user(config, req);

            if (req.query.permanent) {
                await config.models.ProfileFeature.delete(sql`
                    id = ${req.params.id} AND username = ${user.email}
                `);
            } else {
                await config.models.ProfileFeature.commit(sql`
                    id = ${req.params.id} AND username = ${user.email}
                `, {
                    deleted: true,
                    properties: sql`jsonb_set(${ProfileFeature.properties}, '{time}', to_jsonb(${new Date().toISOString()}::text))`,
                });
            }

            ConnectionEvents.user(config, user, ConnectionEventDataType.FEATURE, ConnectionEventAction.DELETE, req.params.id);

            res.json({
                status: 200,
                message: 'Feature Deleted',
            });
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/profile/feature/:id', {
        name: 'Get Feature',
        group: 'ProfileFeature',
        description: `
            Get a feature
        `,
        params: Type.Object({
            id: Type.String(),
        }),
        res: FeatureResponse,
        security: Auth.security(),
    }, async (req, res) => {
        try {
            const user = await Auth.as_user(config, req);

            const feat = await featureControl.from(user, req.params.id);

            feat.properties.archived = true;

            res.json({
                type: 'Feature',
                ...feat,
            } as Static<typeof FeatureResponse>);
        } catch (err) {
            Err.respond(err, res);
        }
    });
}

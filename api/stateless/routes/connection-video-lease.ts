import { Type } from '@sinclair/typebox';
import moment from 'moment';
import Schema from '@openaddresses/batch-schema';
import Err from '@openaddresses/batch-error';
import Auth, { AuthResourceAccess } from '../../common/auth.js';
import type ConfigStateless from '../config.js';
import ConnectionControl from '../../common/control/connection.js';
import { sql } from 'drizzle-orm';
import { VideoLease } from '../../common/schema.js';
import { randomUUID } from 'node:crypto';
import { StandardResponse, VideoLeaseResponse } from '../../common/types.js';
import { VideoLease_SourceType } from '../../common/enums.js';
import ECSVideoControl, { Protocols } from '../lib/control/video-service.js';
import * as Default from '../lib/constants.js';

export default async function router(schema: Schema, config: ConfigStateless) {
    const videoControl = new ECSVideoControl(config);

    await schema.get('/connection/:connectionid/video/lease', {
        name: 'List Leases',
        group: 'ConnectionVideoLease',
        security: Auth.security('video:read', { connection: true }),
        description: 'List all video leases',
        params: Type.Object({
            connectionid: Type.Integer({ minimum: 0 }),
        }),
        query: Type.Object({
            limit: Default.Limit,
            page: Default.Page,
            order: Default.Order,
            sort: Type.String({
                default: 'created',
                enum: Object.keys(VideoLease),
            }),
            filter: Default.Filter,
        }),
        res: Type.Object({
            total: Type.Integer(),
            items: Type.Array(VideoLeaseResponse),
        }),
    }, async (req, res) => {
        try {
            if (req.params.connectionid === 0) {
                await Auth.as_user(config, req, { admin: true });
            } else {
                const { connection, layer } = await Auth.is_connection(config, req, {
                    resources: [
                        { access: AuthResourceAccess.CONNECTION, id: req.params.connectionid },
                        { access: AuthResourceAccess.LAYER, id: undefined },
                    ],
                }, req.params.connectionid);

                if (layer && layer.connection !== connection.id) {
                    throw new Err(400, null, 'Layer does not belong to this connection');
                }
            }

            res.json(await config.models.VideoLease.list({
                limit: req.query.limit,
                page: req.query.page,
                order: req.query.order,
                sort: req.query.sort,
                where: sql`
                    name ~* ${req.query.filter}
                    AND connection = ${req.params.connectionid}
                `,
            }));
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.delete('/connection/:connectionid/video/lease', {
        name: 'Delete Leases',
        group: 'ConnectionVideoLease',
        security: Auth.security('video:delete', { connection: true }),
        description: 'Delete all video leases for a given connection',
        params: Type.Object({
            connectionid: Type.Integer({ minimum: 0 }),
        }),
        res: StandardResponse,
    }, async (req, res) => {
        try {
            let isAdmin = false;
            if (req.params.connectionid === 0) {
                await Auth.as_user(config, req, { admin: true });
                isAdmin = true;
            } else {
                const { profile, connection, layer } = await Auth.is_connection(config, req, {
                    resources: [
                        { access: AuthResourceAccess.CONNECTION, id: req.params.connectionid },
                        { access: AuthResourceAccess.LAYER, id: undefined },
                    ],
                }, req.params.connectionid);

                if (layer && layer.connection !== connection.id) {
                    throw new Err(400, null, 'Layer does not belong to this connection');
                }

                isAdmin = profile ? profile.system_admin : false;
            }

            for await (const lease of config.models.VideoLease.iter({
                where: sql`
                    connection = ${req.params.connectionid}
                `,
            })) {
                await videoControl.delete(lease.id, {
                    connection: req.params.connectionid,
                    admin: isAdmin,
                });
            }

            res.json({
                status: 200,
                message: 'Video Leases Deleted',
            });
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/connection/:connectionid/video/lease/:lease', {
        name: 'Get Lease',
        group: 'ConnectionVideoLease',
        security: Auth.security('video:read', { connection: true }),
        description: 'Get a single Video Lease',
        params: Type.Object({
            connectionid: Type.Integer({ minimum: 0 }),
            lease: Type.Integer(),
        }),
        res: Type.Object({
            lease: VideoLeaseResponse,
            protocols: Protocols,
        }),
    }, async (req, res) => {
        try {
            let isAdmin = false;
            if (req.params.connectionid === 0) {
                await Auth.as_user(config, req, { admin: true });
                isAdmin = true;
            } else {
                const { profile, connection, layer } = await Auth.is_connection(config, req, {
                    resources: [
                        { access: AuthResourceAccess.CONNECTION, id: req.params.connectionid },
                        { access: AuthResourceAccess.LAYER, id: undefined },
                    ],
                }, req.params.connectionid);

                ConnectionControl.assertWritable(connection);

                if (layer && layer.connection !== connection.id) {
                    throw new Err(400, null, 'Layer does not belong to this connection');
                }

                isAdmin = profile ? profile.system_admin : false;
            }

            const lease = await videoControl.from(req.params.lease, {
                connection: req.params.connectionid,
                admin: isAdmin,
            });

            res.json({
                lease,
                protocols: await videoControl.protocols(lease),
            });
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.post('/connection/:connectionid/video/lease', {
        name: 'Create Lease',
        group: 'ConnectionVideoLease',
        security: Auth.security('video:create', { connection: true }),
        description: 'Create a new video Lease',
        params: Type.Object({
            connectionid: Type.Integer({ minimum: 0 }),
        }),
        body: Type.Object({
            name: Type.String({
                description: 'Human readable name',
            }),
            duration: Type.Integer({
                minimum: 0,
                default: 60 * 60,
                description: 'Duration in Seconds',
            }),
            permanent: Type.Boolean({
                default: false,
                description: 'System Admins can create non-expiring leases',
            }),
            recording: Type.Boolean({
                default: false,
                description: 'Record streams to disk',
            }),
            publish: Type.Boolean({
                default: false,
                description: 'Publish stream URL to TAK Server Video Manager',
            }),
            share: Type.Boolean({
                default: false,
                description: 'Allow other users to manage lease if they are also members of the channel',
            }),
            secure: Type.Boolean({
                default: false,
                description: 'Increase stream security by enforcing a seperate read and write username/password',
            }),
            source_id: Type.Optional(Type.Union([Type.Null(), Type.String()])),
            source_type: Type.Optional(Type.Enum(VideoLease_SourceType)),
            source_model: Type.Optional(Type.String()),
            channel: Type.Optional(Type.Union([Type.Null(), Type.String()], { description: 'TAK Server Channel name - superseded by channel_bitpos' })),
            channel_bitpos: Type.Optional(Type.Union([Type.Null(), Type.Integer({ minimum: 0 })], { description: 'TAK Server Channel bitpos - takes precedence over channel' })),
            proxy: Type.Optional(Type.String()),
        }),
        res: Type.Object({
            lease: VideoLeaseResponse,
            protocols: Protocols,
        }),
    }, async (req, res) => {
        try {
            let isAdmin = false;
            let layer;
            if (req.params.connectionid === 0) {
                await Auth.as_user(config, req, { admin: true });
                isAdmin = true;
            } else {
                const { connection, layer: connLayer, profile } = await Auth.is_connection(config, req, {
                    resources: [
                        { access: AuthResourceAccess.CONNECTION, id: req.params.connectionid },
                        { access: AuthResourceAccess.LAYER, id: undefined },
                    ],
                }, req.params.connectionid);

                ConnectionControl.assertWritable(connection);

                if (connLayer && connLayer.connection !== connection.id) {
                    throw new Err(400, null, 'Layer does not belong to this connection');
                }

                layer = connLayer;
                isAdmin = profile ? profile.system_admin : false;
            }

            if (!isAdmin && req.body.duration > 60 * 60 * 24) {
                throw new Err(400, null, 'Only Administrators can request a lease > 24 hours');
            }

            const lease = await videoControl.generate({
                name: req.body.name,
                channel: req.body.channel,
                channel_bitpos: req.body.channel_bitpos,
                expiration: req.body.permanent ? null : moment().add(req.body.duration, 'seconds').toISOString(),
                ephemeral: false,
                source_id: req.body.source_id,
                source_type: req.body.source_type,
                source_model: req.body.source_model,
                recording: req.body.recording,
                share: req.body.share,
                publish: req.body.publish,
                path: randomUUID(),
                secure: req.body.secure,
                connection: req.params.connectionid,
                layer: layer?.id,
                proxy: req.body.proxy,
            });

            res.json({
                lease,
                protocols: await videoControl.protocols(lease),
            });
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.patch('/connection/:connectionid/video/lease/:lease', {
        name: 'Update Lease',
        group: 'ConnectionVideoLease',
        security: Auth.security('video:update', { connection: true }),
        description: 'Update a video Lease',
        params: Type.Object({
            connectionid: Type.Integer({ minimum: 0 }),
            lease: Type.Integer(),
        }),
        body: Type.Object({
            name: Type.Optional(Type.String()),
            duration: Type.Optional(Type.Integer({
                minimum: 0,
                description: 'Duration in Seconds',
            })),
            source_id: Type.Optional(Type.Union([Type.Null(), Type.String()])),
            source_type: Type.Optional(Type.Enum(VideoLease_SourceType)),
            source_model: Type.Optional(Type.String()),
            channel: Type.Optional(Type.Union([Type.Null(), Type.String()], { description: 'TAK Server Channel name - superseded by channel_bitpos' })),
            channel_bitpos: Type.Optional(Type.Union([Type.Null(), Type.Integer({ minimum: 0 })], { description: 'TAK Server Channel bitpos - takes precedence over channel' })),
            secure: Type.Optional(Type.Boolean()),
            share: Type.Optional(Type.Boolean({
                description: 'Allow other users to manage lease if they are also members of the channel',
            })),
            secure_rotate: Type.Boolean({
                default: false,
                description: 'Rotate Read-User Credentials if using seperate read/write user - infers secure: true',
            }),
            permanent: Type.Optional(Type.Boolean({
                description: 'System Admins can create non-expiring leases',
            })),
            recording: Type.Optional(Type.Boolean({
                description: 'Record streams to disk',
            })),
            publish: Type.Optional(Type.Boolean({
                description: 'Publish stream URL to TAK Server Video Manager',
            })),
            proxy: Type.Optional(Type.String()),
        }),
        res: Type.Object({
            lease: VideoLeaseResponse,
            protocols: Protocols,
        }),
    }, async (req, res) => {
        try {
            let isAdmin = false;
            if (req.params.connectionid === 0) {
                await Auth.as_user(config, req, { admin: true });
                isAdmin = true;
            } else {
                const { connection, layer, profile } = await Auth.is_connection(config, req, {
                    resources: [
                        { access: AuthResourceAccess.CONNECTION, id: req.params.connectionid },
                        { access: AuthResourceAccess.LAYER, id: undefined },
                    ],
                }, req.params.connectionid);

                ConnectionControl.assertWritable(connection);

                if (layer && layer.connection !== connection.id) {
                    throw new Err(400, null, 'Layer does not belong to this connection');
                }

                isAdmin = profile ? profile.system_admin : false;
            }

            if (!isAdmin && req.body.duration && req.body.duration > 60 * 60 * 24) {
                throw new Err(400, null, 'Only Administrators can request a lease > 24 hours');
            } else if (!isAdmin && req.body.permanent) {
                throw new Err(400, null, 'Only Administrators can request permanent leases');
            }

            if (req.body.secure === false && req.body.secure_rotate) {
                throw new Err(400, null, 'Secure_Rotate infers Secure: true');
            }

            if (req.body.secure_rotate) req.body.secure = true;

            let expiration: null | string | undefined = undefined;
            if (req.body.permanent) {
                expiration = null;
            } else if (req.body.duration) {
                expiration = moment().add(req.body.duration, 'seconds').toISOString();
            }

            const lease = await videoControl.commit(req.params.lease, {
                name: req.body.name,
                channel: req.body.channel ? req.body.channel : null,
                channel_bitpos: req.body.channel_bitpos,
                secure: req.body.secure,
                secure_rotate: req.body.secure_rotate,
                expiration,
                recording: req.body.recording,
                share: req.body.share,
                publish: req.body.publish,
                source_id: req.body.source_id,
                source_type: req.body.source_type,
                source_model: req.body.source_model,
                proxy: req.body.proxy,
            }, {
                connection: req.params.connectionid,
                admin: isAdmin,
            });

            res.json({
                lease,
                protocols: await videoControl.protocols(lease),
            });
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.delete('/connection/:connectionid/video/lease/:lease', {
        name: 'Delete Lease',
        group: 'ConnectionVideoLease',
        security: Auth.security('video:delete', { connection: true }),
        description: 'Delete a video Lease',
        params: Type.Object({
            connectionid: Type.Integer({ minimum: 0 }),
            lease: Type.Integer(),
        }),
        res: StandardResponse,
    }, async (req, res) => {
        try {
            let isAdmin = false;
            if (req.params.connectionid === 0) {
                await Auth.as_user(config, req, { admin: true });
                isAdmin = true;
            } else {
                const { connection, layer, profile } = await Auth.is_connection(config, req, {
                    resources: [
                        { access: AuthResourceAccess.CONNECTION, id: req.params.connectionid },
                        { access: AuthResourceAccess.LAYER, id: undefined },
                    ],
                }, req.params.connectionid);

                ConnectionControl.assertWritable(connection);

                if (layer && layer.connection !== connection.id) {
                    throw new Err(400, null, 'Layer does not belong to this connection');
                }

                isAdmin = profile ? profile.system_admin : false;
            }

            await videoControl.delete(req.params.lease, {
                connection: req.params.connectionid,
                admin: isAdmin,
            });

            res.json({
                status: 200,
                message: 'Video Lease Deleted',
            });
        } catch (err) {
            Err.respond(err, res);
        }
    });
}

import { Type, Static } from '@sinclair/typebox';
import jwt from 'jsonwebtoken';
import Schema from '@openaddresses/batch-schema';
import Err from '@openaddresses/batch-error';
import Auth, { AuthUser, AuthResource, AuthResourceAccess } from '../../common/auth.js';
import type ConfigStateless from '../config.js';
import { sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { StandardResponse, VideoLeaseResponse } from '../../common/types.js';
import { VideoLease_SourceType, AllBoolean, AllBooleanCast } from '../../common/enums.js';
import { VideoLease } from '../../common/schema.js';
import ECSVideoControl, { Action, Protocol, Protocols, PathListItem, ProtocolPopulation } from '../lib/control/video-service.js';
import * as Default from '../lib/constants.js';
import { userChannelList, readableNames } from '../../common/control/tak-channels.js';

export default async function router(schema: Schema, config: ConfigStateless) {
    const videoControl = new ECSVideoControl(config);

    await schema.post('/video/auth', {
        security: [],
        name: 'Auth Lease',
        group: 'VideoLease',
        description: `Authenticate a request to view a lease`,
        body: Type.Object({
            user: Type.String(),
            password: Type.String(),
            ip: Type.String(),
            action: Type.Enum(Action),
            path: Type.String(),
            protocol: Type.String(),
            id: Type.Union([Type.Null(), Type.String()]),
            query: Type.String(),
        }),
        res: StandardResponse,
    }, async (req, res) => {
        try {
            if (req.body.user === 'management') {
                try {
                    const output = jwt.verify(req.body.password, config.SigningSecret) as {
                        internal: boolean;
                        access: string;
                    };

                    // Ensure an arbitrary valid token can't access this particular resource
                    if (output.internal !== true || output.access !== AuthResourceAccess.MEDIA) {
                        throw new Err(401, null, 'Unauthorized');
                    }

                    res.json({ status: 200, message: 'Authorized' });
                } catch (err) {
                    console.error(err);
                    throw new Err(401, new Error(String(err)), 'Invalid Token');
                }
            } else if ([Action.PUBLISH, Action.READ, Action.PLAYBACK].includes(req.body.action)) {
                const lease = await videoControl.fromUnchecked(req.body.path);

                if (req.body.action === Action.READ && req.body.protocol === Protocol.WEBRTC && videoControl.shared(lease, req.body.query)) {
                    res.json({ status: 200, message: 'Authorized' });
                } else if (req.body.action === Action.PUBLISH && lease.stream_user && lease.stream_pass) {
                    if (req.body.user !== lease.stream_user || req.body.password !== lease.stream_pass) {
                        throw new Err(401, null, 'Unauthorized');
                    } else {
                        res.json({ status: 200, message: 'Authorized' });
                    }
                } else if (req.body.action === Action.PUBLISH && !lease.stream_user && !lease.stream_pass) {
                    res.json({ status: 200, message: 'Authorized' });
                } else if (req.body.action === Action.READ && lease.read_user && lease.read_pass) {
                    if (req.body.user !== lease.read_user || req.body.password !== lease.read_pass) {
                        throw new Err(401, null, 'Unauthorized');
                    } else {
                        res.json({ status: 200, message: 'Authorized' });
                    }
                } else if (req.body.action === Action.READ && !lease.read_user && !lease.read_pass) {
                    res.json({ status: 200, message: 'Authorized' });
                } else if (req.body.action === Action.PLAYBACK && !lease.recording) {
                    throw new Err(401, null, 'Unauthorized - Recording Disabled');
                } else if (req.body.action === Action.PLAYBACK && lease.read_user && lease.read_pass) {
                    if (req.body.user !== lease.read_user || req.body.password !== lease.read_pass) {
                        throw new Err(401, null, 'Unauthorized');
                    } else {
                        res.json({ status: 200, message: 'Authorized' });
                    }
                } else if (req.body.action === Action.PLAYBACK && !lease.read_user && !lease.read_pass) {
                    res.json({ status: 200, message: 'Authorized' });
                } else {
                    res.json({ status: 401, message: 'Unauthorized' });
                }
            } else {
                throw new Err(401, null, 'Unauthorized');
            }
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/video/active', {
        name: 'Active Lease',
        group: 'VideoLease',
        description: `
            Return information about an active lease given read credentials

            If a user has a valid read URL, the API endpoint will allow an authenticated user
            to get metadata to agument the video stream itself
        `,
        query: Type.Object({
            url: Type.String(),
        }),
        res: Type.Object({
            leasable: Type.Boolean({ description: 'If a lease request is made, is it likely to succeed' }),
            message: Type.Optional(Type.String()),
            metadata: Type.Optional(Type.Object({
                name: Type.String(),
                username: Type.Union([Type.Null(), Type.String()]),
                active: Type.Boolean(),
                watchers: Type.Integer(),
                source_id: Type.Optional(Type.Union([Type.Null(), Type.String()])),
                source_type: Type.Enum(VideoLease_SourceType),
                source_model: Type.String(),
                source_hls: Type.Boolean({ description: 'The lease source is an HLS stream' }),
                protocols: Protocols,
            })),
        }),
        security: Auth.security(),
    }, async (req, res) => {
        try {
            const user = await Auth.as_user(config, req);

            const requested = new URL(req.query.url);

            const url = await videoControl.url();
            // The lease path lives in the URL path for HLS/WebRTC/RTSP and in the streamid query for SRT
            const uuid = req.query.url.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/);

            if (!url) {
                res.json({
                    leasable: false,
                    message: 'CloudTAK does not have a media server configured',
                });
            } else if (url.hostname !== requested.hostname) {
                res.json({
                    leasable: true,
                    message: 'CloudTAK has a media server provisioned and can attempt to serve the stream',
                });
            } else if (!uuid || !uuid[0]) {
                res.json({
                    leasable: true,
                    message: 'CloudTAK could not parse a UUID from the provided stream',
                });
            } else {
                const lease = await videoControl.from(uuid[0], {
                    admin: user.is_admin(),
                });

                const path = await videoControl.path(lease.path);

                const base = {
                    name: lease.name,
                    username: lease.username,
                    active: path.ready,
                    watchers: path.readers.length,
                    source_id: lease.source_id,
                    source_type: lease.source_type,
                    source_model: lease.source_model || '',
                    source_hls: !!lease.proxy && /^https?:/i.test(lease.proxy),
                };

                const protocols = await videoControl.protocols(lease, ProtocolPopulation.READ);

                if (!lease.read_user && !lease.read_pass) {
                    res.json({
                        leasable: false,
                        metadata: {
                            ...base,
                            protocols,
                        },
                    });
                } else if (lease.read_user && lease.read_pass) {
                    if (
                        !req.query.url.includes(lease.read_user)
                        || !req.query.url.includes(lease.read_pass)
                    ) {
                        throw new Err(400, null, 'Invalid Access credentials');
                    }

                    res.json({
                        leasable: false,
                        metadata: {
                            ...base,
                            protocols,
                        },
                    });
                } else {
                    throw new Err(400, null, 'Clould not determine lease state');
                }
            }
        } catch (err) {
            if (err instanceof TypeError && err.message.includes('Invalid URL')) {
                Err.respond(new Err(400, null, 'Invalid URL'), res);
            }

            Err.respond(err, res);
        }
    });

    await schema.get('/video/proxy', {
        name: 'Proxy Allow List',
        group: 'VideoLease',
        description: 'Internal addresses the Media Server is permitted to use as a Lease proxy source',
        res: Type.Object({
            allow: Type.Array(Type.String()),
        }),
        security: Auth.security({ resources: [AuthResourceAccess.LEASE], admin: true }),
    }, async (req, res) => {
        try {
            res.json({ allow: await videoControl.proxyAllow() });
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/video/lease', {
        name: 'List Leases',
        group: 'VideoLease',
        description: 'List all video leases',
        query: Type.Object({
            impersonate: Type.Optional(Type.Union([
                Type.Boolean({ description: 'List all of the given resource, regardless of ACL' }),
                Type.String({ description: 'Filter the given resource by a given username' }),
            ])),
            limit: Default.Limit,
            page: Default.Page,
            order: Default.Order,
            sort: Type.String({
                default: 'created',
                enum: Object.keys(VideoLease),
            }),
            expired: Type.Enum(AllBoolean, {
                default: AllBoolean.FALSE,
            }),
            ephemeral: Type.Enum(AllBoolean, {
                default: AllBoolean.FALSE,
            }),
            filter: Default.Filter,
        }),
        res: Type.Object({
            total: Type.Integer(),
            items: Type.Array(Type.Composite([VideoLeaseResponse, Type.Object({
                active: Type.Boolean({ description: 'True if the Media Server currently reports the lease path as ready' }),
            })])),
        }),
        security: Auth.security({ resources: [AuthResourceAccess.LEASE] }),
    }, async (req, res) => {
        try {
            const auth = await Auth.is_auth(config, req);

            const ephemeral = AllBooleanCast(req.query.ephemeral);
            const expired = AllBooleanCast(req.query.expired);

            if (req.query.impersonate && (auth instanceof AuthResource || (auth instanceof AuthUser && (auth as AuthUser).is_admin()))) {
                const impersonate: string | null = req.query.impersonate === true ? null : req.query.impersonate;

                res.json(await withActive(await config.models.VideoLease.list({
                    limit: req.query.limit,
                    page: req.query.page,
                    order: req.query.order,
                    sort: req.query.sort,
                    where: sql`
                        name ~* ${req.query.filter}
                        AND (${ephemeral}::BOOLEAN IS NULL OR ephemeral = ${ephemeral})
                        AND (
                            ${expired}::BOOLEAN IS NULL
                            OR (${expired}::BOOLEAN IS True AND expiration < Now() AND expiration IS NOT NULL)
                            OR (${expired}::BOOLEAN IS False AND (expiration > Now() OR expiration IS NULL))
                        )
                        AND (${impersonate}::TEXT IS NULL OR username = ${impersonate}::TEXT)
                    `,
                })));
            } else {
                const user = await Auth.as_user(config, req);

                const channels = await userChannelList(config, user.email);
                const groups = [...readableNames(channels)];

                const list = await config.models.VideoLease.list({
                    limit: req.query.limit,
                    page: req.query.page,
                    order: req.query.order,
                    sort: req.query.sort,
                    where: sql`
                        name ~* ${req.query.filter}
                        AND (username = ${user.email} OR ${groups.length ? sql`(share IS True AND channel IN ${groups})` : sql`FALSE`})
                        AND (${ephemeral}::BOOLEAN IS NULL OR ephemeral = ${ephemeral})
                        AND (
                            ${expired}::BOOLEAN IS NULL
                            OR (${expired}::BOOLEAN IS True AND expiration < Now())
                            OR (${expired}::BOOLEAN IS False AND expiration > Now())
                        )
                    `,
                });

                res.json(await withActive({
                    total: list.total,
                    items: user.is_admin() ? list.items : list.items.map(lease => videoControl.redact(lease, user.email, channels)),
                }));
            }
        } catch (err) {
            Err.respond(err, res);
        }
    });

    /**
     * Annotate a page of leases with whether the Media Server currently reports the path as ready
     */
    async function withActive(list: {
        total: number;
        items: Static<typeof VideoLeaseResponse>[];
    }): Promise<{
        total: number;
        items: (Static<typeof VideoLeaseResponse> & { active: boolean })[];
    }> {
        const ready = new Set<string>();

        if (list.items.length) {
            try {
                for (const path of await videoControl.paths()) {
                    if (path.ready) ready.add(path.name);
                }
            } catch (err) {
                console.error(err);
            }
        }

        return {
            total: list.total,
            items: list.items.map(lease => ({ ...lease, active: ready.has(lease.path) })),
        };
    }

    await schema.get('/video/lease/:lease', {
        name: 'Get Lease',
        group: 'VideoLease',
        description: 'Get a single Video Lease',
        params: Type.Object({
            lease: Type.Union([Type.Integer(), Type.String()]),
        }),
        res: VideoLeaseResponse,
        security: Auth.security({ resources: [AuthResourceAccess.LEASE] }),
    }, async (req, res) => {
        try {
            const auth = await Auth.is_auth(config, req);

            let lease: Static<typeof VideoLeaseResponse>;
            if (auth instanceof AuthResource) {
                lease = await videoControl.from(req.params.lease, {
                    admin: true,
                });
            } else if (auth instanceof AuthUser) {
                const user = auth as AuthUser;

                lease = await videoControl.from(req.params.lease, {
                    username: user.email,
                    admin: user.is_admin(),
                });

                if (!user.is_admin() && lease.username !== user.email) {
                    lease = videoControl.redact(lease, user.email, await userChannelList(config, user.email));
                }
            } else {
                throw new Err(401, null, 'Unauthorized');
            }

            res.json(lease);
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/video/lease/:lease/metadata', {
        name: 'Get Lease Metadata',
        group: 'VideoLease',
        description: 'Get a single Video Lease Metadata',
        params: Type.Object({
            lease: Type.Union([Type.Integer(), Type.String()]),
        }),
        res: Type.Object({
            path: Type.Optional(PathListItem),
            protocols: Protocols,
        }),
        security: Auth.security({ resources: [AuthResourceAccess.LEASE] }),
    }, async (req, res) => {
        try {
            const auth = await Auth.is_auth(config, req);

            let lease: Static<typeof VideoLeaseResponse>;
            if (auth instanceof AuthResource) {
                lease = await videoControl.from(req.params.lease, {
                    admin: true,
                });
            } else if (auth instanceof AuthUser) {
                const user = auth as AuthUser;

                lease = await videoControl.from(req.params.lease, {
                    username: user.email,
                    admin: user.is_admin(),
                });
            } else {
                throw new Err(401, null, 'Unauthorized');
            }

            const protocols = await videoControl.protocols(lease);

            try {
                res.json({
                    protocols,
                    path: await videoControl.path(lease.path),
                });
            } catch (err) {
                console.error(err);
                res.json({ protocols });
            }
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.post('/video/lease/:lease/share', {
        name: 'Share Lease',
        group: 'VideoLease',
        description: `
            Create a time limited link to watch a secure lease in a browser without a CloudTAK account

            Users who cannot otherwise access the lease must provide its read credentials
        `,
        params: Type.Object({
            lease: Type.Union([Type.Integer(), Type.String()]),
        }),
        body: Type.Object({
            duration: Type.Integer({
                minimum: 60,
                maximum: ECSVideoControl.ShareMax,
                description: 'Seconds until the link expires',
            }),
            username: Type.Optional(Type.String({ description: 'Read username of the lease' })),
            password: Type.Optional(Type.String({ description: 'Read password of the lease' })),
        }),
        res: Type.Object({
            url: Type.String(),
            expiration: Type.String(),
        }),
        security: Auth.security(),
    }, async (req, res) => {
        try {
            const user = await Auth.as_user(config, req);

            let lease: Static<typeof VideoLeaseResponse>;
            if (req.body.username !== undefined || req.body.password !== undefined) {
                try {
                    lease = await videoControl.fromUnchecked(req.params.lease);
                } catch {
                    throw new Err(400, null, 'Invalid Access credentials');
                }

                if (!videoControl.holdsRead(lease, req.body.username, req.body.password)) {
                    throw new Err(400, null, 'Invalid Access credentials');
                }
            } else {
                lease = await videoControl.from(req.params.lease, {
                    username: user.email,
                    admin: user.is_admin(),
                });
            }

            res.json(await videoControl.share(lease, req.body.duration));
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.post('/video/lease', {
        name: 'Create Lease',
        group: 'VideoLease',
        description: 'Create a new video Lease',
        body: Type.Object({
            name: Type.String({
                description: 'Human readable name',
            }),
            ephemeral: Type.Boolean({
                description: 'CloudTAK View lease - hidden in streaming list',
                default: false,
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
            channel: Type.Optional(Type.Union([Type.Null(), Type.String()])),
            proxy: Type.Optional(Type.String()),
        }),
        res: VideoLeaseResponse,
        security: Auth.security(),
    }, async (req, res) => {
        try {
            const user = await Auth.as_user(config, req);

            const lease = await videoControl.generate({
                name: req.body.name,
                ephemeral: req.body.ephemeral,
                channel: req.body.channel,
                share: req.body.share,
                expiration: ECSVideoControl.expiration(req.body, user.is_admin()) ?? null,
                source_id: req.body.source_id,
                source_type: req.body.source_type,
                source_model: req.body.source_model,
                recording: req.body.recording,
                publish: req.body.publish,
                path: randomUUID(),
                secure: req.body.secure,
                username: user.email,
                proxy: req.body.proxy,
                admin: user.is_admin(),
            });

            res.json(lease);
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.patch('/video/lease/:lease', {
        name: 'Update Lease',
        group: 'VideoLease',
        description: 'Update a video Lease',
        params: Type.Object({
            lease: Type.Integer(),
        }),
        body: Type.Object({
            name: Type.Optional(Type.String()),
            duration: Type.Integer({
                minimum: 0,
                default: 60 * 60,
                description: 'Duration in Seconds',
            }),
            source_id: Type.Optional(Type.Union([Type.Null(), Type.String()])),
            source_type: Type.Optional(Type.Enum(VideoLease_SourceType)),
            source_model: Type.Optional(Type.String()),
            channel: Type.Optional(Type.Union([Type.Null(), Type.String()])),
            secure: Type.Optional(Type.Boolean()),
            recording: Type.Optional(Type.Boolean({
                description: 'Record streams to disk',
            })),
            publish: Type.Optional(Type.Boolean({
                description: 'Publish stream URL to TAK Server Video Manager',
            })),
            share: Type.Optional(Type.Boolean({
                description: 'Allow other users to manage lease if they are also members of the channel',
            })),
            permanent: Type.Optional(Type.Boolean({
                description: 'System Admins can create non-expiring leases',
            })),
            proxy: Type.Optional(Type.String()),
        }),
        res: VideoLeaseResponse,
        security: Auth.security(),
    }, async (req, res) => {
        try {
            const user = await Auth.as_user(config, req);

            const lease = await videoControl.commit(req.params.lease, {
                name: req.body.name,
                channel: req.body.channel ? req.body.channel : null,
                share: req.body.share,
                secure: req.body.secure,
                recording: req.body.recording,
                publish: req.body.publish,
                expiration: ECSVideoControl.expiration(req.body, user.is_admin()) ?? null,
                source_id: req.body.source_id,
                source_type: req.body.source_type,
                source_model: req.body.source_model,
                proxy: req.body.proxy,
            }, {
                username: user.email,
                admin: user.is_admin(),
            });

            res.json(lease);
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.delete('/video/lease/:lease', {
        name: 'Delete Lease',
        group: 'VideoLease',
        description: 'Delete a video Lease',
        params: Type.Object({
            lease: Type.Integer(),
        }),
        res: StandardResponse,
        security: Auth.security(),
    }, async (req, res) => {
        try {
            const user = await Auth.as_user(config, req);

            await videoControl.delete(req.params.lease, {
                username: user.email,
                admin: user.is_admin(),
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

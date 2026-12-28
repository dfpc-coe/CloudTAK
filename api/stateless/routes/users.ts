import { Type, Static } from '@sinclair/typebox';
import { getTableColumns } from 'drizzle-orm';
import Schema from '@openaddresses/batch-schema';
import Err from '@openaddresses/batch-error';
import Auth from '../../common/auth.js';
import { revokeSessions, revokeWebSockets } from '../lib/user/session.js';
import { StandardResponse, ProfileResponse, ProfileListResponse, CertificateResponse } from '../../common/types.js';
import type ConfigStateless from '../config.js';
import { TAKRole, TAKGroup } from '@tak-ps/node-tak/lib/api/types';
import { Profile, ProfileSession } from '../../common/schema.js';
import * as Default from '../lib/constants.js';
import ProfileControl from '../lib/control/profile.js';
import UserControl from '../lib/control/user.js';
import Provider from '../lib/provider.js';
import { canonicalUsername } from '../../common/models/Profile.js';
import { ProfileSessionControl } from '../../common/control/nested.js';

const UserResponse = Type.Composite([
    ProfileResponse,
    Type.Object({
        certificate: Type.Optional(CertificateResponse),
        oidc_sub: Type.Unsafe<string | null>({
            type: ['string', 'null'],
            description: 'Subject of the user at the OIDC Identity Provider, bound on their first SSO login',
        }),
    }),
]);

const UserPatchBody = Type.Object({
    tak_callsign: Type.Optional(Type.String()),
    tak_remarks: Type.Optional(Type.String()),
    tak_group: Type.Optional(Type.Enum(TAKGroup)),
    tak_type: Type.Optional(Type.String()),
    tak_role: Type.Optional(Type.Enum(TAKRole)),

    system_admin: Type.Optional(Type.Boolean()),
    oidc_sub: Type.Optional(Type.Unsafe<string | null>({
        type: ['string', 'null'],
        minLength: 1,
        description: 'Subject of the user at the OIDC Identity Provider, whose SSO logins are this user whatever their email address - null unlinks the user, the next SSO login with their email address is linked in its place',
    })),
    disabled: Type.Optional(Type.Boolean({
        description: 'Disable (true) or re-enable (false) the user - disabling also removes all of their login sessions',
    })),
});

type UserPatchBodyType = Static<typeof UserPatchBody>;
type UserPatchValue = UserPatchBodyType[keyof UserPatchBodyType];

export default async function router(schema: Schema, config: ConfigStateless) {
    const sessionControl = new ProfileSessionControl(config);
    const profileControl = new ProfileControl(config);
    const userControl = new UserControl(config);

    await schema.get('/user', {
        name: 'List Users',
        group: 'User',
        description: 'Let Admins see users of the system',
        query: Type.Object({
            limit: Default.Limit,
            page: Default.Page,
            order: Default.Order,
            sort: Type.String({
                default: 'last_login',
                enum: Object.keys(getTableColumns(Profile)),
            }),
            filter: Default.Filter,
            disabled: Type.Optional(Type.Boolean({
                description: 'Only return users that have (true) or have not (false) been deprovisioned',
            })),
        }),
        res: Type.Object({
            total: Type.Integer(),
            items: Type.Array(ProfileListResponse),
        }),
        security: Auth.security({ admin: true }),
    }, async (req, res) => {
        try {
            const list = await config.models.Profile.listUsers({
                filter: req.query.filter,
                disabled: req.query.disabled,
                sort: req.query.sort,
                order: req.query.order,
                limit: req.query.limit,
                page: req.query.page,
            });

            const profiles = list.items;
            const presence = await config.hub.wsPresence(profiles.map(user => user.username));

            res.json({
                total: list.total,
                items: profiles.map((user) => {
                    return {
                        active: presence[user.username].active,
                        certificate: Provider.certificate(user.auth?.cert),
                        ...user,
                        name: user.name || 'Unknown',
                    };
                }),
            });
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.patch('/user/:username', {
        name: 'Update User',
        group: 'User',
        description: 'Update a User',
        params: Type.Object({
            username: Type.String(),
        }),
        body: UserPatchBody,
        res: UserResponse,
        security: Auth.security({ admin: true }),
    }, async (req, res) => {
        try {
            const username = canonicalUsername(req.params.username);
            const user = await Auth.as_user(config, req);

            const profileBody = req.body as UserPatchBodyType;

            if (profileBody.disabled && username === user.email) {
                throw new Err(400, null, 'A System Administrator cannot disable their own account');
            }

            const profile_body: { system_admin?: boolean; oidc_sub?: string | null } = {};
            const profile_config: Record<string, UserPatchValue> = {};

            for (const key of Object.keys(profileBody) as Array<keyof UserPatchBodyType>) {
                if (key === 'system_admin') {
                    profile_body.system_admin = profileBody[key];
                } else if (key === 'oidc_sub') {
                    profile_body.oidc_sub = profileBody[key];
                } else if (key === 'disabled') {
                    continue;
                } else {
                    profile_config[String(key).replace('_', '::')] = profileBody[key];
                }
            }

            if (profile_body.oidc_sub) {
                const linked = await config.models.Profile.fromSubject(profile_body.oidc_sub);

                if (linked && linked.username !== username) {
                    throw new Err(400, null, `This SSO Identity is already linked to ${linked.username}`);
                }
            }

            if (Object.keys(profile_body).length) {
                await config.models.Profile.commit(username, profile_body);
            }

            if (profile_body.system_admin === false) {
                await revokeWebSockets(config, { elevated: [username] });
            }

            if (Object.keys(profile_config).length) {
                await config.models.ProfileConfig.commit(username, profile_config);
            }

            if (profileBody.disabled !== undefined) {
                await userControl.disable(username, profileBody.disabled);
            }

            const { auth, oidc_sub } = await profileControl.from(user, username);

            res.json({
                ...await profileControl.augmented_from(user, username),
                oidc_sub,
                certificate: Provider.certificate(auth?.cert),
            });
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/user/:username', {
        name: 'Get User',
        group: 'User',
        description: 'Let Admins see a given user of the system',
        params: Type.Object({
            username: Type.String(),
        }),
        res: UserResponse,
        security: Auth.security({ admin: true }),
    }, async (req, res) => {
        try {
            const username = canonicalUsername(req.params.username);
            const user = await Auth.as_user(config, req);
            const profile = await profileControl.augmented_from(user, username);

            const { auth, oidc_sub } = await profileControl.from(user, username);
            const cert = auth?.cert;
            const certificate = Provider.certificate(cert);

            if (certificate && cert) {
                // Best effort - the TAK Server revocation record supplements the local metadata
                try {
                    const status = await new Provider(config).status(cert);
                    if (status) {
                        certificate.known = status.known;
                        certificate.revoked = status.revoked;
                        certificate.revocationDate = status.revocationDate;
                    }
                } catch (err) {
                    console.error(err);
                }
            }

            res.json({
                ...profile,
                oidc_sub,
                certificate,
            });
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.delete('/user/:username', {
        name: 'Erase User',
        group: 'User',
        description: `
            Irreversibly erase the personal data of a user.

            Everything the user owns is deleted, followed by the user itself.
            Connections, Layers & Data Syncs created by the user are retained with their author cleared.
            The username must be repeated as a query parameter to confirm the action.
        `,
        params: Type.Object({
            username: Type.String(),
        }),
        query: Type.Object({
            username: Type.String({
                description: 'Must match the username being erased',
            }),
        }),
        res: StandardResponse,
        security: Auth.security({ admin: true }),
    }, async (req, res) => {
        try {
            const username = canonicalUsername(req.params.username);
            const user = await Auth.as_user(config, req);

            if (canonicalUsername(req.query.username) !== username) {
                throw new Err(400, null, 'Confirmation username does not match the user being erased');
            } else if (username === user.email) {
                throw new Err(400, null, 'A System Administrator cannot erase their own account');
            }

            await profileControl.from(user, username);

            await userControl.erase(username);

            res.json({
                status: 200,
                message: 'User Erased',
            });
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/user/:username/session', {
        name: 'List User Sessions',
        group: 'User',
        description: 'List login sessions for a given user - users may list their own sessions, Admins may list any user',
        params: Type.Object({
            username: Type.String(),
        }),
        query: Type.Object({
            limit: Default.Limit,
            page: Default.Page,
            order: Default.Order,
            sort: Type.String({
                default: 'created',
                enum: Object.keys(ProfileSession),
            }),
        }),
        res: Type.Object({
            total: Type.Integer(),
            items: Type.Array(Type.Object({
                id: Type.String(),
                username: Type.String(),
                created: Type.String(),
                ip: Type.String(),
                device_type: Type.String(),
                browser: Type.String(),
                os: Type.String(),
                user_agent: Type.String(),
                active: Type.Boolean(),
                push: Type.Boolean({ description: 'The device of this session receives push notifications' }),
            })),
        }),
        security: Auth.security(),
    }, async (req, res) => {
        try {
            const username = canonicalUsername(req.params.username);
            const user = await Auth.as_user(config, req);

            userControl.ensureSessionAccess(user, username, 'list');

            const list = await config.models.ProfileSession.listFor(username, {
                limit: req.query.limit,
                page: req.query.page,
                sort: req.query.sort,
                order: req.query.order,
            });

            const presence = await config.hub.wsPresence([username]);
            const activeSessions = new Set<string>(presence[username].sessions);

            res.json({
                total: list.total,
                items: list.items.map(item => ({
                    id: item.id,
                    username: item.username,
                    created: item.created,
                    ip: item.ip,
                    device_type: item.device_type,
                    browser: item.browser,
                    os: item.os,
                    user_agent: item.user_agent,
                    active: activeSessions.has(item.id),
                    push: !!item.push_token,
                })),
            });
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.patch('/user/:username/session/:session', {
        name: 'Update User Session',
        group: 'User',
        description: 'Update the login session making the request',
        params: Type.Object({
            username: Type.String(),
            session: Type.String(),
        }),
        body: Type.Object({
            push_token: Type.Union([
                Type.String({ minLength: 1, maxLength: 4096 }),
                Type.Null(),
            ], { description: 'Firebase Cloud Messaging registration token of the device, which receives push notifications until the session ends' }),
        }),
        res: StandardResponse,
        security: Auth.security(),
    }, async (req, res) => {
        try {
            const username = canonicalUsername(req.params.username);
            const user = await Auth.as_user(config, req);

            if (username !== user.email || req.params.session !== user.session) {
                throw new Err(403, null, 'A login session can only be updated by itself');
            }

            if (req.body.push_token === null) {
                await config.models.ProfileSession.commit(user.session, { push_token: null });
            } else {
                await config.models.ProfileSession.setPush(user.session, req.body.push_token);
            }

            res.json({
                status: 200,
                message: 'Session Updated',
            });
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.delete('/user/:username/session/:session', {
        name: 'Delete User Session',
        group: 'User',
        description: 'Terminate a login session, revoking its login and refresh tokens - users may terminate their own sessions, Admins may terminate any',
        params: Type.Object({
            username: Type.String(),
            session: Type.String(),
        }),
        res: StandardResponse,
        security: Auth.security(),
    }, async (req, res) => {
        try {
            const username = canonicalUsername(req.params.username);
            const user = await Auth.as_user(config, req);

            userControl.ensureSessionAccess(user, username, 'terminate');

            const session = await sessionControl.from(username, req.params.session);

            await revokeSessions(config, [session.id]);

            res.json({
                status: 200,
                message: 'Session Terminated',
            });
        } catch (err) {
            Err.respond(err, res);
        }
    });
}

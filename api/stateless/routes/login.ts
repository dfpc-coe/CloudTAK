import Err from '@openaddresses/batch-error';
import Auth, { AuthUserAccessType } from '../../common/auth.js';
import type ConfigStateless from '../config.js';
import Schema from '@openaddresses/batch-schema';
import { Type } from '@sinclair/typebox';
import Provider from '../lib/provider.js';
import UserControl from '../lib/control/user.js';
import OIDCControl, { OIDC_COOKIE, OIDC_COOKIE_PATH, OIDC_STATE_MS } from '../lib/control/oidc.js';
import {
    discovery,
    authorizationUrl,
    exchangeCode,
    endSessionUrl,
    userinfo,
    identityFromClaims,
    cookieValue,
    errorMessage,
    returnToClient,
} from '../lib/oidc.js';
import {
    LoginResponse,
    CertificateStatusResponse,
    certificateStatus,
    issueSession,
    recordLogin,
    refreshSession,
} from '../lib/user/session.js';
import ProfileControl from '../../common/control/profile.js';

const PASSWORD_RESTRICTED = 'Username/Password login is restricted to System Administrators - Please use SSO';

export default async function router(schema: Schema, config: ConfigStateless) {
    const profileControl = new ProfileControl(config);
    const oidcControl = new OIDCControl(config);
    const userControl = new UserControl(config);

    await schema.post('/login', {
        security: [],
        name: 'Create Login',
        group: 'Login',
        body: Type.Object({
            username: Type.String({
                description: 'Case-Insensitive username',
            }),
            password: Type.String(),
        }),
        res: LoginResponse,
    }, async (req, res) => {
        try {
            if (!config.server.auth.key || !config.server.auth.cert || !config.server.webtak) {
                throw new Err(400, null, 'Server has not been configured');
            }

            const provider = new Provider(config);
            const enforced = await oidcControl.enforced();

            // Checked before the login is able to create a Profile or issue a certificate
            if (enforced) {
                const { username } = await provider.authenticate(req.body.username, req.body.password);

                if (!(await config.models.Profile.optional(username))?.system_admin) {
                    throw new Err(403, null, PASSWORD_RESTRICTED);
                }
            }

            const username = await provider.login(req.body.username, req.body.password);
            const profile = await recordLogin(config, username);

            // The User Provider may have just removed the role
            if (enforced && !profile.system_admin) {
                throw new Err(403, null, PASSWORD_RESTRICTED);
            }

            res.json(await issueSession(config, req, profile));
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.post('/login/refresh', {
        security: [],
        name: 'Refresh Login',
        group: 'Login',
        description: 'Exchange a refresh token for a new login token - the refresh token is single use, a replacement is returned and the session expiry is extended',
        body: Type.Object({
            refresh: Type.String(),
        }),
        res: LoginResponse,
    }, async (req, res) => {
        try {
            res.json(await refreshSession(config, req.body.refresh));
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/login/certificate', {
        name: 'Get Certificate Status',
        group: 'Login',
        description: 'Check whether the TAK certificate of the authenticated user must be renewed',
        res: CertificateStatusResponse,
        security: Auth.security(),
    }, async (req, res) => {
        try {
            const user = await Auth.as_user(config, req);
            const profile = await profileControl.from(user, user.email);

            if (!config.server.auth.key || !config.server.auth.cert) {
                res.json({});
                return;
            }

            res.json(await certificateStatus(config, profile));
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.post('/login/certificate', {
        name: 'Renew Certificate',
        group: 'Login',
        description: 'Regenerate the TAK certificate of the authenticated user if it is missing, revoked, expired or about to expire - the login session is unchanged',
        body: Type.Object({
            password: Type.String({ minLength: 1 }),
        }),
        res: CertificateStatusResponse,
        security: Auth.security(),
    }, async (req, res) => {
        try {
            const user = await Auth.as_user(config, req);

            if (!config.server.auth.key || !config.server.auth.cert || !config.server.webtak) {
                throw new Err(400, null, 'Server has not been configured');
            }

            const profile = await new Provider(config).valid(
                await profileControl.from(user, user.email),
                req.body.password,
            );

            res.json(await certificateStatus(config, profile));
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/login', {
        name: 'Get Login',
        group: 'Login',
        res: Type.Object({
            email: Type.String(),
            access: AuthUserAccessType,
        }),
        security: Auth.security(),
    }, async (req, res) => {
        try {
            const user = await Auth.as_user(config, req);

            const profile = await profileControl.from(user, user.email);

            // If the server hasn't been configured the user won't have a valid cert
            if (config.server.auth.key && config.server.auth.cert) {
                const provider = new Provider(config);
                await provider.valid(profile);
            }

            res.json({
                email: user.email,
                access: user.access,
            });
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/login/oidc', {
        security: [],
        name: 'OIDC Login',
        group: 'Login',
        description: 'Redirect the browser to the configured OIDC Identity Provider to begin an SSO login',
        query: Type.Object({
            challenge: Type.String({
                pattern: '^[A-Za-z0-9_-]{43}$',
                description: 'base64url SHA-256 of a verifier held by the client - the login returns a one-time code that only this verifier can exchange for a session',
            }),
            app: Type.Optional(Type.Boolean({
                description: 'Return to the mobile app by its URL scheme instead of to the web login page',
            })),
        }),
    }, async (req, res) => {
        const app = req.query.app === true;

        try {
            const oidc = await oidcControl.settings();
            const disc = await discovery(oidc.discovery);

            const { state, nonce } = oidcControl.state(req.query.challenge, app);

            res.cookie(OIDC_COOKIE, nonce, {
                httpOnly: true,
                sameSite: 'lax',
                secure: config.API_URL.startsWith('https://'),
                maxAge: OIDC_STATE_MS,
                path: OIDC_COOKIE_PATH,
            });

            res.redirect(authorizationUrl(disc, oidc, state));
        } catch (err) {
            console.error('OIDC login error:', err);
            returnToClient(res, app, { sso_error: errorMessage(err) });
        }
    });

    await schema.get('/login/oidc/callback', {
        security: [],
        name: 'OIDC Login Callback',
        group: 'Login',
        description: 'OIDC Authorization Code callback - validates the user, renews their TAK certificate if it needs it and returns a one-time code to the client that began the login',
        query: Type.Object({
            code: Type.Optional(Type.String()),
            state: Type.Optional(Type.String()),
            error: Type.Optional(Type.String()),
            error_description: Type.Optional(Type.String()),
        }),
    }, async (req, res) => {
        let app = false;

        try {
            res.clearCookie(OIDC_COOKIE, { path: OIDC_COOKIE_PATH });

            if (!req.query.state) {
                throw new Err(400, null, 'OIDC Callback is missing state');
            }

            const state = oidcControl.parse(req.query.state);
            app = state.app;

            if (req.query.error) {
                throw new Err(401, null, req.query.error_description || req.query.error);
            } else if (!req.query.code) {
                throw new Err(400, null, 'OIDC Callback is missing code');
            } else if (!config.server.auth.key || !config.server.auth.cert || !config.server.webtak) {
                throw new Err(400, null, 'Server has not been configured');
            }

            oidcControl.verify(state, cookieValue(req.headers.cookie, OIDC_COOKIE));

            const oidc = await oidcControl.settings();
            const disc = await discovery(oidc.discovery);
            const accessToken = await exchangeCode(disc, oidc, req.query.code);
            const identity = identityFromClaims(await userinfo(disc, accessToken));
            const { subject } = identity;

            const existing = await oidcControl.profile(identity);
            const username = existing?.username ?? identity.email;

            if (existing?.disabled) {
                throw new Err(403, null, 'User is disabled - Contact your administrator');
            }

            const certificate = existing
                ? await certificateStatus(config, existing)
                : { certRenewalRequired: true, certExpired: true };

            let auth;
            if (certificate.certRenewalRequired) {
                try {
                    auth = await oidcControl.enroll(username, accessToken);
                } catch (err) {
                    console.error(`OIDC certificate enrollment failed for ${username}:`, err);
                }
            }

            // There is no password to fall back on, so a login without a usable certificate cannot proceed
            if (!auth && certificate.certExpired) {
                throw new Err(403, null, 'The TAK Server did not issue a certificate for this account - Contact your administrator');
            }

            if (existing) {
                await config.models.Profile.commit(username, {
                    oidc_sub: subject,
                    ...(auth ? { auth } : {}),
                });
            } else {
                await userControl.generate({ username, oidc_sub: subject, auth });
            }

            if (auth) await new Provider(config).profileSync(username);

            await recordLogin(config, username);

            returnToClient(res, app, { code: oidcControl.code(username, state.challenge) });
        } catch (err) {
            console.error('OIDC callback error:', err);
            returnToClient(res, app, { sso_error: errorMessage(err) });
        }
    });

    await schema.post('/login/oidc/exchange', {
        security: [],
        name: 'OIDC Login Exchange',
        group: 'Login',
        description: 'Exchange the one-time code an SSO login returned, with the verifier that began it, for a CloudTAK session',
        body: Type.Object({
            code: Type.String(),
            verifier: Type.String({ minLength: 32, maxLength: 128 }),
        }),
        res: LoginResponse,
    }, async (req, res) => {
        try {
            const profile = await profileControl.fromUnchecked(oidcControl.redeem(req.body.code, req.body.verifier));

            if (profile.disabled) {
                throw new Err(403, null, 'User is disabled - Contact your administrator');
            }

            res.json(await issueSession(config, req, profile));
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/logout', {
        security: [],
        name: 'Logout',
        group: 'Login',
        description: 'Redirect the browser to the OIDC Identity Provider end session endpoint if one is configured, otherwise to the login page',
    }, async (req, res) => {
        try {
            const oidc = await oidcControl.settings();
            const disc = await discovery(oidc.discovery);

            res.redirect(endSessionUrl(disc, oidc) || '/login');
        } catch (err) {
            if (!(err instanceof Err)) console.error('OIDC logout error:', err);
            res.redirect('/login');
        }
    });
}

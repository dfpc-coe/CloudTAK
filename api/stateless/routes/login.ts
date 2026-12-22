import Err from '@openaddresses/batch-error';
import Auth, { AuthUserAccess } from '../../common/auth.js';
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
    usernameFromClaims,
    safeInAppRedirect,
    cookieValue,
    errorMessage,
    appRedirectPage,
} from '../lib/oidc.js';
import { LoginResponse, CertificateStatusResponse, certificateStatus, issueSession, refreshSession } from '../lib/user/session.js';

export default async function router(schema: Schema, config: ConfigStateless) {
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
            const oidc = await config.models.Setting.typedMany({
                'oidc::enabled': false,
                'oidc::enforced': false,
            });

            let profile;

            if (config.server.auth.key && config.server.auth.cert && config.server.webtak) {
                const provider = new Provider(config);
                const email = await provider.login(req.body.username, req.body.password);

                if (oidc['oidc::enabled'] && oidc['oidc::enforced']) {
                    const { system_admin } = await config.models.Profile.from(email);
                    if (!system_admin) {
                        throw new Err(403, null, 'Username/Password login is restricted to System Administrators - Please use SSO');
                    }
                }

                const cotak = config.user?.get('cotak');
                if (cotak && cotak.configured) {
                    try {
                        const response = await cotak.login(email);

                        // `phone` is stored as a profile setting rather than a Profile column
                        const { phone, ...profileData } = response;

                        await config.models.Profile.commit(email, {
                            ...profileData,
                            last_login: new Date().toISOString(),
                        });

                        if (phone !== undefined) {
                            await config.models.ProfileConfig.commit(email, { 'tak::phone': String(phone ?? '') });
                        }
                    } catch (err) {
                        console.error(err);

                        await config.models.Profile.commit(email, {
                            last_login: new Date().toISOString(),
                        });
                    }
                } else {
                    await config.models.Profile.commit(email, {
                        last_login: new Date().toISOString(),
                    });
                }

                profile = await config.models.Profile.from(email);
            } else {
                throw new Err(400, null, 'Server has not been configured');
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
    }, async (req, res) => {
        try {
            const user = await Auth.as_user(config, req);
            const profile = await config.models.Profile.from(user.email);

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
    }, async (req, res) => {
        try {
            const user = await Auth.as_user(config, req);

            if (!config.server.auth.key || !config.server.auth.cert || !config.server.webtak) {
                throw new Err(400, null, 'Server has not been configured');
            }

            const profile = await new Provider(config).valid(
                await config.models.Profile.from(user.email),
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
            access: Type.Enum(AuthUserAccess),
        }),
    }, async (req, res) => {
        try {
            const user = await Auth.as_user(config, req);

            const profile = await config.models.Profile.from(user.email);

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
            redirect: Type.Optional(Type.String({
                description: 'In-App location to navigate to after a successful login',
            })),
            app_challenge: Type.Optional(Type.String({
                pattern: '^[A-Za-z0-9_-]{43}$',
                description: 'Mobile app only: base64url SHA-256 of a verifier held by the app. The login then returns to the app by URL scheme with a one-time code in place of a session',
            })),
        }),
    }, async (req, res) => {
        try {
            const oidc = await oidcControl.settings();
            const disc = await discovery(oidc.discovery);

            const { state, nonce } = oidcControl.state(safeInAppRedirect(req.query.redirect), req.query.app_challenge);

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

            if (req.query.app_challenge) {
                res.type('html').send(appRedirectPage({ sso_error: errorMessage(err) }));
            } else {
                res.redirect(`/login?sso_error=${encodeURIComponent(errorMessage(err))}`);
            }
        }
    });

    await schema.get('/login/oidc/callback', {
        security: [],
        name: 'OIDC Login Callback',
        group: 'Login',
        description: 'OIDC Authorization Code callback - exchanges the code, validates the user and hands a CloudTAK session to the login page in the URL fragment',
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

            const state = req.query.state ? oidcControl.parse(req.query.state) : undefined;
            app = !!state?.challenge;

            if (req.query.error) {
                throw new Err(401, null, req.query.error_description || req.query.error);
            } else if (!req.query.code || !state) {
                throw new Err(400, null, 'OIDC Callback is missing code or state');
            } else if (!config.server.auth.key || !config.server.auth.cert || !config.server.webtak) {
                throw new Err(400, null, 'Server has not been configured');
            }

            oidcControl.verify(state, cookieValue(req.headers.cookie, OIDC_COOKIE));

            const oidc = await oidcControl.settings();
            const disc = await discovery(oidc.discovery);
            const tokens = await exchangeCode(disc, oidc, req.query.code);
            const email = usernameFromClaims(await userinfo(disc, tokens.access_token));

            let profile;
            try {
                profile = await config.models.Profile.from(email);
            } catch (err) {
                if (!(err instanceof Error) || !err.message.includes('Item Not Found')) throw err;
            }

            if (profile?.disabled) {
                throw new Err(403, null, 'User is disabled - Contact your administrator');
            }

            const provider = new Provider(config);
            const renew = Provider.certificateRenewalRequired(profile?.auth?.cert);
            let usable = !Provider.certificateExpired(profile?.auth?.cert);

            if (profile && !renew) {
                try {
                    await provider.valid(profile);
                } catch (err) {
                    if (err instanceof Err && err.status === 401) {
                        usable = false;
                    } else {
                        // TAK Server is unreachable - don't block login on a check we can't perform
                        console.error(err);
                    }
                }
            }

            let auth;
            if (renew || !usable) {
                try {
                    auth = await oidcControl.enroll(email, tokens.access_token);
                } catch (err) {
                    console.error(`OIDC certificate enrollment failed for ${email}:`, err);
                }
            }

            // There is no password to fall back on, so a login without a usable certificate cannot proceed
            if (!auth && !usable) {
                throw new Err(403, null, 'The TAK Server did not issue a certificate for this account - Contact your administrator');
            }

            if (profile) {
                profile = await config.models.Profile.commit(email, {
                    last_login: new Date().toISOString(),
                    ...(auth ? { auth } : {}),
                });
            } else {
                profile = await userControl.generate({
                    username: email,
                    auth,
                    last_login: new Date().toISOString(),
                });
            }

            if (auth) await provider.profileSync(email);

            if (state.challenge) {
                res.type('html').send(appRedirectPage({
                    code: oidcControl.appCode(profile.username, state.challenge),
                }));
                return;
            }

            const payload = Buffer.from(JSON.stringify({
                ...await issueSession(config, req, profile),
                ...(safeInAppRedirect(state.redirect) ? { redirect: state.redirect } : {}),
            })).toString('base64url');

            res.redirect(`/login#sso=${payload}`);
        } catch (err) {
            console.error('OIDC callback error:', err);

            if (app) {
                res.type('html').send(appRedirectPage({ sso_error: errorMessage(err) }));
            } else {
                res.redirect(`/login?sso_error=${encodeURIComponent(errorMessage(err))}`);
            }
        }
    });

    await schema.post('/login/oidc/exchange', {
        security: [],
        name: 'OIDC App Login Exchange',
        group: 'Login',
        description: 'Exchange the one-time code returned to the mobile app after an SSO login, with the verifier that began it, for a CloudTAK session',
        body: Type.Object({
            code: Type.String(),
            verifier: Type.String({ minLength: 32, maxLength: 128 }),
        }),
        res: LoginResponse,
    }, async (req, res) => {
        try {
            const profile = await config.models.Profile.from(oidcControl.redeem(req.body.code, req.body.verifier));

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

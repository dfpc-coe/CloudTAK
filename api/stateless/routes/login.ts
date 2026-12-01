import jwt from 'jsonwebtoken';
import Err from '@openaddresses/batch-error';
import Auth, { AuthUserAccess } from '../../common/auth.js';
import type ConfigStateless from '../config.js';
import Schema from '@openaddresses/batch-schema';
import { Type } from '@sinclair/typebox';
import { TAKAPI, APIAuthToken } from '@tak-ps/node-tak';
import Provider from '../lib/provider.js';
import UserControl from '../lib/control/user.js';
import {
    discovery,
    authorizationUrl,
    exchangeCode,
    userinfo,
    usernameFromClaims,
    safeInAppRedirect,
    type OIDCConfig,
} from '../lib/oidc.js';
import { LoginResponse, issueSession, refreshSession, certificateStatus } from '../lib/user/session.js';

/**
 * Load OIDC client settings from the DB-backed config (Admin UI / CLOUDTAK_Config_*).
 */
async function oidcSettings(config: ConfigStateless): Promise<OIDCConfig> {
    const settings = await config.models.Setting.typedMany({
        'oidc::enabled': false,
        'oidc::discovery': '',
        'oidc::client': '',
        'oidc::secret': '',
        'oidc::redirect': '',
        'oidc::scopes': '',
    });

    if (!settings['oidc::enabled']) {
        throw new Err(403, null, 'OIDC authentication is not enabled');
    }

    const discoveryUrl = settings['oidc::discovery'];
    const client = settings['oidc::client'];
    const secret = settings['oidc::secret'];

    if (!discoveryUrl || !client || !secret) {
        throw new Err(400, null, 'OIDC authentication is not fully configured');
    }

    return {
        discovery: discoveryUrl,
        client,
        secret,
        redirect: settings['oidc::redirect'] || `${config.API_URL}/api/login/oidc/callback`,
        scopes: settings['oidc::scopes'] || 'openid profile email',
    };
}

function ssoErrorMessage(err: unknown): string {
    if (err instanceof Err) return err.message;
    if (err instanceof Error) return err.message;
    return 'SSO Login Failed';
}

/**
 * Best-effort TAK cert enroll/renew using the IdP access token (CoreConfig oauth).
 * Failures are non-fatal — session still issues; client may prompt for password renew.
 */
async function enrollWithAccessToken(
    config: ConfigStateless,
    username: string,
    accessToken: string,
): Promise<boolean> {
    if (!config.server.webtak) return false;

    try {
        const api = await TAKAPI.init(new URL(config.server.webtak), new APIAuthToken(accessToken));
        const auth = await api.Credentials.generate({ username });
        await config.models.Profile.commit(username, { auth });
        const provider = new Provider(config);
        await provider.profileSync(username);
        return true;
    } catch (err) {
        console.error(`OIDC TAK certificate enroll failed for ${username}:`, err);
        return false;
    }
}

export default async function router(schema: Schema, config: ConfigStateless) {
    await schema.post('/login', {
        security: [],
        name: 'Create Login',
        group: 'Login',
        body: Type.Object({
            username: Type.String({
                description: 'Case-Sensitive username, if an email, the client MUST lowercase',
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

            if (oidc['oidc::enabled'] && oidc['oidc::enforced']) {
                throw new Err(403, null, 'Username/Password login is disabled - Please use SSO');
            }

            let profile;

            if (config.server.auth.key && config.server.auth.cert && config.server.webtak) {
                const provider = new Provider(config);
                const email = await provider.login(req.body.username, req.body.password);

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

    /**
     * Begin an OIDC SSO login - redirects the browser to the configured IdP's
     * authorization endpoint. The IdP redirects back to /login/oidc/callback
     * with an authorization code.
     */
    await schema.get('/login/oidc', {
        security: [],
        name: 'OIDC Login',
        group: 'Login',
        description: 'Redirect the browser to the configured OIDC Identity Provider to begin an SSO login',
        query: Type.Object({
            redirect: Type.Optional(Type.String({
                description: 'In-App location to navigate to after a successful login',
            })),
        }),
    }, async (req, res) => {
        try {
            const oidc = await oidcSettings(config);
            const disc = await discovery(oidc.discovery);

            const state = jwt.sign({
                t: 'oidc',
                ...(safeInAppRedirect(req.query.redirect) ? { r: safeInAppRedirect(req.query.redirect) } : {}),
            }, config.SigningSecret, { expiresIn: '10m' });

            res.redirect(authorizationUrl(disc, oidc, state));
        } catch (err) {
            console.error('OIDC login error:', err);
            res.redirect(`/login?sso_error=${encodeURIComponent(ssoErrorMessage(err))}`);
        }
    });

    /**
     * OIDC Authorization Code callback. Exchanges the code for tokens with the
     * IdP, loads UserInfo (email → CloudTAK username), provisions/loads the
     * profile, optionally enrolls a TAK cert via the IdP access token, then
     * hands the session to the frontend via `/login#sso=<base64url>`.
     */
    await schema.get('/login/oidc/callback', {
        security: [],
        name: 'OIDC Login Callback',
        group: 'Login',
        description: 'OIDC Authorization Code callback - exchanges the code, validates the user and establishes a CloudTAK session',
        query: Type.Object({
            code: Type.Optional(Type.String()),
            state: Type.Optional(Type.String()),
            error: Type.Optional(Type.String()),
            error_description: Type.Optional(Type.String()),
        }),
    }, async (req, res) => {
        try {
            if (req.query.error) {
                throw new Err(401, null, req.query.error_description || req.query.error);
            } else if (!req.query.code || !req.query.state) {
                throw new Err(400, null, 'OIDC Callback is missing code or state');
            }

            let state: { t?: string; r?: string };
            try {
                state = jwt.verify(req.query.state, config.SigningSecret) as { t?: string; r?: string };
            } catch (err) {
                throw new Err(401, err instanceof Error ? err : null, 'Invalid OIDC State - Please try logging in again');
            }
            if (state.t !== 'oidc') throw new Err(401, null, 'Invalid OIDC State - Please try logging in again');

            if (!config.server.auth.key || !config.server.auth.cert || !config.server.webtak) {
                throw new Err(400, null, 'Server has not been configured');
            }

            const oidc = await oidcSettings(config);
            const disc = await discovery(oidc.discovery);
            const tokens = await exchangeCode(disc, oidc, req.query.code);
            const claims = await userinfo(disc, tokens.access_token);
            const email = usernameFromClaims(claims);

            const userControl = new UserControl(config);
            let profile;
            try {
                profile = await config.models.Profile.from(email);
                await config.models.Profile.commit(email, {
                    last_login: new Date().toISOString(),
                });
                profile = await config.models.Profile.from(email);
            } catch (err) {
                if (err instanceof Error && err.message.includes('Item Not Found')) {
                    profile = await userControl.generate({
                        username: email,
                        auth: { ca: [], key: '', cert: '' },
                        last_login: new Date().toISOString(),
                    });
                } else {
                    throw err;
                }
            }

            if (profile.disabled) {
                throw new Err(403, null, 'User is disabled - Contact your administrator');
            }

            // Enroll/renew when missing or near expiry — TAK must trust this IdP (CoreConfig oauth)
            if (Provider.certificateRenewalRequired(profile.auth?.cert)) {
                await enrollWithAccessToken(config, email, tokens.access_token);
                profile = await config.models.Profile.from(email);
            } else if (profile.auth?.cert && profile.auth?.key) {
                // Probe for revocation; re-enroll if TAK rejects the stored cert
                try {
                    await new Provider(config).valid(profile);
                } catch (err) {
                    if (err instanceof Err && err.status === 401) {
                        await enrollWithAccessToken(config, email, tokens.access_token);
                        profile = await config.models.Profile.from(email);
                    } else {
                        console.error(err);
                    }
                }
            }

            profile = await config.models.Profile.from(email);

            const login = {
                ...await issueSession(config, req, profile),
                ...await certificateStatus(config, profile),
            };

            const payload = Buffer.from(JSON.stringify({
                ...login,
                ...(safeInAppRedirect(state.r) ? { redirect: safeInAppRedirect(state.r) } : {}),
            })).toString('base64url');

            return res.redirect(`/login#sso=${payload}`);
        } catch (err) {
            console.error('OIDC callback error:', err);
            return res.redirect(`/login?sso_error=${encodeURIComponent(ssoErrorMessage(err))}`);
        }
    });
}

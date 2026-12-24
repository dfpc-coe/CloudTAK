import Err from '@openaddresses/batch-error';
import Auth from '../../common/auth.js';
import type ConfigStateless from '../config.js';
import Schema from '@openaddresses/batch-schema';
import { Type } from '@sinclair/typebox';
import { LoginResponse, issueSession, certificateStatus } from '../lib/user/session.js';
import {
    generateRegistrationOptions,
    verifyRegistrationResponse,
    generateAuthenticationOptions,
    verifyAuthenticationResponse,
} from '@simplewebauthn/server';
import type {
    AuthenticatorTransport,
    RegistrationResponseJSON as WebAuthnRegistrationResponseJSON,
    AuthenticationResponseJSON as WebAuthnAuthenticationResponseJSON,
} from '@simplewebauthn/server';
import { ProfilePasskeyControl } from '../../common/control/personal.js';
import ProfileControl from '../../common/control/profile.js';

function rpFromConfig(config: ConfigStateless, req?: { headers: { origin?: string } }): { rpID: string; origin: string | string[] } {
    const url = new URL(config.API_URL);
    const origins: string[] = [url.origin];

    if (url.hostname === 'localhost' && req?.headers.origin && req.headers.origin !== url.origin) {
        try {
            const reqOrigin = new URL(req.headers.origin);
            if (reqOrigin.hostname === 'localhost') {
                origins.push(req.headers.origin);
            }
        } catch { /* ignore invalid origin */ }
    }

    return {
        rpID: url.hostname,
        origin: origins.length === 1 ? origins[0] : origins,
    };
}

export default async function router(schema: Schema, config: ConfigStateless) {
    const profileControl = new ProfileControl(config);
    const passkeyControl = new ProfilePasskeyControl(config);

    const rpName = 'CloudTAK';

    const RegistrationResponseJSON = Type.Object({
        id: Type.String(),
        rawId: Type.String(),
        response: Type.Object({
            clientDataJSON: Type.String(),
            attestationObject: Type.String(),
            authenticatorData: Type.Optional(Type.String()),
            transports: Type.Optional(Type.Array(Type.String())),
            publicKeyAlgorithm: Type.Optional(Type.Number()),
            publicKey: Type.Optional(Type.String()),
        }),
        authenticatorAttachment: Type.Optional(Type.String()),
        clientExtensionResults: Type.Record(Type.String(), Type.Unknown()),
        type: Type.String(),
    });

    const AuthenticationResponseJSON = Type.Object({
        id: Type.String(),
        rawId: Type.String(),
        response: Type.Object({
            clientDataJSON: Type.String(),
            authenticatorData: Type.String(),
            signature: Type.String(),
            userHandle: Type.Optional(Type.String()),
        }),
        authenticatorAttachment: Type.Optional(Type.String()),
        clientExtensionResults: Type.Record(Type.String(), Type.Unknown()),
        type: Type.String(),
    });

    async function assertPasskeysEnabled(): Promise<void> {
        const settings = await config.models.Setting.typedMany({
            'passkey::enabled': true,
        });
        if (!settings['passkey::enabled']) {
            throw new Err(403, null, 'Passkey authentication is disabled');
        }
    }

    await schema.get('/login/passkey', {
        name: 'List Passkeys',
        group: 'Login',
        description: 'List passkeys for the authenticated user',
        res: Type.Object({
            total: Type.Integer(),
            items: Type.Array(Type.Object({
                id: Type.Integer(),
                name: Type.String(),
                credential_id: Type.String(),
                created: Type.String(),
                last_used: Type.Union([Type.String(), Type.Null()]),
            })),
        }),
        security: Auth.security(),
    }, async (req, res) => {
        try {
            await assertPasskeysEnabled();
            const user = await Auth.as_user(config, req);
            const passkeys = await config.models.ProfilePasskey.forUser(user.email);

            res.json({
                total: passkeys.length,
                items: passkeys.map(p => ({
                    id: p.id,
                    name: p.name,
                    credential_id: p.credential_id,
                    created: p.created,
                    last_used: p.last_used,
                })),
            });
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.post('/login/passkey/register/options', {
        name: 'Passkey Registration Options',
        group: 'Login',
        description: 'Generate WebAuthn registration options for the authenticated user',
        res: Type.Object({
            rp: Type.Object({
                name: Type.String(),
                id: Type.Optional(Type.String()),
            }),
            user: Type.Object({
                id: Type.String(),
                name: Type.String(),
                displayName: Type.String(),
            }),
            challenge: Type.String(),
            pubKeyCredParams: Type.Array(Type.Object({
                alg: Type.Number(),
                type: Type.String(),
            })),
            timeout: Type.Optional(Type.Number()),
            excludeCredentials: Type.Optional(Type.Array(Type.Object({
                id: Type.String(),
                type: Type.String(),
                transports: Type.Optional(Type.Array(Type.String())),
            }))),
            authenticatorSelection: Type.Optional(Type.Object({
                authenticatorAttachment: Type.Optional(Type.String()),
                requireResidentKey: Type.Optional(Type.Boolean()),
                residentKey: Type.Optional(Type.String()),
                userVerification: Type.Optional(Type.String()),
            })),
            attestation: Type.Optional(Type.String()),
            extensions: Type.Optional(Type.Unknown()),
        }),
        security: Auth.security(),
    }, async (req, res) => {
        try {
            await assertPasskeysEnabled();
            const user = await Auth.as_user(config, req);
            if (user.is_api_token()) throw new Err(403, null, 'An API Token cannot register a Passkey');
            const { rpID } = rpFromConfig(config);

            const existingPasskeys = await config.models.ProfilePasskey.forUser(user.email);

            const options = await generateRegistrationOptions({
                rpName,
                rpID,
                userName: user.email,
                attestationType: 'none',
                excludeCredentials: existingPasskeys.map(p => ({
                    id: p.credential_id,
                    transports: (p.transports || []) as AuthenticatorTransport[],
                })),
                authenticatorSelection: {
                    residentKey: 'preferred',
                    userVerification: 'preferred',
                },
            });

            await config.models.ProfilePasskey.setChallenge(`reg:${user.email}`, options.challenge);

            res.json({ ...options });
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.post('/login/passkey/register', {
        name: 'Passkey Registration Verify',
        group: 'Login',
        description: 'Verify WebAuthn registration and store credential',
        body: Type.Object({
            name: Type.String({ default: '' }),
            credential: RegistrationResponseJSON,
        }),
        res: Type.Object({
            id: Type.Integer(),
            name: Type.String(),
            credential_id: Type.String(),
            created: Type.String(),
        }),
        security: Auth.security(),
    }, async (req, res) => {
        try {
            await assertPasskeysEnabled();
            const user = await Auth.as_user(config, req);
            if (user.is_api_token()) throw new Err(403, null, 'An API Token cannot register a Passkey');
            const { rpID, origin } = rpFromConfig(config, req);

            const expectedChallenge = await config.models.ProfilePasskey.consumeChallenge(`reg:${user.email}`);

            let verification;
            try {
                verification = await verifyRegistrationResponse({
                    response: req.body.credential as WebAuthnRegistrationResponseJSON,
                    expectedChallenge,
                    expectedOrigin: origin,
                    expectedRPID: rpID,
                    requireUserVerification: false,
                });
            } catch (e) {
                throw new Err(400, e instanceof Error ? e : null, 'Invalid registration credential');
            }

            if (!verification.verified || !verification.registrationInfo) {
                throw new Err(400, null, 'Registration verification failed');
            }

            const { credential } = verification.registrationInfo;

            const passkey = await config.models.ProfilePasskey.generate({
                username: user.email,
                credential_id: credential.id,
                public_key: Buffer.from(credential.publicKey).toString('base64url'),
                counter: credential.counter,
                transports: req.body.credential.response?.transports || [],
                name: req.body.name || '',
                created: new Date().toISOString(),
            });

            res.json({
                id: passkey.id,
                name: passkey.name,
                credential_id: passkey.credential_id,
                created: passkey.created,
            });
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.post('/login/passkey/authenticate/options', {
        security: [],
        name: 'Passkey Authentication Options',
        group: 'Login',
        description: 'Generate WebAuthn authentication options',
        body: Type.Object({}),
        res: Type.Object({
            challenge: Type.String(),
            timeout: Type.Optional(Type.Number()),
            rpId: Type.Optional(Type.String()),
            allowCredentials: Type.Optional(Type.Array(Type.Object({
                id: Type.String(),
                type: Type.String(),
                transports: Type.Optional(Type.Array(Type.String())),
            }))),
            userVerification: Type.Optional(Type.String()),
            extensions: Type.Optional(Type.Unknown()),
        }),
    }, async (req, res) => {
        try {
            await assertPasskeysEnabled();
            const { rpID } = rpFromConfig(config);

            const options = await generateAuthenticationOptions({
                rpID,
                userVerification: 'preferred',
            });

            await config.models.ProfilePasskey.setChallenge(`auth:${options.challenge}`, options.challenge);

            res.json({ ...options });
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.post('/login/passkey/authenticate', {
        security: [],
        name: 'Passkey Authentication Verify',
        group: 'Login',
        description: 'Verify WebAuthn authentication and return JWT',
        body: Type.Object({
            credential: AuthenticationResponseJSON,
        }),
        res: LoginResponse,
    }, async (req, res) => {
        try {
            await assertPasskeysEnabled();
            const { rpID, origin } = rpFromConfig(config, req);

            const credentialId = req.body.credential.id;
            if (!credentialId || typeof credentialId !== 'string') {
                throw new Err(400, null, 'Missing credential id');
            }

            let passkey;
            try {
                passkey = await config.models.ProfilePasskey.byCredentialId(credentialId);
            } catch {
                throw new Err(401, null, 'Unknown credential');
            }

            const challengeKey = `auth:${req.body.credential.response?.clientDataJSON
                ? (() => {
                        try {
                            const clientData = JSON.parse(
                                Buffer.from(req.body.credential.response.clientDataJSON, 'base64url').toString(),
                            );
                            return clientData.challenge || '';
                        } catch {
                            return '';
                        }
                    })()
                : ''}`;

            const expectedChallenge = await config.models.ProfilePasskey.consumeChallenge(challengeKey);

            let verification;
            try {
                verification = await verifyAuthenticationResponse({
                    response: req.body.credential as WebAuthnAuthenticationResponseJSON,
                    expectedChallenge,
                    expectedOrigin: origin,
                    expectedRPID: rpID,
                    requireUserVerification: false,
                    credential: {
                        id: passkey.credential_id,
                        publicKey: Buffer.from(passkey.public_key, 'base64url'),
                        counter: passkey.counter,
                        transports: (passkey.transports || []) as AuthenticatorTransport[],
                    },
                });
            } catch (e) {
                throw new Err(401, e instanceof Error ? e : null, 'Authentication verification failed');
            }

            if (!verification.verified) {
                throw new Err(401, null, 'Authentication verification failed');
            }

            await config.models.ProfilePasskey.updateCounter(
                passkey.id,
                verification.authenticationInfo.newCounter,
            );

            const profile = await profileControl.fromUnchecked(passkey.username);

            if (profile.disabled) throw new Err(403, null, 'User is disabled - Contact your administrator');

            await config.models.Profile.commit(profile.username, {
                last_login: new Date().toISOString(),
            });

            // A passkey login has no password so the certificate cannot be regenerated here,
            // instead the client is told to collect a password and call POST /login
            res.json({
                ...await issueSession(config, req, profile),
                ...await certificateStatus(config, profile),
            });
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.delete('/login/passkey/:id', {
        name: 'Delete Passkey',
        group: 'Login',
        description: 'Delete a passkey belonging to the authenticated user',
        params: Type.Object({
            id: Type.Integer(),
        }),
        res: Type.Object({
            status: Type.Integer(),
            message: Type.String(),
        }),
        security: Auth.security(),
    }, async (req, res) => {
        try {
            await assertPasskeysEnabled();
            const user = await Auth.as_user(config, req);

            await passkeyControl.from(user, req.params.id);

            await config.models.ProfilePasskey.delete(req.params.id);

            res.json({ status: 200, message: 'Passkey deleted' });
        } catch (err) {
            Err.respond(err, res);
        }
    });
}

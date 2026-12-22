import jwt from 'jsonwebtoken';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import Err from '@openaddresses/batch-error';
import { TAKAPI, APIAuthToken } from '@tak-ps/node-tak';
import type { InferSelectModel } from 'drizzle-orm';
import type { Profile } from '../../../common/schema.js';
import type ConfigStateless from '../../config.js';
import type { OIDCConfig, OIDCIdentity } from '../oidc.js';

export const OIDC_COOKIE = 'cloudtak-oidc';
export const OIDC_COOKIE_PATH = '/api/login/oidc';
export const OIDC_STATE_MS = 10 * 60 * 1000;
const OIDC_CODE_MS = 2 * 60 * 1000;

export type OIDCState = {
    nonce: string;
    // base64url SHA-256 of the verifier held by the client that began the login
    challenge: string;
    // The login began in the mobile app and returns to it by URL scheme
    app: boolean;
    expires: number;
};

const INVALID_STATE = 'Invalid OIDC State - Please try logging in again';
const INVALID_CODE = 'Invalid or expired login code - Please try logging in again';

function sameBytes(a: Buffer, b: Buffer): boolean {
    return a.length === b.length && timingSafeEqual(a, b);
}

export default class OIDCControl {
    config: ConfigStateless;

    constructor(config: ConfigStateless) {
        this.config = config;
    }

    async settings(): Promise<OIDCConfig> {
        const settings = await this.config.models.Setting.typedMany({
            'oidc::enabled': false,
            'oidc::discovery': '',
            'oidc::client': '',
            'oidc::secret': '',
            'oidc::redirect': '',
            'oidc::scopes': '',
        });

        if (!settings['oidc::enabled']) {
            throw new Err(403, null, 'OIDC authentication is not enabled');
        } else if (!settings['oidc::discovery'] || !settings['oidc::client'] || !settings['oidc::secret']) {
            throw new Err(400, null, 'OIDC authentication is not fully configured');
        }

        return {
            discovery: settings['oidc::discovery'],
            client: settings['oidc::client'],
            secret: settings['oidc::secret'],
            redirect: settings['oidc::redirect'] || `${this.config.API_URL}/api/login/oidc/callback`,
            scopes: settings['oidc::scopes'] || 'openid profile email',
        };
    }

    async enforced(): Promise<boolean> {
        const settings = await this.config.models.Setting.typedMany({
            'oidc::enabled': false,
            'oidc::enforced': false,
        });

        return settings['oidc::enabled'] && settings['oidc::enforced'];
    }

    /**
     * Sign a state carrying a nonce the caller must also set as the OIDC_COOKIE,
     * binding the login to the browser that started it
     */
    state(challenge: string, app = false): { state: string; nonce: string } {
        const nonce = randomBytes(32).toString('base64url');

        const state = jwt.sign({
            t: 'oidc',
            n: nonce,
            c: challenge,
            ...(app ? { a: true } : {}),
        }, this.config.SigningSecret, { expiresIn: OIDC_STATE_MS / 1000 });

        return { state, nonce };
    }

    /**
     * Read a state this server signed. Expiry is left to verify() so that a
     * login that took too long can still be returned to the client that began it
     */
    parse(state: string): OIDCState {
        let claims: { t?: string; n?: string; c?: string; a?: boolean; exp?: number };
        try {
            claims = jwt.verify(state, this.config.SigningSecret, { ignoreExpiration: true }) as typeof claims;
        } catch (err) {
            throw new Err(401, err instanceof Error ? err : null, INVALID_STATE);
        }

        if (claims.t !== 'oidc' || !claims.n || !claims.c || !claims.exp) {
            throw new Err(401, null, INVALID_STATE);
        }

        return {
            nonce: claims.n,
            challenge: claims.c,
            app: claims.a === true,
            expires: claims.exp * 1000,
        };
    }

    verify(state: OIDCState, nonce?: string): void {
        if (state.expires < Date.now()) {
            throw new Err(401, null, 'The login took too long - Please try logging in again');
        } else if (!sameBytes(Buffer.from(state.nonce), Buffer.from(nonce || ''))) {
            throw new Err(401, null, INVALID_STATE);
        }
    }

    /**
     * Sign a short lived code that stands in for the session in the URL the
     * client is returned to. It is redeemable only with the verifier behind
     * the challenge that began the login
     */
    code(username: string, challenge: string): string {
        return jwt.sign({
            t: 'oidc-code',
            u: username,
            c: challenge,
        }, this.config.SigningSecret, { expiresIn: OIDC_CODE_MS / 1000 });
    }

    /**
     * @returns The username the code was issued to
     */
    redeem(code: string, verifier: string): string {
        let claims: { t?: string; u?: string; c?: string };
        try {
            claims = jwt.verify(code, this.config.SigningSecret) as typeof claims;
        } catch (err) {
            throw new Err(401, err instanceof Error ? err : null, INVALID_CODE);
        }

        if (claims.t !== 'oidc-code' || !claims.u || !claims.c) {
            throw new Err(401, null, INVALID_CODE);
        }

        const challenge = createHash('sha256').update(verifier).digest();

        if (!sameBytes(Buffer.from(claims.c, 'base64url'), challenge)) {
            throw new Err(401, null, 'Login verification failed - Please try logging in again');
        }

        return claims.u;
    }

    /**
     * The Profile an SSO login belongs to: the one linked to the subject,
     * otherwise the one named by the email if no other subject is linked to it
     */
    async profile(identity: OIDCIdentity): Promise<InferSelectModel<typeof Profile> | undefined> {
        const linked = await this.config.models.Profile.fromSubject(identity.subject);
        if (linked) return linked;

        const profile = await this.config.models.Profile.optional(identity.email);

        if (profile?.oidc_sub) {
            throw new Err(403, null, 'This email address is linked to a different Identity Provider account - Contact your administrator');
        }

        return profile;
    }

    /**
     * Request a TAK client certificate with the IdP access token,
     * which the TAK Server must be configured to trust
     */
    async enroll(username: string, accessToken: string): Promise<{ ca: string[]; cert: string; key: string }> {
        const api = await TAKAPI.init(new URL(this.config.server.webtak), new APIAuthToken(accessToken));
        return await api.Credentials.generate({ username });
    }
}

import jwt from 'jsonwebtoken';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import Err from '@openaddresses/batch-error';
import { TAKAPI, APIAuthToken } from '@tak-ps/node-tak';
import type ConfigStateless from '../../config.js';
import type { OIDCConfig } from '../oidc.js';

export const OIDC_COOKIE = 'cloudtak-oidc';
export const OIDC_COOKIE_PATH = '/api/login/oidc';
export const OIDC_STATE_MS = 10 * 60 * 1000;
export const OIDC_APP_CODE_MS = 2 * 60 * 1000;

export type OIDCState = {
    nonce: string;
    redirect?: string;
    challenge?: string;
};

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

    /**
     * Sign a state carrying a nonce the caller must also set as the OIDC_COOKIE,
     * binding the login to the browser that started it
     */
    state(redirect?: string, challenge?: string): { state: string; nonce: string } {
        const nonce = randomBytes(32).toString('base64url');

        const state = jwt.sign({
            t: 'oidc',
            n: nonce,
            ...(redirect ? { r: redirect } : {}),
            ...(challenge ? { c: challenge } : {}),
        }, this.config.SigningSecret, { expiresIn: OIDC_STATE_MS / 1000 });

        return { state, nonce };
    }

    parse(state: string): OIDCState {
        let claims: { t?: string; n?: string; r?: string; c?: string };
        try {
            claims = jwt.verify(state, this.config.SigningSecret) as typeof claims;
        } catch (err) {
            throw new Err(401, err instanceof Error ? err : null, 'Invalid OIDC State - Please try logging in again');
        }

        if (claims.t !== 'oidc' || !claims.n) {
            throw new Err(401, null, 'Invalid OIDC State - Please try logging in again');
        }

        return { nonce: claims.n, redirect: claims.r, challenge: claims.c };
    }

    verify(state: OIDCState, nonce?: string): void {
        const expected = Buffer.from(state.nonce);
        const actual = Buffer.from(nonce || '');

        if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
            throw new Err(401, null, 'Invalid OIDC State - Please try logging in again');
        }
    }

    /**
     * Sign a short lived code for the mobile app, redeemable only
     * with the verifier behind the challenge that began the login
     */
    appCode(username: string, challenge: string): string {
        return jwt.sign({
            t: 'oidc-app',
            u: username,
            c: challenge,
        }, this.config.SigningSecret, { expiresIn: OIDC_APP_CODE_MS / 1000 });
    }

    redeem(code: string, verifier: string): string {
        let claims: { t?: string; u?: string; c?: string };
        try {
            claims = jwt.verify(code, this.config.SigningSecret) as typeof claims;
        } catch (err) {
            throw new Err(401, err instanceof Error ? err : null, 'Invalid or expired login code - Please try logging in again');
        }

        if (claims.t !== 'oidc-app' || !claims.u || !claims.c) {
            throw new Err(401, null, 'Invalid or expired login code - Please try logging in again');
        }

        const expected = Buffer.from(claims.c, 'base64url');
        const actual = createHash('sha256').update(verifier).digest();

        if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
            throw new Err(401, null, 'Login verification failed - Please try logging in again');
        }

        return claims.u;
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

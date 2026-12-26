import type ConfigStateless from '../config.js';
import { InferSelectModel } from 'drizzle-orm';
import Err from '@openaddresses/batch-error';
import type { Profile } from '../../common/schema.js';
import { certificateMetadata } from './certificate.js';
import type { Static } from '@sinclair/typebox';
import type { CertificateResponse } from '../../common/types.js';
import { TAKAPI, APIAuthPassword } from '@tak-ps/node-tak';
import type { CertificateValidation, CertificateProbe } from '@tak-ps/node-tak/lib/api/certificate';
import UserControl from './control/user.js';
import { canonicalUsername } from '../../common/models/Profile.js';
import TAKServerControl from '../../common/control/takserver.js';
import ProfileControl from '../../common/control/profile.js';

/**
 * Certificates expiring within this window are treated as requiring renewal
 */
export const CERT_RENEWAL_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

export enum AuthProviderAccess {
    ADMIN = 'admin',
    AGENCY = 'agency',
    USER = 'user',
}

export default class AuthProvider {
    config: ConfigStateless;
    userControl: UserControl;

    constructor(config: ConfigStateless) {
        this.config = config;
        this.userControl = new UserControl(config);
    }

    /**
     * Public metadata for a PEM certificate or undefined if the certificate cannot be parsed
     */
    static certificate(cert: unknown): Static<typeof CertificateResponse> | undefined {
        if (typeof cert !== 'string' || !cert.length) return undefined;

        try {
            return certificateMetadata(cert);
        } catch {
            return undefined;
        }
    }

    /**
     * True if the certificate cannot be parsed or has already expired
     */
    static certificateExpired(cert: unknown, now = Date.now()): boolean {
        const info = AuthProvider.certificate(cert);
        if (!info) return true;

        const expiry = Date.parse(info.validTo);
        return Number.isNaN(expiry) || expiry < now;
    }

    /**
     * True if the certificate cannot be parsed, has expired, or expires within CERT_RENEWAL_WINDOW_MS
     */
    static certificateRenewalRequired(cert: unknown, now = Date.now()): boolean {
        return AuthProvider.certificateExpired(cert, now + CERT_RENEWAL_WINDOW_MS);
    }

    /**
     * The hub's pooled connection reconnects with the certificate it was built with -
     * drop it so the next WebSocket rebuilds from the regenerated credentials.
     * Best effort: an unreachable hub must not fail the login
     */
    async profileSync(username: string): Promise<void> {
        try {
            await this.config.hub.profileSync(username);
        } catch (err) {
            console.error(`Error: ProfileSync: ${username}: ${err instanceof Error ? err.message : String(err)}`);
        }
    }

    /**
     * Check a password with the TAK Server - nothing is created or changed
     */
    async authenticate(username: string, password: string): Promise<{ api: TAKAPI; username: string }> {
        const auth = new APIAuthPassword(username, password);
        const api = await TAKAPI.init(new URL(this.config.server.webtak), auth);

        return {
            api,
            username: canonicalUsername(api.OAuth.parse(auth.jwt).sub),
        };
    }

    async login(username: string, password: string): Promise<string> {
        const { api, username: canonical } = await this.authenticate(username, password);

        let profile;
        try {
            profile = await new ProfileControl(this.config).fromUnchecked(canonical);
        } catch (err) {
            if (err instanceof Error && err.message.includes('Item Not Found')) {
                profile = await this.userControl.generate({
                    username: canonical,
                    auth: await api.Credentials.generate(),
                });
            } else {
                throw new Err(400, err instanceof Error ? err : new Error(String(err)), err instanceof Error ? err.message : String(err));
            }
        }

        if (profile.disabled) throw new Err(403, null, 'User is disabled - Contact your administrator');

        await this.valid(profile, password, username);

        return profile.username;
    }

    /**
     * @param login - Username as the user typed it, a TAK Server may authenticate it case sensitively
     */
    async valid(
        profile: InferSelectModel<typeof Profile>,
        password?: string,
        login: string = profile.username,
    ): Promise<InferSelectModel<typeof Profile>> {
        let auth = profile.auth;

        if (!auth || AuthProvider.certificateRenewalRequired(auth.cert)) {
            if (auth) {
                console.error(`Error: CertificateExpiration: ${profile.username}: ${AuthProvider.certificate(auth.cert)?.validTo ?? 'unparseable'}: Certificate has expired or is about to`);
            }

            if (password) {
                const api = await TAKAPI.init(new URL(this.config.server.webtak), new APIAuthPassword(login, password));
                auth = await api.Credentials.generate();
                profile = await this.config.models.Profile.commit(profile.username, { auth });
                await this.profileSync(profile.username);
            } else if (auth) {
                throw new Err(401, null, 'Certificate is expired');
            } else {
                throw new Err(401, null, 'User has been provisioned but has not yet logged in');
            }
        }

        const probe = await this.probe(auth);

        if (!probe.accepted) {
            console.error(`Error: CertificateRejected: ${profile.username}: ${probe.reason}: ${probe.message}`);

            if (password) {
                const api = await TAKAPI.init(new URL(this.config.server.webtak), new APIAuthPassword(login, password));
                profile = await this.config.models.Profile.commit(profile.username, {
                    auth: await api.Credentials.generate(),
                });
                await this.profileSync(profile.username);
            } else {
                let message = 'Certificate was rejected by the TAK Server';

                if (probe.reason === 'revoked') {
                    message = 'Certificate is Revoked';

                    // Best effort - the admin certificate lookup adds the revocation date to the message
                    try {
                        const status = await this.status(auth.cert);
                        if (status?.revocationDate) message = `Certificate was revoked on ${status.revocationDate}`;
                    } catch (err) {
                        console.error(err);
                    }
                } else if (probe.reason === 'tls') {
                    message = 'Certificate is expired or not trusted by the TAK Server';
                }

                throw new Err(401, new Error(probe.message ?? probe.reason), message);
            }
        }

        return profile;
    }

    /**
     * Ask the TAK Server whether it still accepts a certificate (revocation, trust)
     *
     * A TAK Server that omits the exception from its error page answers a rejected certificate
     * with an unclassifiable 5xx - if the Admin certificate is accepted by the same endpoint
     * the server is healthy and the failure belongs to the certificate
     */
    async probe(auth: { cert: string; key: string }): Promise<Static<typeof CertificateProbe>> {
        const control = new TAKServerControl(this.config);

        try {
            return await (await control.withAuth(auth)).Certificate.probe();
        } catch (err) {
            if (!(err instanceof Err) || err.status < 500) throw err;
            if (!this.config.server.auth.cert || !this.config.server.auth.key) throw err;

            let admin: TAKAPI;
            try {
                admin = await control.asServer();
                if (!(await admin.Certificate.probe()).accepted) throw err;
            } catch {
                throw err;
            }

            let revoked = false;
            try {
                revoked = (await admin.Certificate.validate(auth.cert)).revoked;
            } catch (statusErr) {
                console.error(statusErr);
            }

            return { accepted: false, reason: revoked ? 'revoked' : 'rejected', message: err.message };
        }
    }

    /**
     * Look up a certificate's TAK Server record (expiry & revocation) via the Admin certificate
     *
     * Returns undefined if the server has not been configured with an Admin certificate
     */
    async status(cert: string): Promise<Static<typeof CertificateValidation> | undefined> {
        if (!this.config.server.auth.cert || !this.config.server.auth.key) return undefined;

        const api = await new TAKServerControl(this.config).asServer();

        return await api.Certificate.validate(cert);
    }
}

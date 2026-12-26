import jwt from 'jsonwebtoken';
import { createHash, randomBytes } from 'node:crypto';
import Err from '@openaddresses/batch-error';
import { Type } from '@sinclair/typebox';
import type { InferSelectModel } from 'drizzle-orm';
import { UAParser } from 'ua-parser-js';
import { AuthUserAccessType, accessFor, type AuthUserAccess, type AnyRequest } from '../../../common/auth.js';
import type { Profile } from '../../../common/schema.js';
import type ConfigStateless from '../../config.js';
import type Config from '../../../common/config.js';
import { tokenHash, type HubClient, type WebSocketRevoke } from '../../../common/hub/index.js';
import Provider from '../provider.js';
import ProfileControl from '../../../common/control/profile.js';

// Accepting the previous refresh token this soon after a rotation is a lost
// race between two tabs, not a replay - reject it without revoking the session
const ROTATION_GRACE_MS = 60 * 1000;

export const CertificateStatusResponse = Type.Object({
    certRenewalRequired: Type.Optional(Type.Boolean({
        description: 'The stored TAK certificate is missing, revoked, expired or about to expire - the client should collect a password and call POST /login/certificate to regenerate it',
    })),
    certExpired: Type.Optional(Type.Boolean({
        description: 'The stored TAK certificate is unusable (missing, revoked or expired) - renewal cannot be skipped',
    })),
});

export const LoginResponse = Type.Object({
    token: Type.String(),
    refresh: Type.String({ description: 'Opaque token for POST /login/refresh - each use extends the session by the configured refresh lifetime' }),
    access: AuthUserAccessType,
    email: Type.String(),
    session: Type.String(),
    ...CertificateStatusResponse.properties,
});

export type LoginResponseType = {
    token: string;
    refresh: string;
    access: AuthUserAccess;
    email: string;
    session: string;
    certRenewalRequired?: boolean;
    certExpired?: boolean;
};

export function hashRefresh(refresh: string): string {
    return createHash('sha256').update(refresh).digest('hex');
}

/**
 * Delete login sessions and tell any WebSocket clients still using them to log out
 */
export async function revokeSessions(config: Config & { hub?: HubClient }, sessions: string[]): Promise<void> {
    if (!sessions.length) return;

    await config.models.ProfileSession.deleteMany(sessions);

    await revokeWebSockets(config, { sessions });
}

/**
 * Tell any WebSocket clients opened with the given API tokens to log out
 */
export async function revokeTokens(config: Config & { hub?: HubClient }, tokens: string[]): Promise<void> {
    if (!tokens.length) return;

    await revokeWebSockets(config, { tokens: tokens.map(tokenHash) });
}

export async function revokeWebSockets(config: Config & { hub?: HubClient }, revoke: WebSocketRevoke): Promise<void> {
    if (!config.hub) return;

    try {
        await config.hub.wsRevoke(revoke);
    } catch (err) {
        console.error('Error: Failed to close revoked WebSocket clients:', err);
    }
}

async function expiries(config: ConfigStateless): Promise<{ token: number; refresh: number }> {
    const settings = await config.models.Setting.typedMany({
        'login::token::expiry': 192,
        'login::refresh::expiry': 720,
    });

    return {
        token: settings['login::token::expiry'],
        refresh: settings['login::refresh::expiry'],
    };
}

function signToken(config: ConfigStateless, profile: InferSelectModel<typeof Profile>, session: string, hours: number): string {
    return jwt.sign(
        { access: accessFor(profile), email: profile.username, s: session },
        config.SigningSecret,
        { expiresIn: `${hours}h` },
    );
}

/**
 * Create a session for a freshly authenticated profile and mint its token pair
 */
export async function issueSession(
    config: ConfigStateless,
    req: AnyRequest,
    profile: InferSelectModel<typeof Profile>,
): Promise<LoginResponseType> {
    const hours = await expiries(config);
    const refresh = randomBytes(32).toString('base64url');
    const userAgent = req.headers['user-agent'] || '';
    const ua = UAParser(userAgent);

    const session = await config.models.ProfileSession.generate({
        username: profile.username,
        created: new Date().toISOString(),
        ip: String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'Unknown'),
        device_type: ua.device.type || 'Desktop',
        browser: [ua.browser.name, ua.browser.version].filter(Boolean).join(' ') || 'Unknown',
        os: [ua.os.name, ua.os.version].filter(Boolean).join(' ') || 'Unknown',
        user_agent: userAgent,
        refresh_hash: hashRefresh(refresh),
        refresh_expires: new Date(Date.now() + hours.refresh * 3600 * 1000).toISOString(),
    });

    return {
        access: accessFor(profile),
        email: profile.username,
        session: session.id,
        token: signToken(config, profile, session.id, hours.token),
        refresh,
    };
}

/**
 * Exchange a refresh token for a new token pair - the refresh token is rotated
 * and the session's expiry slides forward by the configured refresh lifetime
 */
export async function refreshSession(
    config: ConfigStateless,
    refresh: string,
): Promise<LoginResponseType> {
    const hash = hashRefresh(refresh);

    const session = await config.models.ProfileSession.byRefresh(hash);

    if (!session) {
        const replayed = await config.models.ProfileSession.byPreviousRefresh(hash, ROTATION_GRACE_MS / 1000);

        if (replayed && !replayed.recent) {
            await revokeSessions(config, [replayed.id]);
            throw new Err(401, null, 'Refresh token reuse detected - session revoked');
        }

        throw new Err(401, null, 'Invalid refresh token');
    }

    if (session.expired) {
        await revokeSessions(config, [session.id]);
        throw new Err(401, null, 'Session has expired');
    }

    const provided = await providerProfile(config, session.username);
    if (Object.keys(provided).length) await config.models.Profile.commit(session.username, provided);

    const profile = await new ProfileControl(config).fromUnchecked(session.username);
    if (profile.disabled) throw new Err(401, null, 'User is disabled');

    const hours = await expiries(config);
    const next = randomBytes(32).toString('base64url');

    await config.models.ProfileSession.commit(session.id, {
        refresh_hash: hashRefresh(next),
        refresh_previous_hash: hash,
        refresh_expires: new Date(Date.now() + hours.refresh * 3600 * 1000).toISOString(),
        last_refreshed: new Date().toISOString(),
    });

    return {
        access: accessFor(profile),
        email: profile.username,
        session: session.id,
        token: signToken(config, profile, session.id, hours.token),
        refresh: next,
        ...await certificateStatus(config, profile),
    };
}

/**
 * The Profile fields owned by the external User Provider, empty when none is
 * configured or it cannot be reached
 */
async function providerProfile(
    config: ConfigStateless,
    username: string,
): Promise<Partial<InferSelectModel<typeof Profile>>> {
    const cotak = config.user?.get('cotak');
    if (!cotak || !cotak.configured) return {};

    try {
        // `phone` is stored as a profile setting rather than a Profile column
        const { phone, ...profile } = await cotak.login(username);

        const stored = await config.models.Profile.optional(username);
        if (stored && (
            (stored.system_admin && !profile.system_admin)
            || (stored.agency_admin || []).some((agency) => !profile.agency_admin.includes(agency))
        )) {
            await revokeWebSockets(config, { elevated: [username] });
        }

        if (phone !== undefined) {
            await config.models.ProfileConfig.commit(username, { 'tak::phone': String(phone ?? '') });
        }

        return profile;
    } catch (err) {
        console.error(err);
        return {};
    }
}

/**
 * Stamp a login on the Profile, refreshing it from the external User
 * Provider when one is configured
 */
export async function recordLogin(
    config: ConfigStateless,
    username: string,
): Promise<InferSelectModel<typeof Profile>> {
    return await config.models.Profile.commit(username, {
        ...await providerProfile(config, username),
        last_login: new Date().toISOString(),
    });
}

/**
 * Whether a login without a password (passkey, refresh) must be followed by
 * a password login so the TAK certificate can be regenerated
 */
export async function certificateStatus(
    config: ConfigStateless,
    profile: InferSelectModel<typeof Profile>,
): Promise<{ certRenewalRequired?: true; certExpired?: true }> {
    let certRenewalRequired = Provider.certificateRenewalRequired(profile.auth?.cert);
    let certExpired = Provider.certificateExpired(profile.auth?.cert);

    if (!certRenewalRequired && config.server.auth.key && config.server.auth.cert) {
        try {
            await new Provider(config).valid(profile);
        } catch (err) {
            if (err instanceof Err && err.status === 401) {
                certRenewalRequired = true;
                certExpired = true;
            } else {
                // TAK Server is unreachable - don't block login on a check we can't perform
                console.error(err);
            }
        }
    }

    return {
        ...(certRenewalRequired ? { certRenewalRequired: true } : {}),
        ...(certExpired ? { certExpired: true } : {}),
    };
}

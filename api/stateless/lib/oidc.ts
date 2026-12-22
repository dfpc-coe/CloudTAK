import type { Response } from 'express';
import Err from '@openaddresses/batch-error';
import { canonicalUsername } from '../../common/models/Profile.js';

export type OIDCConfig = {
    discovery: string;
    client: string;
    secret: string;
    redirect: string;
    scopes: string;
};

export type OIDCDiscovery = {
    authorization_endpoint: string;
    token_endpoint: string;
    userinfo_endpoint: string;
    end_session_endpoint?: string;
    token_endpoint_auth_methods_supported?: string[];
};

const DISCOVERY_CACHE_MS = 5 * 60 * 1000;
const discoveryCache = new Map<string, { fetched: number; doc: OIDCDiscovery }>();

export async function discovery(url: string): Promise<OIDCDiscovery> {
    const cached = discoveryCache.get(url);
    if (cached && Date.now() - cached.fetched < DISCOVERY_CACHE_MS) {
        return cached.doc;
    }

    let res;
    try {
        res = await fetch(url, {
            headers: { Accept: 'application/json' },
        });
    } catch (err) {
        throw new Err(400, err instanceof Error ? err : null, 'Failed to fetch OIDC Discovery document');
    }

    if (!res.ok) throw new Err(400, null, `OIDC Discovery request failed: ${res.status}`);

    const doc = await res.json() as Record<string, unknown>;
    for (const key of ['authorization_endpoint', 'token_endpoint', 'userinfo_endpoint']) {
        if (typeof doc[key] !== 'string' || !doc[key]) {
            throw new Err(400, null, `OIDC Discovery document is missing ${key}`);
        }
    }

    const methods = Array.isArray(doc.token_endpoint_auth_methods_supported)
        ? doc.token_endpoint_auth_methods_supported.filter((m): m is string => typeof m === 'string')
        : undefined;

    const parsed: OIDCDiscovery = {
        authorization_endpoint: String(doc.authorization_endpoint),
        token_endpoint: String(doc.token_endpoint),
        userinfo_endpoint: String(doc.userinfo_endpoint),
        ...(typeof doc.end_session_endpoint === 'string' && doc.end_session_endpoint
            ? { end_session_endpoint: doc.end_session_endpoint }
            : {}),
        ...(methods && methods.length ? { token_endpoint_auth_methods_supported: methods } : {}),
    };

    discoveryCache.set(url, { fetched: Date.now(), doc: parsed });

    return parsed;
}

export function clearDiscoveryCache(): void {
    discoveryCache.clear();
}

export function authorizationUrl(disc: OIDCDiscovery, oidc: OIDCConfig, state: string): string {
    const url = new URL(disc.authorization_endpoint);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('client_id', oidc.client);
    url.searchParams.set('redirect_uri', oidc.redirect);
    url.searchParams.set('scope', oidc.scopes || 'openid profile email');
    url.searchParams.set('state', state);
    return String(url);
}

/**
 * RP-Initiated Logout URL, if the provider advertises an end session endpoint
 */
export function endSessionUrl(disc: OIDCDiscovery, oidc: OIDCConfig): string | undefined {
    if (!disc.end_session_endpoint) return undefined;

    const url = new URL(disc.end_session_endpoint);
    url.searchParams.set('client_id', oidc.client);
    return String(url);
}

function pickTokenAuthMethod(disc: OIDCDiscovery): 'client_secret_basic' | 'client_secret_post' {
    const supported = disc.token_endpoint_auth_methods_supported;
    if (!supported || !supported.length) return 'client_secret_basic';
    if (supported.includes('client_secret_basic')) return 'client_secret_basic';
    if (supported.includes('client_secret_post')) return 'client_secret_post';
    return 'client_secret_basic';
}

/**
 * @returns The access token of the user that logged in
 */
export async function exchangeCode(disc: OIDCDiscovery, oidc: OIDCConfig, code: string): Promise<string> {
    const method = pickTokenAuthMethod(disc);
    const body = new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: oidc.redirect,
    });

    const headers: Record<string, string> = {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
    };

    if (method === 'client_secret_basic') {
        headers.Authorization = `Basic ${Buffer.from(`${oidc.client}:${oidc.secret}`).toString('base64')}`;
    } else {
        body.set('client_id', oidc.client);
        body.set('client_secret', oidc.secret);
    }

    let res;
    try {
        res = await fetch(disc.token_endpoint, {
            method: 'POST',
            headers,
            body: String(body),
        });
    } catch (err) {
        throw new Err(400, err instanceof Error ? err : null, 'OIDC Token Exchange failed');
    }

    if (!res.ok) throw new Err(401, null, `OIDC Token Exchange failed: ${res.status}`);

    const tokenBody = await res.json() as Record<string, unknown>;
    if (typeof tokenBody.access_token !== 'string' || !tokenBody.access_token) {
        throw new Err(401, null, 'OIDC Token Exchange did not return an access_token');
    }

    return tokenBody.access_token;
}

export async function userinfo(disc: OIDCDiscovery, accessToken: string): Promise<Record<string, unknown>> {
    let res;
    try {
        res = await fetch(disc.userinfo_endpoint, {
            headers: {
                Accept: 'application/json',
                Authorization: `Bearer ${accessToken}`,
            },
        });
    } catch (err) {
        throw new Err(401, err instanceof Error ? err : null, 'OIDC UserInfo request failed');
    }

    if (!res.ok) throw new Err(401, null, `OIDC UserInfo request failed: ${res.status}`);

    return await res.json() as Record<string, unknown>;
}

export type OIDCIdentity = {
    username: string;
    subject: string;
};

/**
 * The verified email claim is the CloudTAK username. An email address can be
 * reassigned at the Identity Provider, the subject cannot, so the subject is
 * what keeps a Profile bound to the person who first logged in to it
 */
export function identityFromClaims(claims: Record<string, unknown>): OIDCIdentity {
    if (typeof claims.sub !== 'string' || !claims.sub) {
        throw new Err(400, null, 'OIDC UserInfo did not return a sub claim');
    } else if (typeof claims.email !== 'string' || !claims.email) {
        throw new Err(400, null, 'OIDC UserInfo did not return an email claim');
    } else if (claims.email_verified !== true && claims.email_verified !== 'true') {
        throw new Err(403, null, 'The Identity Provider has not verified this email address');
    }

    return {
        username: canonicalUsername(claims.email),
        subject: claims.sub,
    };
}

export function cookieValue(header: string | undefined, name: string): string | undefined {
    for (const part of (header || '').split(';')) {
        const idx = part.indexOf('=');
        if (idx !== -1 && part.slice(0, idx).trim() === name) return part.slice(idx + 1).trim();
    }

    return undefined;
}

/**
 * Only messages written for the user are shown on the login page
 */
export function errorMessage(err: unknown): string {
    return err instanceof Err ? err.message : 'SSO Login Failed';
}

export const APP_SCHEME = 'io.cloudtak.app';

function escapeHtml(value: string): string {
    return value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

/**
 * Browsers differ on following a redirect to a custom scheme, so the mobile
 * app is returned to by a page that also carries a link
 */
function appRedirectPage(url: string): string {
    const href = escapeHtml(url);

    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="refresh" content="0;url=${href}">
<title>Return to CloudTAK</title>
</head>
<body style="font-family: system-ui, sans-serif; text-align: center; padding: 48px 16px;">
<p>Returning to CloudTAK&hellip;</p>
<p><a href="${href}">Open CloudTAK</a></p>
</body>
</html>`;
}

/**
 * Hand the outcome of a login back to the client that began it: the mobile
 * app by its URL scheme, or the web login page
 */
export function returnToClient(res: Response, app: boolean, outcome: { code: string } | { sso_error: string }): void {
    const query = new URLSearchParams(outcome);

    if (app) {
        res.type('html').send(appRedirectPage(`${APP_SCHEME}://login?${query}`));
    } else {
        res.redirect(`/login?${query}`);
    }
}

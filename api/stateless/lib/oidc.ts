import Err from '@openaddresses/batch-error';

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
    token_endpoint_auth_methods_supported?: string[];
};

const DISCOVERY_CACHE_MS = 5 * 60 * 1000;
const discoveryCache = new Map<string, { fetched: number; doc: OIDCDiscovery }>();

/**
 * Fetch and cache the OpenID Connect Discovery document for the configured provider
 */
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
        ...(methods && methods.length ? { token_endpoint_auth_methods_supported: methods } : {}),
    };

    discoveryCache.set(url, { fetched: Date.now(), doc: parsed });

    return parsed;
}

/** Clear the discovery cache - tests only */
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

function pickTokenAuthMethod(disc: OIDCDiscovery): 'client_secret_basic' | 'client_secret_post' {
    const supported = disc.token_endpoint_auth_methods_supported;
    if (!supported || !supported.length) return 'client_secret_basic';
    if (supported.includes('client_secret_basic')) return 'client_secret_basic';
    if (supported.includes('client_secret_post')) return 'client_secret_post';
    return 'client_secret_basic';
}

/**
 * Exchange an Authorization Code for tokens - performed server side over TLS
 * directly with the IdP so the returned tokens are implicitly trusted.
 *
 * Supports `client_secret_basic` (preferred; Authelia default) and
 * `client_secret_post` when advertised by discovery.
 */
export async function exchangeCode(disc: OIDCDiscovery, oidc: OIDCConfig, code: string): Promise<{
    access_token: string;
    id_token?: string;
}> {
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

    return {
        access_token: tokenBody.access_token,
        id_token: typeof tokenBody.id_token === 'string' ? tokenBody.id_token : undefined,
    };
}

/**
 * Validate the Access Token against the IdP's UserInfo endpoint and return the claims.
 */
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

/**
 * CloudTAK username from IdP claims. Docs require an `email` claim; that becomes
 * Profile.username (lowercased). preferred_username is intentionally not used yet
 * so Authelia/LDAP email identities stay aligned with TAK Server groups.
 */
export function usernameFromClaims(claims: Record<string, unknown>): string {
    if (typeof claims.email === 'string' && claims.email) {
        return claims.email.toLowerCase();
    }
    throw new Err(400, null, 'OIDC UserInfo did not return an email claim');
}

/** In-app post-login path only (no open redirects) */
export function safeInAppRedirect(redirect: unknown): string | undefined {
    if (typeof redirect !== 'string' || !redirect.startsWith('/') || redirect.startsWith('//')) {
        return undefined;
    }
    return redirect;
}

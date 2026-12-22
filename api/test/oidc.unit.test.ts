import test from 'node:test';
import assert from 'node:assert';
import Err from '@openaddresses/batch-error';
import {
    authorizationUrl,
    clearDiscoveryCache,
    discovery,
    endSessionUrl,
    identityFromClaims,
    cookieValue,
    errorMessage,
    type OIDCConfig,
    type OIDCDiscovery,
} from '../stateless/lib/oidc.js';

test('authorizationUrl sets OIDC authorize params', () => {
    const disc: OIDCDiscovery = {
        authorization_endpoint: 'https://idp.example/authorize',
        token_endpoint: 'https://idp.example/token',
        userinfo_endpoint: 'https://idp.example/userinfo',
    };
    const oidc: OIDCConfig = {
        discovery: 'https://idp.example/.well-known/openid-configuration',
        client: 'cloudtak',
        secret: 'secret',
        redirect: 'https://map.example/api/login/oidc/callback',
        scopes: 'openid profile email',
    };

    const url = new URL(authorizationUrl(disc, oidc, 'state-token'));
    assert.equal(url.origin + url.pathname, 'https://idp.example/authorize');
    assert.equal(url.searchParams.get('response_type'), 'code');
    assert.equal(url.searchParams.get('client_id'), 'cloudtak');
    assert.equal(url.searchParams.get('redirect_uri'), oidc.redirect);
    assert.equal(url.searchParams.get('scope'), 'openid profile email');
    assert.equal(url.searchParams.get('state'), 'state-token');
});

test('endSessionUrl uses the advertised end session endpoint', () => {
    const disc: OIDCDiscovery = {
        authorization_endpoint: 'https://idp.example/authorize',
        token_endpoint: 'https://idp.example/token',
        userinfo_endpoint: 'https://idp.example/userinfo',
    };
    const oidc: OIDCConfig = {
        discovery: 'https://idp.example/.well-known/openid-configuration',
        client: 'cloudtak',
        secret: 'secret',
        redirect: 'https://map.example/api/login/oidc/callback',
        scopes: 'openid profile email',
    };

    assert.equal(endSessionUrl(disc, oidc), undefined);
    assert.equal(
        endSessionUrl({ ...disc, end_session_endpoint: 'https://idp.example/end-session/' }, oidc),
        'https://idp.example/end-session/?client_id=cloudtak',
    );
});

test('identityFromClaims requires a subject and a verified email', () => {
    assert.deepEqual(
        identityFromClaims({ sub: 'abc', email: ' User@Example.COM ', email_verified: true }),
        { username: 'user@example.com', subject: 'abc' },
    );
    assert.deepEqual(
        identityFromClaims({ sub: 'abc', email: 'user@example.com', email_verified: 'true' }),
        { username: 'user@example.com', subject: 'abc' },
    );
    assert.throws(() => identityFromClaims({ email: 'user@example.com', email_verified: true }), /sub claim/);
    assert.throws(() => identityFromClaims({ sub: 'abc', preferred_username: 'only-pref' }), /email claim/);
    assert.throws(() => identityFromClaims({ sub: 'abc', email: 'user@example.com' }), /not verified/);
    assert.throws(() => identityFromClaims({ sub: 'abc', email: 'user@example.com', email_verified: false }), /not verified/);
});

test('cookieValue reads a single cookie', () => {
    assert.equal(cookieValue('a=1; cloudtak-oidc=abc; b=2', 'cloudtak-oidc'), 'abc');
    assert.equal(cookieValue('a=1', 'cloudtak-oidc'), undefined);
    assert.equal(cookieValue(undefined, 'cloudtak-oidc'), undefined);
});

test('errorMessage only exposes public errors', () => {
    assert.equal(errorMessage(new Err(400, null, 'Shown')), 'Shown');
    assert.equal(errorMessage(new Error('connect ECONNREFUSED 10.0.0.1')), 'SSO Login Failed');
    assert.equal(errorMessage('nope'), 'SSO Login Failed');
});

test('discovery caches and validates document', async () => {
    clearDiscoveryCache();

    const original = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = (async () => {
        calls++;
        return new Response(JSON.stringify({
            authorization_endpoint: 'https://idp.example/authorize',
            token_endpoint: 'https://idp.example/token',
            userinfo_endpoint: 'https://idp.example/userinfo',
            token_endpoint_auth_methods_supported: ['client_secret_basic'],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }) as typeof fetch;

    try {
        const a = await discovery('https://idp.example/.well-known/openid-configuration');
        const b = await discovery('https://idp.example/.well-known/openid-configuration');
        assert.equal(calls, 1);
        assert.equal(a.authorization_endpoint, b.authorization_endpoint);
        assert.deepEqual(a.token_endpoint_auth_methods_supported, ['client_secret_basic']);
    } finally {
        globalThis.fetch = original;
        clearDiscoveryCache();
    }
});

test('exchangeCode uses client_secret_basic when advertised', async () => {
    const { exchangeCode } = await import('../stateless/lib/oidc.js');
    const disc: OIDCDiscovery = {
        authorization_endpoint: 'https://idp.example/authorize',
        token_endpoint: 'https://idp.example/token',
        userinfo_endpoint: 'https://idp.example/userinfo',
        token_endpoint_auth_methods_supported: ['client_secret_basic'],
    };
    const oidc: OIDCConfig = {
        discovery: 'https://idp.example/.well-known/openid-configuration',
        client: 'cloudtak',
        secret: 's3cret',
        redirect: 'https://map.example/api/login/oidc/callback',
        scopes: 'openid profile email',
    };

    const original = globalThis.fetch;
    let seenAuth = '';
    let seenBody = '';
    globalThis.fetch = (async (_url: RequestInfo | URL, init?: RequestInit) => {
        seenAuth = String((init?.headers as Record<string, string>)?.Authorization || '');
        const body = init?.body;
        seenBody = typeof body === 'string' ? body : body instanceof URLSearchParams ? body.toString() : '';
        return new Response(JSON.stringify({ access_token: 'atok', id_token: 'idtok' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
        });
    }) as typeof fetch;

    try {
        assert.equal(await exchangeCode(disc, oidc, 'auth-code'), 'atok');
        assert.match(seenAuth, /^Basic /);
        assert.equal(
            Buffer.from(seenAuth.slice(6), 'base64').toString(),
            'cloudtak:s3cret',
        );
        assert.doesNotMatch(seenBody, /client_secret=/);
        assert.match(seenBody, /grant_type=authorization_code/);
        assert.match(seenBody, /code=auth-code/);
    } finally {
        globalThis.fetch = original;
    }
});

test('exchangeCode uses client_secret_post when only post advertised', async () => {
    const { exchangeCode } = await import('../stateless/lib/oidc.js');
    const disc: OIDCDiscovery = {
        authorization_endpoint: 'https://idp.example/authorize',
        token_endpoint: 'https://idp.example/token',
        userinfo_endpoint: 'https://idp.example/userinfo',
        token_endpoint_auth_methods_supported: ['client_secret_post'],
    };
    const oidc: OIDCConfig = {
        discovery: 'https://idp.example/.well-known/openid-configuration',
        client: 'cloudtak',
        secret: 's3cret',
        redirect: 'https://map.example/api/login/oidc/callback',
        scopes: 'openid profile email',
    };

    const original = globalThis.fetch;
    let seenAuth = '';
    let seenBody = '';
    globalThis.fetch = (async (_url: RequestInfo | URL, init?: RequestInit) => {
        const headers = init?.headers as Record<string, string> | undefined;
        seenAuth = String(headers?.Authorization || '');
        const body = init?.body;
        seenBody = typeof body === 'string' ? body : body instanceof URLSearchParams ? body.toString() : '';
        return new Response(JSON.stringify({ access_token: 'atok' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
        });
    }) as typeof fetch;

    try {
        assert.equal(await exchangeCode(disc, oidc, 'auth-code'), 'atok');
        assert.equal(seenAuth, '');
        assert.match(seenBody, /client_id=cloudtak/);
        assert.match(seenBody, /client_secret=s3cret/);
    } finally {
        globalThis.fetch = original;
    }
});

import test from 'node:test';
import assert from 'node:assert';
import Flight from './flight.js';
import { clearDiscoveryCache } from '../stateless/lib/oidc.js';

const flight = new Flight();

flight.init({ takserver: true });
flight.takeoff();
flight.user();
flight.user({ admin: false });
flight.server('admin@example.com', 'password123');

test('PUT: api/config - enable OIDC enforcement', async () => {
    try {
        const res = await flight.fetch('/api/config', {
            method: 'PUT',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                'oidc::enabled': true,
                'oidc::enforced': true,
            },
        }, false);

        assert.equal(res.status, 200);
    } catch (err) {
        assert.ifError(err);
    }
});

test('POST: api/login - non-admin rejected when OIDC enforced', async () => {
    try {
        const res = await flight.fetch('/api/login', {
            method: 'POST',
            body: {
                username: 'user@example.com',
                password: 'password123',
            },
        }, false);

        assert.equal(res.status, 403);
        assert.deepEqual(res.body, {
            status: 403,
            message: 'Username/Password login is restricted to System Administrators - Please use SSO',
            messages: [],
        });
    } catch (err) {
        assert.ifError(err);
    }
});

test('POST: api/login - System Administrator allowed when OIDC enforced', async () => {
    try {
        const res = await flight.fetch('/api/login', {
            method: 'POST',
            body: {
                username: 'admin@example.com',
                password: 'password123',
            },
        }, false);

        assert.equal(res.status, 200);
        assert.ok(res.body.token);
        assert.equal(res.body.access, 'admin');
        assert.equal(res.body.email, 'admin@example.com');
    } catch (err) {
        assert.ifError(err);
    }
});

test('PUT: api/config - disable OIDC enforcement, keep enabled', async () => {
    try {
        const res = await flight.fetch('/api/config', {
            method: 'PUT',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                'oidc::enabled': true,
                'oidc::enforced': false,
            },
        }, false);

        assert.equal(res.status, 200);
    } catch (err) {
        assert.ifError(err);
    }
});

test('POST: api/login - allowed when OIDC enabled but not enforced', async () => {
    try {
        const res = await flight.fetch('/api/login', {
            method: 'POST',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                username: 'admin@example.com',
                password: 'password123',
            },
        }, false);

        assert.ok(res.body.token);
        delete res.body.token;
        assert.ok(res.body.session);
        delete res.body.session;
        assert.ok(res.body.refresh);
        delete res.body.refresh;

        assert.deepEqual(res.body, {
            access: 'admin',
            email: 'admin@example.com',
        });
    } catch (err) {
        assert.ifError(err);
    }
});

test('GET: api/login/oidc - redirects with error when incomplete config', async () => {
    try {
        // enabled but missing discovery/client/secret → soft-fail redirect to login
        const res = await flight.fetch('/api/login/oidc', {
            method: 'GET',
            redirect: 'manual',
        }, { verify: false, json: false });

        assert.ok(res.status === 302 || res.status === 303);
        const location = res.headers.get('location') || '';
        assert.match(location, /\/login\?sso_error=/);
    } catch (err) {
        assert.ifError(err);
    }
});

test('GET: api/logout - redirects to login without a usable provider', async () => {
    try {
        const res = await flight.fetch('/api/logout', {
            method: 'GET',
            redirect: 'manual',
        }, { verify: false, json: false });

        assert.equal(res.status, 302);
        assert.equal(res.headers.get('location'), '/login');
    } catch (err) {
        assert.ifError(err);
    }
});

const IDP = 'https://idp.example';
const idp: { email: string; verified?: boolean; token: string } = {
    email: 'new@example.com',
    token: JSON.stringify({ access_token: 'idp-access-token' }),
};

const originalFetch = globalThis.fetch;

test('OIDC: mock Identity Provider', async () => {
    clearDiscoveryCache();

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input instanceof Request ? input.url : input);
        if (!url.startsWith(IDP)) return originalFetch(input, init);

        const json = { status: 200, headers: { 'Content-Type': 'application/json' } };

        if (url === `${IDP}/.well-known/openid-configuration`) {
            return new Response(JSON.stringify({
                authorization_endpoint: `${IDP}/authorize`,
                token_endpoint: `${IDP}/token`,
                userinfo_endpoint: `${IDP}/userinfo`,
                end_session_endpoint: `${IDP}/end-session/`,
            }), json);
        } else if (url === `${IDP}/token`) {
            return new Response(idp.token, json);
        } else if (url === `${IDP}/userinfo`) {
            return new Response(JSON.stringify({
                email: idp.email,
                ...(idp.verified === undefined ? {} : { email_verified: idp.verified }),
            }), json);
        }

        return new Response('Not Found', { status: 404 });
    }) as typeof fetch;

    const res = await flight.fetch('/api/config', {
        method: 'PUT',
        auth: {
            bearer: flight.token.admin,
        },
        body: {
            'oidc::enabled': true,
            'oidc::discovery': `${IDP}/.well-known/openid-configuration`,
            'oidc::client': 'cloudtak',
            'oidc::secret': 'secret',
        },
    }, false);

    assert.equal(res.status, 200);
});

async function begin(redirect?: string): Promise<{ state: string; cookie: string }> {
    const res = await flight.fetch(`/api/login/oidc${redirect ? `?redirect=${encodeURIComponent(redirect)}` : ''}`, {
        method: 'GET',
        redirect: 'manual',
    }, { verify: false, json: false });

    assert.equal(res.status, 302);

    const location = new URL(res.headers.get('location') || '');
    assert.equal(location.origin + location.pathname, `${IDP}/authorize`);

    const setCookie = res.headers.getSetCookie()[0] || '';
    assert.match(setCookie, /^cloudtak-oidc=/);
    assert.match(setCookie, /HttpOnly/);

    return {
        state: location.searchParams.get('state') || '',
        cookie: setCookie.split(';')[0],
    };
}

async function callback(state: string, cookie?: string): Promise<string> {
    const res = await flight.fetch(`/api/login/oidc/callback?code=auth-code&state=${encodeURIComponent(state)}`, {
        method: 'GET',
        redirect: 'manual',
        headers: cookie ? { Cookie: cookie } : {},
    }, { verify: false, json: false });

    assert.equal(res.status, 302);

    return res.headers.get('location') || '';
}

function ssoError(location: string): string | null {
    const url = new URL(location, 'http://localhost');
    assert.equal(url.pathname, '/login');
    return url.searchParams.get('sso_error');
}

test('GET: api/login/oidc/callback - rejects a state from another browser', async () => {
    const { state } = await begin();

    assert.equal(ssoError(await callback(state)), 'Invalid OIDC State - Please try logging in again');
    assert.equal(ssoError(await callback(state, 'cloudtak-oidc=forged')), 'Invalid OIDC State - Please try logging in again');
});

test('GET: api/login/oidc/callback - provisions a new user', async () => {
    const { state, cookie } = await begin('/menu/settings');
    const location = await callback(state, cookie);

    assert.match(location, /^\/login#sso=/);
    const payload = JSON.parse(Buffer.from(location.slice('/login#sso='.length), 'base64url').toString());

    assert.equal(payload.email, 'new@example.com');
    assert.equal(payload.access, 'user');
    assert.equal(payload.redirect, '/menu/settings');
    assert.ok(payload.token);
    assert.ok(payload.refresh);
    assert.ok(payload.session);

    const profile = await flight.config!.models.Profile.from('new@example.com');
    assert.match(profile.auth?.cert || '', /BEGIN CERTIFICATE/);
    assert.ok(profile.last_login);
});

test('GET: api/login/oidc/callback - existing user keeps their certificate', async () => {
    idp.email = 'Admin@Example.com';
    idp.verified = true;

    const before = await flight.config!.models.Profile.from('admin@example.com');

    const { state, cookie } = await begin('//evil.example');
    const location = await callback(state, cookie);

    assert.match(location, /^\/login#sso=/);
    const payload = JSON.parse(Buffer.from(location.slice('/login#sso='.length), 'base64url').toString());

    assert.equal(payload.email, 'admin@example.com');
    assert.equal(payload.access, 'admin');
    assert.equal(payload.redirect, undefined);

    const after = await flight.config!.models.Profile.from('admin@example.com');
    assert.equal(after.auth?.cert, before.auth?.cert);
    assert.ok(after.auth?.cert);
});

test('GET: api/login/oidc/callback - rejects an unverified email', async () => {
    idp.email = 'admin@example.com';
    idp.verified = false;

    const { state, cookie } = await begin();

    assert.equal(ssoError(await callback(state, cookie)), 'The Identity Provider has not verified this email address');

    idp.verified = undefined;
});

test('GET: api/login/oidc/callback - rejects a disabled user', async () => {
    idp.email = 'user@example.com';
    await flight.config!.models.Profile.commit('user@example.com', { disabled: true });

    const { state, cookie } = await begin();

    assert.equal(ssoError(await callback(state, cookie)), 'User is disabled - Contact your administrator');

    await flight.config!.models.Profile.commit('user@example.com', { disabled: false });
});

test('GET: api/login/oidc/callback - fails when no certificate can be issued', async () => {
    idp.email = 'nocert@example.com';

    flight.tak.mockWebtak.unshift(async (request, response) => {
        if (request.method === 'POST' && request.url?.startsWith('/Marti/api/tls/signClient/v2')) {
            response.statusCode = 401;
            response.end();
            return true;
        }

        return false;
    });

    try {
        const { state, cookie } = await begin();

        assert.equal(
            ssoError(await callback(state, cookie)),
            'The TAK Server did not issue a certificate for this account - Contact your administrator',
        );

        await assert.rejects(flight.config!.models.Profile.from('nocert@example.com'), /Item Not Found/);
    } finally {
        flight.tak.mockWebtak.shift();
    }
});

test('GET: api/login/oidc/callback - hides internal errors', async () => {
    idp.token = 'not json';

    const { state, cookie } = await begin();

    assert.equal(ssoError(await callback(state, cookie)), 'SSO Login Failed');

    idp.token = JSON.stringify({ access_token: 'idp-access-token' });
});

test('GET: api/logout - redirects to the provider end session endpoint', async () => {
    const res = await flight.fetch('/api/logout', {
        method: 'GET',
        redirect: 'manual',
    }, { verify: false, json: false });

    assert.equal(res.status, 302);
    assert.equal(res.headers.get('location'), `${IDP}/end-session/?client_id=cloudtak`);
});

test('OIDC: restore fetch', () => {
    globalThis.fetch = originalFetch;
    clearDiscoveryCache();
});

test('PUT: api/config - disable OIDC', async () => {
    try {
        const res = await flight.fetch('/api/config', {
            method: 'PUT',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                'oidc::enabled': false,
                'oidc::enforced': false,
            },
        }, false);

        assert.equal(res.status, 200);
    } catch (err) {
        assert.ifError(err);
    }
});

flight.landing();

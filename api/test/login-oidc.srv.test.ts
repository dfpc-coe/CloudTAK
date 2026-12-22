import test from 'node:test';
import assert from 'node:assert';
import { createHash, randomBytes } from 'node:crypto';
import jwt from 'jsonwebtoken';
import Flight from './flight.js';
import { clearDiscoveryCache } from '../stateless/lib/oidc.js';

function client(): { verifier: string; challenge: string } {
    const verifier = randomBytes(32).toString('base64url');

    return {
        verifier,
        challenge: createHash('sha256').update(verifier).digest('base64url'),
    };
}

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

test('POST: api/login - rejected login creates nothing when OIDC enforced', async () => {
    const res = await flight.fetch('/api/login', {
        method: 'POST',
        body: {
            username: 'ghost@example.com',
            password: 'password123',
        },
    }, false);

    assert.equal(res.status, 403);
    assert.equal(await flight.config!.models.Profile.optional('ghost@example.com'), undefined);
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
        const res = await flight.fetch(`/api/login/oidc?challenge=${client().challenge}`, {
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
const idp: { sub: string; email: string; verified?: boolean; token: string } = {
    sub: 'idp-new',
    email: 'new@example.com',
    verified: true,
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
                sub: idp.sub,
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

async function begin(challenge: string, app = false): Promise<{ state: string; cookie: string }> {
    const res = await flight.fetch(`/api/login/oidc?challenge=${challenge}${app ? '&app=true' : ''}`, {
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

/**
 * @returns What the callback handed back to the client: the web login page
 * by redirect, or the mobile app by the link on the page it is shown
 */
async function callback(state: string, cookie?: string, app = false): Promise<URLSearchParams> {
    const res = await flight.fetch(`/api/login/oidc/callback?code=auth-code&state=${encodeURIComponent(state)}`, {
        method: 'GET',
        redirect: 'manual',
        headers: cookie ? { Cookie: cookie } : {},
    }, { verify: false, json: false });

    if (!app) {
        assert.equal(res.status, 302);

        const url = new URL(res.headers.get('location') || '', 'http://localhost');
        assert.equal(url.pathname, '/login');

        return url.searchParams;
    }

    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') || '', /text\/html/);

    const link = String(res.body).match(/<a href="([^"]+)">/);
    assert.ok(link);
    assert.ok(link[1].startsWith('io.cloudtak.app://login?'));

    return new URLSearchParams(link[1].slice('io.cloudtak.app://login?'.length).replace(/&amp;/g, '&'));
}

/**
 * A complete login as the Identity Provider's current user
 */
async function sso(app = false): Promise<{ outcome: URLSearchParams; verifier: string }> {
    const { verifier, challenge } = client();
    const { state, cookie } = await begin(challenge, app);

    return { outcome: await callback(state, cookie, app), verifier };
}

async function ssoError(): Promise<string | null> {
    const { outcome } = await sso();
    assert.equal(outcome.get('code'), null);
    return outcome.get('sso_error');
}

test('GET: api/login/oidc - requires a challenge', async () => {
    for (const query of ['', '?challenge=short']) {
        const res = await flight.fetch(`/api/login/oidc${query}`, {
            method: 'GET',
            redirect: 'manual',
        }, { verify: false, json: false });

        assert.equal(res.status, 400);
    }
});

test('GET: api/login/oidc/callback - rejects a state from another browser', async () => {
    const { state } = await begin(client().challenge);

    assert.equal((await callback(state)).get('sso_error'), 'Invalid OIDC State - Please try logging in again');
    assert.equal((await callback(state, 'cloudtak-oidc=forged')).get('sso_error'), 'Invalid OIDC State - Please try logging in again');
});

test('GET: api/login/oidc/callback - rejects a login that took too long', async () => {
    const state = jwt.sign({
        t: 'oidc',
        n: 'nonce',
        c: client().challenge,
        a: true,
        exp: Math.floor(Date.now() / 1000) - 60,
    }, flight.config!.SigningSecret);

    const outcome = await callback(state, 'cloudtak-oidc=nonce', true);

    assert.equal(outcome.get('sso_error'), 'The login took too long - Please try logging in again');
});

test('POST: api/login/oidc/exchange - provisions a new user', async () => {
    const { outcome, verifier } = await sso();
    const code = outcome.get('code') || '';

    assert.ok(code);
    assert.equal(outcome.get('sso_error'), null);

    const wrong = await flight.fetch('/api/login/oidc/exchange', {
        method: 'POST',
        body: { code, verifier: client().verifier },
    }, false);

    assert.equal(wrong.status, 401);
    assert.equal(wrong.body.message, 'Login verification failed - Please try logging in again');

    const forged = await flight.fetch('/api/login/oidc/exchange', {
        method: 'POST',
        body: { code: 'not-a-code', verifier },
    }, false);

    assert.equal(forged.status, 401);

    const res = await flight.fetch('/api/login/oidc/exchange', {
        method: 'POST',
        body: { code, verifier },
    }, true);

    assert.equal(res.body.email, 'new@example.com');
    assert.equal(res.body.access, 'user');
    assert.ok(res.body.token);
    assert.ok(res.body.refresh);
    assert.ok(res.body.session);

    const login = await flight.fetch('/api/login', {
        method: 'GET',
        auth: { bearer: res.body.token },
    }, true);

    assert.equal(login.body.email, 'new@example.com');

    const profile = await flight.config!.models.Profile.from('new@example.com');
    assert.match(profile.auth?.cert || '', /BEGIN CERTIFICATE/);
    assert.equal(profile.oidc_sub, 'idp-new');
    assert.ok(profile.last_login);
});

test('GET: api/login/oidc/callback - renews an unusable certificate', async () => {
    const before = await flight.config!.models.Profile.from('new@example.com');
    assert.ok(before.auth);

    await flight.config!.models.Profile.commit('new@example.com', {
        auth: { ...before.auth, cert: 'expired' },
    });

    assert.ok((await sso()).outcome.get('code'));

    const after = await flight.config!.models.Profile.from('new@example.com');
    assert.match(after.auth?.cert || '', /BEGIN CERTIFICATE/);
});

test('GET: api/login/oidc/callback - existing user keeps their certificate', async () => {
    idp.sub = 'idp-admin';
    idp.email = 'Admin@Example.com';

    const before = await flight.config!.models.Profile.from('admin@example.com');

    const { outcome, verifier } = await sso();

    const res = await flight.fetch('/api/login/oidc/exchange', {
        method: 'POST',
        body: { code: outcome.get('code'), verifier },
    }, true);

    assert.equal(res.body.email, 'admin@example.com');
    assert.equal(res.body.access, 'admin');

    const after = await flight.config!.models.Profile.from('admin@example.com');
    assert.equal(after.auth?.cert, before.auth?.cert);
    assert.ok(after.auth?.cert);
    assert.equal(after.oidc_sub, 'idp-admin');
});

test('GET: api/login/oidc/callback - rejects another subject until an admin unlinks the user', async () => {
    idp.sub = 'idp-impostor';

    assert.equal(
        await ssoError(),
        'This email address is linked to a different Identity Provider account - Contact your administrator',
    );

    const res = await flight.fetch('/api/user/admin@example.com', {
        method: 'PATCH',
        auth: { bearer: flight.token.admin },
        body: { oidc_sub: null },
    }, true);

    assert.equal(res.body.oidc_sub, null);

    assert.ok((await sso()).outcome.get('code'));
    assert.equal((await flight.config!.models.Profile.from('admin@example.com')).oidc_sub, 'idp-impostor');
});

test('GET: api/login/oidc/callback - a linked subject keeps its user when its email changes', async () => {
    idp.sub = 'idp-new';
    idp.email = 'renamed@example.com';

    const { outcome, verifier } = await sso();

    const res = await flight.fetch('/api/login/oidc/exchange', {
        method: 'POST',
        body: { code: outcome.get('code'), verifier },
    }, true);

    assert.equal(res.body.email, 'new@example.com');
    assert.equal(await flight.config!.models.Profile.optional('renamed@example.com'), undefined);
});

test('GET: api/login/oidc/callback - a linked subject logs in to a username that is not its email', async () => {
    await flight.config!.models.Profile.generate({ username: 'jdoe' });

    const taken = await flight.fetch('/api/user/jdoe', {
        method: 'PATCH',
        auth: { bearer: flight.token.admin },
        body: { oidc_sub: 'idp-new' },
    }, false);

    assert.equal(taken.status, 400);
    assert.equal(taken.body.message, 'This SSO Identity is already linked to new@example.com');

    const linked = await flight.fetch('/api/user/jdoe', {
        method: 'PATCH',
        auth: { bearer: flight.token.admin },
        body: { oidc_sub: 'idp-jdoe' },
    }, true);

    assert.equal(linked.body.oidc_sub, 'idp-jdoe');

    idp.sub = 'idp-jdoe';
    idp.email = 'jdoe@example.com';

    const { outcome, verifier } = await sso();

    const res = await flight.fetch('/api/login/oidc/exchange', {
        method: 'POST',
        body: { code: outcome.get('code'), verifier },
    }, true);

    assert.equal(res.body.email, 'jdoe');
    assert.match((await flight.config!.models.Profile.from('jdoe')).auth?.cert || '', /BEGIN CERTIFICATE/);
    assert.equal(await flight.config!.models.Profile.optional('jdoe@example.com'), undefined);
});

test('GET: api/login/oidc/callback - rejects an email that is not verified', async () => {
    for (const verified of [false, undefined]) {
        idp.verified = verified;

        assert.equal(await ssoError(), 'The Identity Provider has not verified this email address');
    }

    idp.verified = true;
});

test('GET: api/login/oidc/callback - rejects a disabled user', async () => {
    idp.sub = 'idp-user';
    idp.email = 'user@example.com';
    await flight.config!.models.Profile.commit('user@example.com', { disabled: true });

    assert.equal(await ssoError(), 'User is disabled - Contact your administrator');

    await flight.config!.models.Profile.commit('user@example.com', { disabled: false });
});

test('GET: api/login/oidc/callback - fails when no certificate can be issued', async () => {
    idp.sub = 'idp-nocert';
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
        assert.equal(
            await ssoError(),
            'The TAK Server did not issue a certificate for this account - Contact your administrator',
        );

        assert.equal(await flight.config!.models.Profile.optional('nocert@example.com'), undefined);
    } finally {
        flight.tak.mockWebtak.shift();
    }
});

test('GET: api/login/oidc/callback - hides internal errors', async () => {
    idp.token = 'not json';

    assert.equal(await ssoError(), 'SSO Login Failed');

    idp.token = JSON.stringify({ access_token: 'idp-access-token' });
});

test('POST: api/login/oidc/exchange - mobile app login', async () => {
    idp.sub = 'idp-new';
    idp.email = 'new@example.com';

    const { outcome, verifier } = await sso(true);

    const res = await flight.fetch('/api/login/oidc/exchange', {
        method: 'POST',
        body: { code: outcome.get('code'), verifier },
    }, true);

    assert.equal(res.body.email, 'new@example.com');
    assert.ok(res.body.token);
});

test('GET: api/login/oidc/callback - returns mobile app errors to the app', async () => {
    const { state } = await begin(client().challenge, true);
    const outcome = await callback(state, undefined, true);

    assert.equal(outcome.get('code'), null);
    assert.equal(outcome.get('sso_error'), 'Invalid OIDC State - Please try logging in again');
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

import test from 'node:test';
import assert from 'node:assert';
import ws from 'ws';
import Flight from './flight.js';
import { rawDataToString } from '../common/stringify.js';

const flight = new Flight();

flight.init({ takserver: true });
flight.takeoff();
flight.user();
flight.user({ username: 'user', admin: false });
flight.server('admin@example.com', 'password123');

let token: string;

async function currentCert(): Promise<string | undefined> {
    return (await flight.config!.models.Profile.from('user@example.com')).auth?.cert;
}

async function breakCert(): Promise<void> {
    const profile = await flight.config!.models.Profile.from('user@example.com');
    await flight.config!.models.Profile.commit('user@example.com', {
        auth: { ...profile.auth!, cert: 'not-a-certificate' },
    });
}

test('GET: api/login/certificate - valid certificate', async () => {
    const login = await flight.fetch('/api/login', {
        method: 'POST',
        body: { username: 'user@example.com', password: 'password123' },
    }, true);
    token = login.body.token;

    const res = await flight.fetch('/api/login/certificate', {
        method: 'GET',
        auth: { bearer: token },
    }, true);

    assert.deepEqual(res.body, {});
});

test('GET: api/login/certificate - requires a login', async () => {
    const res = await flight.fetch('/api/login/certificate', { method: 'GET' }, false);
    assert.equal(res.status, 401);
});

test('POST: api/login/certificate - a working certificate is kept', async () => {
    const before = await currentCert();

    const res = await flight.fetch('/api/login/certificate', {
        method: 'POST',
        auth: { bearer: token },
        body: { password: 'password123' },
    }, true);

    assert.deepEqual(res.body, {});
    assert.equal(await currentCert(), before);
});

test('POST: api/login/certificate - renews within the session & closes open sockets', async () => {
    const url = new URL(flight.base.replace(/^http/, 'ws'));
    url.searchParams.append('format', 'geojson');
    url.searchParams.append('connection', 'user@example.com');
    url.searchParams.append('token', token);

    const conn = new ws(url);
    const received: string[] = [];
    const closed = new Promise<void>((resolve) => conn.on('close', () => resolve()));

    await new Promise<void>((resolve, reject) => {
        conn.on('error', reject);
        conn.on('message', (data) => {
            const msg = JSON.parse(rawDataToString(data)) as { type: string };
            received.push(msg.type);
            if (msg.type === 'connected') resolve();
        });
    });

    await breakCert();

    const status = await flight.fetch('/api/login/certificate', {
        method: 'GET',
        auth: { bearer: token },
    }, true);
    assert.deepEqual(status.body, { certRenewalRequired: true, certExpired: true });

    const res = await flight.fetch('/api/login/certificate', {
        method: 'POST',
        auth: { bearer: token },
        body: { password: 'password123' },
    }, true);
    assert.deepEqual(res.body, {});

    await closed;
    assert.ok(!received.includes('logout'));
    assert.match(String(await currentCert()), /BEGIN CERTIFICATE/);

    const sessions = await flight.fetch('/api/user/user@example.com/session', {
        method: 'GET',
        auth: { bearer: token },
    }, true);
    assert.equal(sessions.body.total, 1);
});

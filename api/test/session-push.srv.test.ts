import test from 'node:test';
import assert from 'node:assert';
import Flight from './flight.js';

const flight = new Flight();

flight.init({ takserver: true });
flight.takeoff();
flight.user();
flight.user({ admin: false });
flight.server('admin@example.com', 'password123');

type Login = { token: string; session: string };
type Sessions = { items: Array<{ id: string; push: boolean }> };

async function api<T>(token: string, method: string, url: string, body?: object, status = 200): Promise<T> {
    const res = await flight.fetch(url, {
        method,
        auth: { bearer: token },
        body,
    }, false);

    assert.equal(res.status, status, JSON.stringify(res.body));
    return res.body as T;
}

async function login(username: string): Promise<Login> {
    return await api<Login>(flight.token.admin, 'POST', '/api/login', { username, password: 'password123' });
}

async function pushed(username: string): Promise<Array<string>> {
    const list = await api<Sessions>(flight.token.admin, 'GET', `/api/user/${username}/session`);
    return list.items.filter((session) => session.push).map((session) => session.id);
}

let admin: Login;
let user: Login;

async function register(login: Login, username: string, push_token: string | null, status = 200): Promise<void> {
    await api(login.token, 'PATCH', `/api/user/${username}/session/${login.session}`, { push_token }, status);
}

test('PATCH: api/user/:username/session/:session - the device is registered on the session', async () => {
    admin = await login('admin@example.com');

    await register(admin, 'admin@example.com', 'device');
    await register(admin, 'admin@example.com', 'device');

    assert.deepEqual(await pushed('admin@example.com'), [admin.session]);
    assert.deepEqual(await flight.config!.models.ProfileSession.pushTokens('admin@example.com'), ['device']);
});

test('PATCH: api/user/:username/session/:session - a device belongs to the session that last registered it', async () => {
    user = await login('user@example.com');

    await register(user, 'user@example.com', 'device');

    assert.deepEqual(await pushed('admin@example.com'), []);
    assert.deepEqual(await pushed('user@example.com'), [user.session]);
});

test('An expired session is not pushed', async () => {
    await flight.config!.models.ProfileSession.commit(user.session, {
        refresh_expires: new Date(Date.now() - 1000).toISOString(),
    });

    assert.deepEqual(await flight.config!.models.ProfileSession.pushTokens('user@example.com'), []);
});

test('PATCH: api/user/:username/session/:session - a session is only updated by itself', async () => {
    await api(flight.token.admin, 'PATCH', `/api/user/user@example.com/session/${user.session}`, { push_token: 'other' }, 403);
    await api(admin.token, 'PATCH', `/api/user/user@example.com/session/${user.session}`, { push_token: 'other' }, 403);
});

test('PATCH: api/user/:username/session/:session - the device is unregistered', async () => {
    await register(admin, 'admin@example.com', 'tablet');
    await register(admin, 'admin@example.com', null);

    assert.deepEqual(await pushed('admin@example.com'), []);
});

test('DELETE: api/user/:username/session/:session - ending a session forgets its device', async () => {
    await register(admin, 'admin@example.com', 'tablet');
    await api(flight.token.admin, 'DELETE', `/api/user/admin@example.com/session/${admin.session}`);

    assert.deepEqual(await flight.config!.models.ProfileSession.pushTokens('admin@example.com'), []);
});

flight.landing();

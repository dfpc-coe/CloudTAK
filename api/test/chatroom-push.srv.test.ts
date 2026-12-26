import test from 'node:test';
import assert from 'node:assert';
import { generateKeyPairSync } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import ws from 'ws';
import Flight from './flight.js';

const flight = new Flight();

flight.init({ takserver: true });
flight.takeoff();
flight.user();
flight.user({ admin: false });
flight.server('admin@example.com', 'password123');

const admin = { uid: 'ANDROID-CloudTAK-admin@example.com', callsign: 'CloudTAK User' };
const user = { uid: 'ANDROID-CloudTAK-user@example.com', callsign: 'CloudTAK User' };

type Room = { id: string };

type Push = {
    token: string;
    notification: { title: string; body: string };
    data: { url: string; priority: string };
    android: { bandwidth_constrained_ok?: boolean; restricted_satellite_ok?: boolean };
    apns: { payload: { aps: Record<string, unknown> } };
};

const pushed: Array<Push> = [];
const upstream = globalThis.fetch;

async function api<T>(as: 'admin' | 'user', method: string, url: string, body?: object): Promise<T> {
    const res = await flight.fetch(url, {
        method,
        auth: { bearer: flight.token[as] },
        body,
    }, false);

    assert.equal(res.status, 200, JSON.stringify(res.body));
    return res.body as T;
}

async function settle(count: number): Promise<void> {
    for (let i = 0; i < 50 && pushed.length < count; i++) await delay(20);
    await delay(100);
}

let room = '';
let group = '';

test('Configure Firebase and register a device for each user', async () => {
    globalThis.fetch = async (input, init) => {
        const url = input instanceof Request ? input.url : String(input);

        if (url.startsWith('https://oauth2.googleapis.com/')) {
            return Response.json({ access_token: 'access', expires_in: 3600 });
        } else if (url.startsWith('https://fcm.googleapis.com/')) {
            pushed.push((JSON.parse(init?.body as string) as { message: Push }).message);
            return Response.json({ name: 'projects/test/messages/1' });
        }

        return await upstream(input, init);
    };

    const { privateKey } = generateKeyPairSync('rsa', {
        modulusLength: 2048,
        publicKeyEncoding: { type: 'spki', format: 'pem' },
        privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });

    const settings = flight.config!.models.Setting;
    await settings.typedSet('notification::enabled', true);
    await settings.typedSet('notification::push::enabled', true);
    await settings.typedSet('notification::push::firebase::project_id', 'test');
    await settings.typedSet('notification::push::firebase::client_email', 'push@test.iam.gserviceaccount.com');
    await settings.typedSet('notification::push::firebase::private_key', privateKey);

    for (const as of ['admin', 'user'] as const) {
        const login = await api<{ token: string; session: string }>(as, 'POST', '/api/login', {
            username: `${as}@example.com`,
            password: 'password123',
        });

        const res = await flight.fetch(`/api/user/${as}@example.com/session/${login.session}`, {
            method: 'PATCH',
            auth: { bearer: login.token },
            body: { push_token: `device-${as}` },
        }, false);

        assert.equal(res.status, 200, JSON.stringify(res.body));
    }
});

test('Direct: a Message is pushed to the devices of the other user', async () => {
    room = (await api<Room>('admin', 'POST', '/api/chatroom', { type: 'direct', member: user })).id;

    await api('admin', 'POST', `/api/chatroom/${room}/message`, { body: 'Are you on scene?' });
    await settle(1);

    assert.equal(pushed.length, 1, 'the sender is not pushed their own Message');
    assert.equal(pushed[0].token, 'device-user');
    assert.deepEqual(pushed[0].notification, { title: admin.callsign, body: 'Are you on scene?' });
    assert.deepEqual(pushed[0].data, { priority: 'routine', url: `/menu/chats/${room}` });
    assert.equal(pushed[0].apns.payload.aps['thread-id'], room);
    // A satellite-only phone is on a constrained network and only gets messages that opt in
    assert.equal(pushed[0].android.bandwidth_constrained_ok, true);
    assert.equal(pushed[0].android.restricted_satellite_ok, true);
});

test('Direct: a long Message is truncated', async () => {
    pushed.length = 0;

    await api('admin', 'POST', `/api/chatroom/${room}/message`, { body: 'a'.repeat(500) });
    await settle(1);

    assert.equal(pushed.length, 1);
    assert.equal(pushed[0].notification.body, `${'a'.repeat(179)}…`);
});

test('Group: the Chatroom is the title and the sender leads the body', async () => {
    pushed.length = 0;

    group = (await api<Room>('admin', 'POST', '/api/chatroom', { type: 'group', name: 'Ops', members: [user] })).id;

    await api('admin', 'POST', `/api/chatroom/${group}/message`, { body: 'Briefing at 0800' });
    await settle(1);

    assert.equal(pushed.length, 1);
    assert.equal(pushed[0].token, 'device-user');
    assert.deepEqual(pushed[0].notification, { title: 'Ops', body: `${admin.callsign}: Briefing at 0800` });
    assert.equal(pushed[0].data.url, `/menu/chats/${group}`);
});

test('A muted Chatroom is not pushed', async () => {
    pushed.length = 0;

    await api('user', 'PATCH', `/api/chatroom/${group}`, { muted: true });
    await api('admin', 'POST', `/api/chatroom/${group}/message`, { body: 'Muted' });
    await settle(1);

    assert.equal(pushed.length, 0);
});

test('A user with CloudTAK open is still pushed', async () => {
    pushed.length = 0;

    const url = new URL(flight.base.replace(/^http/, 'ws'));
    url.searchParams.append('format', 'geojson');
    url.searchParams.append('connection', 'user@example.com');
    url.searchParams.append('token', flight.token.user);

    const conn = new ws(url);
    await new Promise((resolve, reject) => {
        conn.once('message', resolve);
        conn.once('error', reject);
    });

    await api('admin', 'POST', `/api/chatroom/${room}/message`, { body: 'Online' });
    await settle(1);

    conn.close();

    assert.equal(pushed.length, 1);
    assert.equal(pushed[0].token, 'device-user');
});

test('Restore fetch', () => {
    globalThis.fetch = upstream;
});

flight.landing();

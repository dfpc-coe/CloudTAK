import test from 'node:test';
import assert from 'node:assert';
import { setTimeout as sleep } from 'node:timers/promises';
import ws from 'ws';
import Flight from './flight.js';
import { rawDataToString } from '../common/stringify.js';

const flight = new Flight();

flight.init({ takserver: true });
flight.takeoff();
flight.user();
flight.user({ username: 'user', admin: false });
flight.user({ username: 'second', admin: true });
flight.connection();

type Socket = {
    conn: ws;
    messages: Array<{ type: string; properties?: { message?: string } }>;
    closed: Promise<void>;
};

async function open(connection: string, token: string): Promise<Socket> {
    const url = new URL(flight.base.replace(/^http/, 'ws'));
    url.searchParams.append('format', 'geojson');
    url.searchParams.append('connection', connection);
    url.searchParams.append('token', token);

    const conn = new ws(url);
    const messages: Socket['messages'] = [];
    const closed = new Promise<void>((resolve) => conn.on('close', () => resolve()));

    await new Promise<void>((resolve, reject) => {
        conn.on('error', reject);
        conn.on('close', () => reject(new Error('Closed before connecting')));
        conn.on('unexpected-response', (req, res) => reject(new Error(`Upgrade rejected with HTTP ${res.statusCode}`)));
        conn.on('message', (data) => {
            const msg = JSON.parse(rawDataToString(data));
            messages.push(msg);
            if (msg.type === 'connected') resolve();
        });
    });

    return { conn, messages, closed };
}

async function isClosed(socket: Socket, ms = 5000): Promise<boolean> {
    return await Promise.race([
        socket.closed.then(() => true),
        sleep(ms, false),
    ]);
}

function logout(socket: Socket): string | undefined {
    return socket.messages.find((msg) => msg.type === 'logout')?.properties?.message;
}

async function profileToken(name: string): Promise<{ id: number; token: string }> {
    const res = await flight.fetch('/api/profile/token', {
        method: 'POST',
        auth: { bearer: flight.token.user },
        body: { name },
    }, true);

    return res.body;
}

test('DELETE: api/profile/token/:id - a WebSocket opened with the token is closed', async () => {
    const deleted = await profileToken('Deleted');
    await sleep(1100);
    const kept = await profileToken('Kept');

    const deletedSocket = await open('user@example.com', deleted.token);
    const keptSocket = await open('user@example.com', kept.token);

    try {
        const res = await flight.fetch(`/api/profile/token/${deleted.id}`, {
            method: 'DELETE',
            auth: { bearer: flight.token.user },
        }, true);

        assert.equal(res.status, 200);

        assert.equal(await isClosed(deletedSocket), true);
        assert.equal(logout(deletedSocket), 'Token revoked');

        assert.equal(await isClosed(keptSocket, 500), false);
    } finally {
        deletedSocket.conn.terminate();
        keptSocket.conn.terminate();
    }
});

test('DELETE: api/connection/1/token/:id - a WebSocket opened with the token is closed', async () => {
    const created = await flight.fetch('/api/connection/1/token', {
        method: 'POST',
        auth: { bearer: flight.token.admin },
        body: { name: 'Deleted' },
    }, true);

    const socket = await open('1', created.body.token);

    try {
        const res = await flight.fetch(`/api/connection/1/token/${created.body.id}`, {
            method: 'DELETE',
            auth: { bearer: flight.token.admin },
        }, true);

        assert.equal(res.status, 200);

        assert.equal(await isClosed(socket), true);
        assert.equal(logout(socket), 'Token revoked');
    } finally {
        socket.conn.terminate();
    }
});

test('PATCH: api/user/user@example.com - disabling a user closes every WebSocket they hold', async () => {
    const created = await profileToken('Disabled');

    const tokenSocket = await open('user@example.com', created.token);
    const jwtSocket = await open('user@example.com', flight.token.user);
    const adminSocket = await open('admin@example.com', flight.token.admin);

    try {
        const res = await flight.fetch('/api/user/user@example.com', {
            method: 'PATCH',
            auth: { bearer: flight.token.admin },
            body: { disabled: true },
        }, true);

        assert.equal(res.status, 200);

        assert.equal(await isClosed(tokenSocket), true);
        assert.equal(logout(tokenSocket), 'Access revoked');

        assert.equal(await isClosed(jwtSocket), true);
        assert.equal(logout(jwtSocket), 'Access revoked');

        assert.equal(await isClosed(adminSocket, 500), false);
    } finally {
        tokenSocket.conn.terminate();
        jwtSocket.conn.terminate();
        adminSocket.conn.terminate();
    }
});

test('PATCH: api/user/second@example.com - removing System Administrator closes the WebSockets it allowed', async () => {
    const connectionSocket = await open('1', flight.token.second);
    const profileSocket = await open('second@example.com', flight.token.second);

    try {
        const res = await flight.fetch('/api/user/second@example.com', {
            method: 'PATCH',
            auth: { bearer: flight.token.admin },
            body: { system_admin: false },
        }, true);

        assert.equal(res.status, 200);

        assert.equal(await isClosed(connectionSocket), true);
        assert.equal(logout(connectionSocket), undefined);

        assert.equal(await isClosed(profileSocket, 500), false);

        await assert.rejects(open('1', flight.token.second));
    } finally {
        connectionSocket.conn.terminate();
        profileSocket.conn.terminate();
    }
});

flight.landing();

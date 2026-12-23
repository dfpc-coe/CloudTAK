import test from 'node:test';
import assert from 'node:assert';
import net from 'node:net';
import crypto from 'node:crypto';
import ws from 'ws';
import Flight from './flight.js';
import { rawDataToString } from '../common/stringify.js';

const flight = new Flight();

flight.init({ takserver: true });
flight.takeoff();
flight.user();

// A rejected upgrade surfaces as 'unexpected-response' with the HTTP status
// code; an accepted socket fires 'open'
function attempt(url: URL): Promise<{ outcome: 'open' } | { outcome: 'rejected'; status: number }> {
    return new Promise((resolve, reject) => {
        const conn = new ws(url);

        conn.on('unexpected-response', (req, res) => {
            conn.terminate();
            resolve({ outcome: 'rejected', status: res.statusCode || 0 });
        });

        conn.on('open', () => {
            conn.close();
            resolve({ outcome: 'open' });
        });

        conn.on('error', (err) => {
            reject(err);
        });
    });
}

test('Streaming: upgrade with an invalid token is rejected with HTTP 401', async () => {
    const url = new URL(flight.base.replace(/^http/, 'ws'));
    url.searchParams.append('format', 'geojson');
    url.searchParams.append('connection', 'admin@example.com');
    url.searchParams.append('token', 'not-a-valid-jwt');

    const res = await attempt(url);

    assert.deepEqual(res, { outcome: 'rejected', status: 401 });
});

test('Streaming: upgrade with no token is rejected with HTTP 401', async () => {
    const url = new URL(flight.base.replace(/^http/, 'ws'));
    url.searchParams.append('format', 'geojson');
    url.searchParams.append('connection', 'admin@example.com');

    const res = await attempt(url);

    assert.deepEqual(res, { outcome: 'rejected', status: 401 });
});

function firstMessage(url: URL): Promise<unknown> {
    return new Promise((resolve, reject) => {
        const conn = new ws(url);

        conn.on('message', (data) => {
            conn.terminate();
            resolve(JSON.parse(rawDataToString(data)));
        });

        conn.on('unexpected-response', (req, res) => {
            conn.terminate();
            reject(new Error(`Upgrade rejected with HTTP ${res.statusCode}`));
        });

        conn.on('error', (err) => {
            reject(err);
        });
    });
}

test('Streaming: connection with an unknown events value is rejected', async () => {
    const url = new URL(flight.base.replace(/^http/, 'ws'));
    url.searchParams.append('format', 'geojson');
    url.searchParams.append('connection', 'admin@example.com');
    url.searchParams.append('token', flight.token.admin);
    url.searchParams.append('events', 'bogus');

    const msg = await firstMessage(url);

    assert.deepEqual(msg, {
        type: 'Error',
        properties: {
            message: 'Unknown Event: bogus',
        },
    });
});

test('Streaming: upgrade with a valid token completes the handshake', async () => {
    const url = new URL(flight.base.replace(/^http/, 'ws'));
    url.searchParams.append('format', 'geojson');
    url.searchParams.append('connection', 'admin@example.com');
    url.searchParams.append('token', flight.token.admin);

    const res = await attempt(url);

    assert.deepEqual(res, { outcome: 'open' });
});

// Complete the upgrade over a raw socket so a frame the ws client would never produce can be sent
function malformedFrame(url: URL): Promise<void> {
    return new Promise((resolve, reject) => {
        const socket = net.connect(Number(url.port), url.hostname, () => {
            socket.write([
                `GET ${url.pathname}${url.search} HTTP/1.1`,
                `Host: ${url.host}`,
                'Upgrade: websocket',
                'Connection: Upgrade',
                'Sec-WebSocket-Version: 13',
                `Sec-WebSocket-Key: ${crypto.randomBytes(16).toString('base64')}`,
                '',
                '',
            ].join('\r\n'));
        });

        socket.once('data', (data) => {
            if (!String(data).startsWith('HTTP/1.1 101')) {
                socket.destroy();
                return reject(new Error('Upgrade was not accepted'));
            }

            // A masked text frame of "hi" with the reserved RSV1 bit set
            socket.write(Buffer.from([0xC1, 0x82, 0, 0, 0, 0, 0x68, 0x69]));
        });

        socket.on('close', () => resolve());
        socket.on('error', reject);
        socket.setTimeout(5000, () => {
            socket.destroy();
            resolve();
        });
    });
}

test('Streaming: a malformed frame closes only the socket that sent it', async () => {
    const url = new URL(flight.base.replace(/^http/, 'ws'));
    url.searchParams.append('format', 'geojson');
    url.searchParams.append('connection', 'admin@example.com');
    url.searchParams.append('token', flight.token.admin);
    url.searchParams.append('events', 'bogus');

    await malformedFrame(url);

    const res = await flight.fetch('/api', {
        method: 'GET',
    }, false);

    assert.equal(res.status, 200);

    const msg = await firstMessage(url);

    assert.deepEqual(msg, {
        type: 'Error',
        properties: {
            message: 'Unknown Event: bogus',
        },
    });
});

flight.landing();

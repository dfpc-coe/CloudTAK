import test from 'node:test';
import assert from 'node:assert';
import ws from 'ws';
import Flight from './flight.js';
import { rawDataToString } from '../common/stringify.js';
const flight = new Flight();
flight.init({ takserver: true });
flight.takeoff();
flight.user();
function open(perMessageDeflate: boolean): Promise<ws> {
    const url = new URL(flight.base.replace(/^http/, 'ws'));
    url.searchParams.append('format', 'geojson');
    url.searchParams.append('connection', 'admin@example.com');
    url.searchParams.append('token', flight.token.admin);
    // The server registers its message handler before it sends `connected`, so wait for that
    return new Promise((resolve, reject) => {
        const conn = new ws(url, { perMessageDeflate });
        conn.once('message', () => resolve(conn));
        conn.once('error', reject);
    });
}
function pong(conn: ws): Promise<void> {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('no pong')), 5000);
        conn.on('message', (data) => {
            const msg = JSON.parse(rawDataToString(data)) as { type: string };
            if (msg.type !== 'pong') return;
            clearTimeout(timer);
            resolve();
        });
        conn.send(JSON.stringify({ type: 'ping' }));
    });
}
test('Streaming: a client that offers permessage-deflate gets it, and messages still round trip', async () => {
    const conn = await open(true);
    try {
        assert.match(conn.extensions, /permessage-deflate/);
        await pong(conn);
    } finally {
        conn.close();
    }
});
test('Streaming: a client that does not offer permessage-deflate is served uncompressed', async () => {
    const conn = await open(false);
    try {
        assert.equal(conn.extensions, '');
        await pong(conn);
    } finally {
        conn.close();
    }
});
flight.landing();

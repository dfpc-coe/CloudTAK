import test from 'node:test';
import assert from 'node:assert';
import { CoTParser } from '@tak-ps/node-cot';
import ConnectionPool from '../stateful/lib/connection-pool.js';
import { ProfileConnConfig } from '../common/connection-config.js';
import { WebSocket_Event } from '../common/enums.js';
import type ConfigStateful from '../stateful/config.js';
import type { ConnectionWebSocket } from '../stateful/lib/connection-web.js';

const XML = '<event version="2.0" uid="unit-1" type="a-f-G" how="m-g" time="2026-12-09T00:00:00Z" start="2026-12-09T00:00:00Z" stale="2026-12-09T00:01:00Z"><point lat="39.1" lon="-108.5" hae="0" ce="9999999" le="9999999"/><detail><contact callsign="Unit 1"/></detail></event>';

function harness(users: string[]) {
    const sent = new Map<string, string[]>();
    const wsClients = new Map<string, ConnectionWebSocket[]>();

    for (const user of users) {
        sent.set(user, []);
        wsClients.set(user, [{
            format: 'geojson',
            events: [WebSocket_Event.MAP],
            ws: { send: (msg: string) => sent.get(user)!.push(msg) },
        } as unknown as ConnectionWebSocket]);
    }

    const config = { wsClients } as unknown as ConfigStateful;
    const pool = new ConnectionPool(config);
    const conns = users.map(user => new ProfileConnConfig(config, user, { cert: 'cert', key: 'key' }));

    return { pool, conns, sent };
}

test('ConnectionPool.cots: a CoT shared by many connections is converted once', async (t) => {
    const { pool, conns, sent } = harness(['a@example.com', 'b@example.com', 'c@example.com']);

    const to_geojson = t.mock.method(CoTParser, 'to_geojson');

    for (const conn of conns) {
        const cot = pool.cotCache.parse(XML, { milsym: { augment: true } });
        await pool.cots(conn, [cot]);
    }

    assert.equal(to_geojson.mock.callCount(), 1);
    assert.equal(pool.cotCache.hits, 2);
    assert.equal(pool.cotCache.misses, 1);

    const expected = await CoTParser.to_geojson(CoTParser.from_xml(XML, { milsym: { augment: true } }), { normalize2525: true });

    for (const conn of conns) {
        const msgs = sent.get(String(conn.id))!;
        assert.equal(msgs.length, 1);
        assert.deepEqual(JSON.parse(msgs[0]), {
            type: 'cot',
            connection: conn.id,
            data: JSON.parse(JSON.stringify(expected)),
        });
    }

    await pool.close();
});

test('ConnectionPool.logStats: reports and resets counters', async (t) => {
    const { pool } = harness(['a@example.com']);

    const log = t.mock.method(console, 'log', () => {});

    pool.cotCache.parse(XML);
    pool.cotCache.parse(XML);
    pool.received = 2;
    pool.logStats();

    assert.match(String(log.mock.calls[0].arguments[0]), /ws clients: 1, cots: 2, parse cache: 1\/2 hits \(50%\)/);
    assert.equal(pool.received, 0);
    assert.equal(pool.cotCache.hits, 0);

    await pool.close();
});

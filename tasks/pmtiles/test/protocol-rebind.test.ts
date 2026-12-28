import test from 'node:test';
import assert from 'node:assert/strict';
import dns from 'node:dns';
import http from 'node:http';
import { syncBuiltinESMExports } from 'node:module';
import type { AddressInfo } from 'node:net';
import type { Response } from 'express';
import type { BasemapConfig } from '../lib/basemap.js';
import ZXYBasemap from '../lib/basemap/zxy.js';

process.env.StackName = 'rebind';

const HOSTNAME = 'rebind.example.test';

let upstream: http.Server;
let port: number;
let hits = 0;

const original = {
    lookup: dns.lookup,
    promises: dns.promises.lookup,
};

function config(url: string): BasemapConfig {
    return {
        id: 1,
        name: 'Test',
        url,
        protocol: 'zxy',
        type: 'raster',
        format: 'png',
        minzoom: 0,
        maxzoom: 16,
        tilesize: 256,
    } as BasemapConfig;
}

test('Setup', async () => {
    upstream = http.createServer((_req, res) => {
        hits++;
        res.writeHead(200, { 'content-type': 'image/png' });
        res.end('internal');
    });

    await new Promise<void>((resolve) => {
        upstream.listen(0, '127.0.0.1', () => resolve());
    });

    port = (upstream.address() as AddressInfo).port;

    dns.promises.lookup = (async (hostname: string, ...rest: unknown[]) => {
        if (hostname === HOSTNAME) return [{ address: '93.184.216.34', family: 4 }];
        return (original.promises as (...args: unknown[]) => unknown)(hostname, ...rest);
    }) as typeof dns.promises.lookup;

    dns.lookup = ((hostname: string, ...rest: unknown[]) => {
        if (hostname !== HOSTNAME) return (original.lookup as (...args: unknown[]) => unknown)(hostname, ...rest);

        const options = typeof rest[0] === 'object' && rest[0] !== null ? rest[0] as { all?: boolean } : {};
        const callback = rest[rest.length - 1] as (...args: unknown[]) => void;

        if (options.all) {
            callback(null, [{ address: '127.0.0.1', family: 4 }]);
        } else {
            callback(null, '127.0.0.1', 4);
        }
    }) as typeof dns.lookup;

    syncBuiltinESMExports();
});

test('buffer: a hostname that rebinds to an internal address is refused', async () => {
    hits = 0;
    const basemap = new ZXYBasemap(config(`http://${HOSTNAME}:${port}/{z}/{x}/{y}.png`));

    await assert.rejects(basemap.buffer(3, 1, 2), { status: 400 });
    assert.equal(hits, 0);
});

test('tile: a hostname that rebinds to an internal address is refused', async () => {
    hits = 0;
    const basemap = new ZXYBasemap(config(`http://${HOSTNAME}:${port}/{z}/{x}/{y}.png`));

    const res = {
        headersSent: false,
        writeHead: () => { throw new Error('response should not start'); },
    } as unknown as Response;

    await assert.rejects(basemap.tile(3, 1, 2, res), { status: 400 });
    assert.equal(hits, 0);
});

test('Teardown', async () => {
    dns.lookup = original.lookup;
    dns.promises.lookup = original.promises;
    syncBuiltinESMExports();

    await new Promise<void>((resolve) => upstream.close(() => resolve()));
});

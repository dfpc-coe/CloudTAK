import test from 'node:test';
import assert from 'node:assert';
import http from 'node:http';
import Flight from './flight.js';
import { basemapTileJSON } from '../stateless/lib/tilejson.js';

const flight = new Flight();

flight.init({ takserver: true });
flight.takeoff({ nosafeurl: false });
flight.user();
flight.user({ admin: false });

let internal: http.Server;
let internalOrigin = '';
const requests: Array<string> = [];

test('start internal service', async () => {
    internal = http.createServer((req, res) => {
        requests.push(`${req.method} ${req.url}`);
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({
            name: 'INTERNAL-ONLY-RESPONSE',
            minzoom: 0,
            maxzoom: 5,
            geometryType: 'esriGeometryPoint',
            tiles: ['http://internal.example.com/{z}/{x}/{y}.png'],
        }));
    });

    await new Promise<void>((resolve) => internal.listen(0, '127.0.0.1', () => resolve()));

    const address = internal.address();
    if (!address || typeof address === 'string') throw new Error('Could not determine internal address');
    internalOrigin = `http://127.0.0.1:${address.port}`;
});

test('StackName is test as it is when unset', () => {
    assert.equal(process.env.StackName, 'test');
    assert.equal(flight.config!.StackName, 'test');
});

test('PUT: api/basemap - requires a login', async () => {
    const res = await flight.fetch('/api/basemap', {
        method: 'PUT',
        body: { type: 'tilejson', url: `${internalOrigin}/tilejson` },
    }, false);

    assert.equal(res.status, 401);
    assert.deepEqual(requests, []);
});

test('PUT: api/basemap - internal address is refused', async () => {
    const json = await flight.fetch('/api/basemap', {
        method: 'PUT',
        auth: {
            bearer: flight.token.user,
        },
        body: { type: 'tilejson', url: `${internalOrigin}/tilejson` },
    }, false);

    assert.equal(json.status, 400);
    assert.match(json.body.message, /^Blocked URL/);

    const text = await flight.fetch('/api/basemap', {
        method: 'PUT',
        auth: {
            bearer: flight.token.user,
        },
        headers: {
            'Content-Type': 'text/plain',
        },
        body: `${internalOrigin}/tilejson`,
    }, false);

    assert.equal(text.status, 400);
    assert.match(text.body.message, /^Blocked URL/);

    assert.deepEqual(requests, []);
});

test('POST: api/basemap - internal MapServer is refused', async () => {
    const res = await flight.fetch('/api/basemap', {
        method: 'POST',
        auth: {
            bearer: flight.token.user,
        },
        body: {
            name: 'Internal MapServer',
            url: `${internalOrigin}/MapServer/0`,
            protocol: 'mapserver',
        },
    }, false);

    assert.equal(res.status, 400);
    assert.match(res.body.message, /^Blocked URL/);
    assert.deepEqual(requests, []);
});

test('TileJSON: internal TileJSON address is refused', async () => {
    const res = await flight.fetch('/api/basemap', {
        method: 'POST',
        auth: {
            bearer: flight.token.user,
        },
        body: {
            name: 'Internal TileJSON',
            url: 'https://tiles.example.com/{z}/{x}/{y}.png',
            tilejson: `${internalOrigin}/tilejson`,
            protocol: 'zxy',
            type: 'raster',
            format: 'png',
        },
    }, false);

    assert.equal(res.status, 200);

    const basemap = await flight.config!.models.Basemap.from(res.body.id);

    await assert.rejects(
        basemapTileJSON(flight.config!, basemap, { upstreamToken: flight.token.user }),
        /Blocked URL/,
    );

    assert.deepEqual(requests, []);
});

test('TileJSON: tile server hostname on another port never receives the user token', async () => {
    const res = await flight.fetch('/api/basemap', {
        method: 'POST',
        auth: {
            bearer: flight.token.user,
        },
        body: {
            name: 'Tile Server Other Port',
            url: 'https://tiles.example.com/{z}/{x}/{y}.png',
            tilejson: `${internalOrigin}/tilejson`,
            protocol: 'zxy',
            type: 'raster',
            format: 'png',
        },
    }, false);

    assert.equal(res.status, 200);

    const basemap = await flight.config!.models.Basemap.from(res.body.id);

    const PMTILES_URL = flight.config!.PMTILES_URL;
    flight.config!.PMTILES_URL = 'http://127.0.0.1:1';

    try {
        await assert.rejects(basemapTileJSON(flight.config!, basemap, { upstreamToken: flight.token.user }));
    } finally {
        flight.config!.PMTILES_URL = PMTILES_URL;
    }

    assert.deepEqual(requests, []);
});

test('stop internal service', async () => {
    await new Promise<void>((resolve) => internal.close(() => resolve()));
});

flight.landing();

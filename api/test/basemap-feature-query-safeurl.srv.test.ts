import test from 'node:test';
import assert from 'node:assert';
import http from 'node:http';
import Flight from './flight.js';

const flight = new Flight();

flight.init({ takserver: true });
flight.takeoff();
flight.user();
flight.user({ admin: false });

let internal: http.Server;
let internalOrigin = '';
const requests: Array<string> = [];

const polygon = {
    type: 'Polygon',
    coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]],
};

test('start internal service', async () => {
    internal = http.createServer((req, res) => {
        requests.push(`${req.method} ${req.url}`);
        res.writeHead(500, { 'content-type': 'text/plain' });
        res.end('INTERNAL-ONLY-RESPONSE');
    });

    await new Promise<void>((resolve) => internal.listen(0, '127.0.0.1', () => resolve()));

    const address = internal.address();
    if (!address || typeof address === 'string') throw new Error('Could not determine internal address');
    internalOrigin = `http://127.0.0.1:${address.port}`;
});

test('POST: api/basemap - FeatureServer URL must end its path with /FeatureServer/{id}', async () => {
    for (const url of [
        `${internalOrigin}/admin#/FeatureServer/0`,
        `${internalOrigin}/admin?next=/FeatureServer/0`,
    ]) {
        const res = await flight.fetch('/api/basemap', {
            method: 'POST',
            auth: {
                bearer: flight.token.user,
            },
            body: {
                name: 'Internal',
                url,
                type: 'vector',
                format: 'mvt',
                protocol: 'featureserver',
            },
        }, false);

        assert.equal(res.status, 400, url);
        assert.equal(res.body.message, 'FeatureServer protocol requires a URL ending with /FeatureServer/{id}');
    }
});

test('POST: api/basemap/:basemapid/feature - internal address is refused', async () => {
    const basemap = await flight.fetch('/api/basemap', {
        method: 'POST',
        auth: {
            bearer: flight.token.user,
        },
        body: {
            name: 'Internal',
            url: `${internalOrigin}/FeatureServer/0`,
            type: 'vector',
            format: 'mvt',
            protocol: 'featureserver',
        },
    }, false);

    assert.equal(basemap.status, 200);

    const query = await flight.fetch(`/api/basemap/${basemap.body.id}/feature`, {
        method: 'POST',
        auth: {
            bearer: flight.token.user,
        },
        body: { polygon },
    }, false);

    assert.equal(query.status, 403);
    assert.match(query.body.message, /^Unsafe URL/);
    assert.ok(!JSON.stringify(query.body).includes('INTERNAL-ONLY-RESPONSE'));

    const fetch = await flight.fetch(`/api/basemap/${basemap.body.id}/feature/1`, {
        method: 'GET',
        auth: {
            bearer: flight.token.user,
        },
    }, false);

    assert.equal(fetch.status, 403);
    assert.deepEqual(requests, []);
});

test('stop internal service', async () => {
    await new Promise<void>((resolve) => internal.close(() => resolve()));
});

flight.landing();

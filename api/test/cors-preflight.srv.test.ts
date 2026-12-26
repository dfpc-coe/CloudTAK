import test from 'node:test';
import assert from 'node:assert';
import Flight from './flight.js';

const flight = new Flight();

flight.init({ takserver: true });
flight.takeoff();

test('OPTIONS: api/server - the preflight answer can be cached for 2 hours', async () => {
    const res = await flight.fetch('/api/server', {
        method: 'OPTIONS',
        headers: {
            'Origin': 'https://localhost',
            'Access-Control-Request-Method': 'GET',
            'Access-Control-Request-Headers': 'authorization',
        },
    }, { verify: false, json: false });

    assert.equal(res.status, 204);
    assert.equal(res.headers.get('access-control-allow-origin'), 'https://localhost');
    assert.equal(res.headers.get('access-control-max-age'), '7200');
});

flight.landing();

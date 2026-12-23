import test from 'node:test';
import assert from 'node:assert';
import type { Readable } from 'node:stream';
import Sinon from 'sinon';
import Flight from './flight.js';
import S3 from '../common/aws/s3.js';

const flight = new Flight();

flight.init({ takserver: true });
flight.takeoff();
flight.user();
flight.user({ username: 'user', admin: false });
flight.connection();

// A multipart body that ends before its closing boundary
const TRUNCATED = '--B\r\nContent-Disposition: form-data; name="file"; filename="a.txt"\r\nContent-Type: text/plain\r\n\r\nhello';

const routes: Array<{ method: string; url: string; admin?: boolean }> = [
    { method: 'PUT', url: '/api/attachment' },
    { method: 'PUT', url: '/api/basemap' },
    { method: 'PUT', url: '/api/import' },
    { method: 'POST', url: '/api/marti/package' },
    { method: 'POST', url: '/api/connection/1/asset', admin: true },
    { method: 'POST', url: '/api/server/tileset', admin: true },
    { method: 'POST', url: '/api/plugin/bundle', admin: true },
];

function stubS3(): string[] {
    const keys: string[] = [];

    Sinon.stub(S3, 'put').callsFake(async (key: string, body: Readable | string) => {
        if (typeof body !== 'string') {
            for await (const chunk of body) void chunk;
        }

        keys.push(key);
    });

    return keys;
}

for (const route of routes) {
    test(`${route.method}: ${route.url} - truncated multipart body returns 400`, async () => {
        const keys = stubS3();

        try {
            const res = await fetch(new URL(route.url, flight.base), {
                method: route.method,
                headers: {
                    'authorization': `Bearer ${route.admin ? flight.token.admin : flight.token.user}`,
                    'content-type': 'multipart/form-data; boundary=B',
                },
                body: TRUNCATED,
            });

            const body = await res.json() as { message: string };

            assert.equal(res.status, 400, JSON.stringify(body));
            assert.equal(body.message, 'Malformed multipart upload');
            assert.deepEqual(keys, [], 'a truncated file is never stored');

            const alive = await flight.fetch('/api/server', { method: 'GET' }, false);
            assert.equal(alive.status, 200);
        } finally {
            Sinon.restore();
        }
    });
}

test('PUT: /api/attachment - file name longer than the filesystem allows', async () => {
    const keys = stubS3();

    try {
        const name = `${'a'.repeat(300)}.txt`;

        const body = new FormData();
        body.append('file', new Blob(['hello'], { type: 'text/plain' }), name);

        const res = await flight.fetch('/api/attachment', {
            method: 'PUT',
            auth: {
                bearer: flight.token.user,
            },
            body,
        }, false);

        assert.equal(res.status, 200, JSON.stringify(res.body));
        assert.deepEqual(keys, [`attachment/${res.body.hash}/${name}`]);
    } finally {
        Sinon.restore();
    }
});

flight.landing();

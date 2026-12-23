import test from 'node:test';
import assert from 'node:assert';
import type { Readable } from 'node:stream';
import { finished } from 'node:stream/promises';
import Sinon from 'sinon';
import Flight from './flight.js';
import S3 from '../common/aws/s3.js';

const flight = new Flight();

const fatal: unknown[] = [];
process.on('uncaughtExceptionMonitor', err => fatal.push(err));
process.on('unhandledRejection', err => fatal.push(err));

flight.init({ takserver: true });
flight.takeoff();
flight.user();
flight.user({ username: 'user', admin: false });
flight.connection();

// A multipart body that ends before its closing boundary
function truncated(name: string): string {
    return `--B\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: text/plain\r\n\r\nhello`;
}

const routes: Array<{ method: string; url: string; admin?: boolean; name?: string }> = [
    { method: 'PUT', url: '/api/attachment' },
    { method: 'PUT', url: '/api/basemap' },
    { method: 'PUT', url: '/api/import' },
    { method: 'POST', url: '/api/marti/package' },
    { method: 'POST', url: '/api/connection/1/asset', admin: true },
    { method: 'POST', url: '/api/server/tileset', admin: true, name: 'a.pmtiles' },
    { method: 'POST', url: '/api/plugin/bundle', admin: true, name: 'a.tar.gz' },
];

function stubS3(): string[] {
    const keys: string[] = [];

    Sinon.stub(S3, 'put').callsFake(async (key: string, body: Readable | string) => {
        if (typeof body !== 'string') {
            await finished(body.resume());
        }

        keys.push(key);
    });

    return keys;
}

test('create an Entity to attach a file to', async () => {
    const event = await flight.fetch('/api/core/event', {
        method: 'POST',
        auth: {
            bearer: flight.token.admin,
        },
        body: {
            name: 'Structure Fire',
            type: '10031000001213000000',
            geometry: { type: 'Point', coordinates: [-105.2705, 40.015] },
            channels: [7],
        },
    }, true);

    routes.push({ method: 'POST', url: `/api/core/entity/${event.body.id}/blob`, admin: true });
});

test('truncated multipart bodies', async (t) => {
    for (const route of routes) {
        await t.test(`${route.method}: ${route.url} - returns 400`, async () => {
            await truncatedUpload(route);
        });
    }
});

async function truncatedUpload(route: typeof routes[number]): Promise<void> {
    const keys = stubS3();

    try {
        const res = await fetch(new URL(route.url, flight.base), {
            method: route.method,
            headers: {
                'authorization': `Bearer ${route.admin ? flight.token.admin : flight.token.user}`,
                'content-type': 'multipart/form-data; boundary=B',
            },
            body: truncated(route.name || 'a.txt'),
        });

        const body = await res.json() as { message: string };

        assert.equal(res.status, 400, JSON.stringify(body));
        assert.equal(body.message, 'Malformed multipart upload');
        assert.deepEqual(keys, [], 'a truncated file is never stored');

        await new Promise(resolve => setTimeout(resolve, 50));
        assert.deepEqual(fatal, [], 'nothing escapes to the process');

        const alive = await flight.fetch('/api/server', { method: 'GET', auth: { bearer: flight.token.admin } }, false);
        assert.equal(alive.status, 200);
    } finally {
        Sinon.restore();
    }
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

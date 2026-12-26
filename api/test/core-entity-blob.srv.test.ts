import test from 'node:test';
import assert from 'node:assert';
import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import Sinon from 'sinon';
import Flight from './flight.js';
import S3 from '../common/aws/s3.js';

const flight = new Flight();

flight.init({ takserver: true });
flight.takeoff();
flight.user();
flight.user({ username: 'user', admin: false });
flight.connection();

const store = new Map<string, Buffer>();
let put: Sinon.SinonStub;

const EVENT = {
    name: 'Structure Fire',
    type: '10031000001213000000',
    geometry: { type: 'Point', coordinates: [-105.2705, 40.015] },
    channels: [7],
};

let eventId: string;
let deviceId: string;
let userEventId: string;
let photoId: string;
let pageId: string;

function form(content: string, type: string, name: string): FormData {
    const body = new FormData();
    body.append('file', new Blob([content], { type }), name);
    return body;
}

test.before(() => {
    put = Sinon.stub(S3, 'put').callsFake(async (key, body) => {
        const chunks: Buffer[] = [];
        for await (const chunk of body as Readable) chunks.push(Buffer.from(chunk));
        store.set(key, Buffer.concat(chunks));
    });
    Sinon.stub(S3, 'getObject').callsFake(async (key) => {
        return { body: Readable.from([store.get(key)!]) };
    });
    Sinon.stub(S3, 'del').callsFake(async (key) => {
        store.delete(key);
    });
});

test.after(() => Sinon.restore());

test('create Entities', async () => {
    const event = await flight.fetch('/api/core/event', {
        method: 'POST', auth: { bearer: flight.token.admin }, body: EVENT,
    }, true);
    eventId = event.body.id;

    const device = await flight.fetch('/api/core/device', {
        method: 'POST', auth: { bearer: flight.token.admin }, body: { name: 'Drone', type: EVENT.type, channels: [7] },
    }, true);
    deviceId = device.body.id;

    const userEvent = await flight.fetch('/api/core/event', {
        method: 'POST', auth: { bearer: flight.token.user }, body: EVENT,
    }, true);
    userEventId = userEvent.body.id;
});

test('POST: blob - stores the content on S3 and metadata in the database', async () => {
    const res = await flight.fetch(`/api/core/entity/${eventId}/blob`, {
        method: 'POST', auth: { bearer: flight.token.admin }, body: form('fake-png', 'image/png', 'scene.png'),
    }, true);

    photoId = res.body.id;

    assert.equal(res.body.name, 'scene.png');
    assert.equal(res.body.mime, 'image/png');
    assert.equal(res.body.size, 8);
    assert.equal(res.body.hash, createHash('sha256').update('fake-png').digest('hex'));
    assert.equal(res.body.username, 'admin@example.com');
    assert.equal(res.body.connection, null);
    assert.equal(res.body.layer, null);

    assert.equal(store.get(`blob/${photoId}`)?.toString(), 'fake-png');
});

test('POST: blob - Device', async () => {
    const res = await flight.fetch(`/api/core/entity/${deviceId}/blob`, {
        method: 'POST', auth: { bearer: flight.token.admin }, body: form('manual', 'application/pdf', 'manual.pdf'),
    }, true);

    assert.equal(res.body.name, 'manual.pdf');
});

test('POST: blob - rejects requests without a file', async () => {
    const json = await flight.fetch(`/api/core/entity/${eventId}/blob`, {
        method: 'POST', auth: { bearer: flight.token.admin }, body: { foo: 'bar' },
    }, false);
    assert.equal(json.status, 400);
    assert.equal(json.body.message, 'Unsupported Content-Type');

    const body = new FormData();
    body.append('foo', 'bar');
    const empty = await flight.fetch(`/api/core/entity/${eventId}/blob`, {
        method: 'POST', auth: { bearer: flight.token.admin }, body,
    }, false);
    assert.equal(empty.status, 400);
    assert.equal(empty.body.message, 'No file uploaded');
});

test('POST: blob - a failed store leaves no Blob behind', async () => {
    put.onCall(put.callCount).rejects(new Error('S3 Down'));

    const res = await flight.fetch(`/api/core/entity/${eventId}/blob`, {
        method: 'POST', auth: { bearer: flight.token.admin }, body: form('x'.repeat(500_000), 'image/png', 'lost.png'),
    }, false);
    assert.equal(res.status, 500);

    const list = await flight.fetch(`/api/core/entity/${eventId}/blob`, {
        method: 'GET', auth: { bearer: flight.token.admin },
    }, true);
    assert.equal(list.body.total, 1);
});

test('GET: blob - list is scoped to the Entity', async () => {
    const list = await flight.fetch(`/api/core/entity/${eventId}/blob?filter=scene`, {
        method: 'GET', auth: { bearer: flight.token.admin },
    }, true);
    assert.deepEqual(list.body.items.map((b: { id: string }) => b.id), [photoId]);

    const other = await flight.fetch(`/api/core/entity/${deviceId}/blob/${photoId}`, {
        method: 'GET', auth: { bearer: flight.token.admin },
    }, false);
    assert.equal(other.status, 404);

    const raw = await flight.fetch(`/api/core/entity/${deviceId}/blob/${photoId}/raw`, {
        method: 'GET', auth: { bearer: flight.token.admin },
    }, false);
    assert.equal(raw.status, 404);
});

test('GET: blob raw - only images render inline', async () => {
    const image = await fetch(new URL(`/api/core/entity/${eventId}/blob/${photoId}/raw?token=${flight.token.admin}`, flight.base));
    assert.equal(image.status, 200);
    assert.equal(image.headers.get('content-type'), 'image/png');
    assert.equal(image.headers.get('content-disposition'), null);
    assert.equal(image.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(await image.text(), 'fake-png');

    const page = await flight.fetch(`/api/core/entity/${eventId}/blob`, {
        method: 'POST', auth: { bearer: flight.token.admin }, body: form('<script>alert(1)</script>', 'text/html', 'page.html'),
    }, true);
    pageId = page.body.id;

    const html = await fetch(new URL(`/api/core/entity/${eventId}/blob/${pageId}/raw?token=${flight.token.admin}`, flight.base));
    assert.equal(html.headers.get('content-disposition'), 'attachment; filename=page.html');
    assert.equal(html.headers.get('content-type'), 'application/octet-stream');
    await html.text();

    const script = await flight.fetch(`/api/core/entity/${eventId}/blob`, {
        method: 'POST', auth: { bearer: flight.token.admin }, body: form('alert(1)', 'text/javascript', 'style.js'),
    }, true);

    const js = await fetch(new URL(`/api/core/entity/${eventId}/blob/${script.body.id}/raw?token=${flight.token.admin}`, flight.base));
    assert.equal(js.headers.get('content-disposition'), 'attachment; filename=style.js');
    assert.equal(js.headers.get('content-type'), 'application/octet-stream');
    assert.equal(js.headers.get('x-content-type-options'), 'nosniff');
    await js.text();

    await flight.fetch(`/api/core/entity/${eventId}/blob/${script.body.id}`, {
        method: 'DELETE', auth: { bearer: flight.token.admin },
    }, true);
});

test('PATCH: blob', async () => {
    const res = await flight.fetch(`/api/core/entity/${eventId}/blob/${photoId}`, {
        method: 'PATCH',
        auth: { bearer: flight.token.admin },
        body: {
            remarks: 'North side',
            captured: '2026-12-16T12:00:00Z',
            geometry: { type: 'Point', coordinates: [-105.1, 40.1] },
            metadata: { camera: 'M30T' },
        },
    }, true);

    assert.equal(res.body.remarks, 'North side');
    assert.ok(res.body.captured.startsWith('2026-12-16'));
    assert.deepEqual(res.body.geometry, { type: 'Point', coordinates: [-105.1, 40.1] });
    assert.deepEqual(res.body.metadata, { camera: 'M30T' });

    const cleared = await flight.fetch(`/api/core/entity/${eventId}/blob/${photoId}`, {
        method: 'PATCH', auth: { bearer: flight.token.admin }, body: { captured: null, geometry: null },
    }, true);
    assert.equal(cleared.body.captured, null);
    assert.equal(cleared.body.geometry, null);
});

test('blob - follows the access rules of the Entity', async () => {
    const hidden = await flight.fetch('/api/core/event', {
        method: 'POST', auth: { bearer: flight.token.admin }, body: EVENT,
    }, true);
    const secret = await flight.fetch(`/api/core/entity/${hidden.body.id}/blob`, {
        method: 'POST', auth: { bearer: flight.token.admin }, body: form('secret', 'image/png', 'secret.png'),
    }, true);

    await flight.config!.pg.execute(`DELETE FROM core_entity_channel WHERE entity = '${hidden.body.id}'`);

    for (const path of ['', `/${secret.body.id}`, `/${secret.body.id}/raw`]) {
        const res = await flight.fetch(`/api/core/entity/${hidden.body.id}/blob${path}`, {
            method: 'GET', auth: { bearer: flight.token.user },
        }, false);
        assert.equal(res.status, 403, path);
    }

    const upload = await flight.fetch(`/api/core/entity/${hidden.body.id}/blob`, {
        method: 'POST', auth: { bearer: flight.token.user }, body: form('x', 'image/png', 'x.png'),
    }, false);
    assert.equal(upload.status, 403);
});

test('DELETE: blob - uploader or Entity creator only', async () => {
    const denied = await flight.fetch(`/api/core/entity/${eventId}/blob/${photoId}`, {
        method: 'DELETE', auth: { bearer: flight.token.user },
    }, false);
    assert.equal(denied.status, 403);

    const posted = await flight.fetch(`/api/core/entity/${userEventId}/blob`, {
        method: 'POST', auth: { bearer: flight.token.admin }, body: form('x', 'image/png', 'x.png'),
    }, true);
    await flight.fetch(`/api/core/entity/${userEventId}/blob/${posted.body.id}`, {
        method: 'DELETE', auth: { bearer: flight.token.user },
    }, true);
    assert.ok(!store.has(`blob/${posted.body.id}`));
});

test('DELETE: blob - content is kept until the last link is removed', async () => {
    await flight.config!.pg.execute(`INSERT INTO core_entity_blob (entity, blob) VALUES ('${deviceId}', '${photoId}')`);

    await flight.fetch(`/api/core/entity/${eventId}/blob/${photoId}`, {
        method: 'DELETE', auth: { bearer: flight.token.admin },
    }, true);
    assert.ok(store.has(`blob/${photoId}`));

    await flight.fetch(`/api/core/entity/${deviceId}/blob/${photoId}`, {
        method: 'DELETE', auth: { bearer: flight.token.admin },
    }, true);
    assert.ok(!store.has(`blob/${photoId}`));
});

test('retention: blob - removes Blobs of deleted Entities', async () => {
    await flight.fetch(`/api/core/event/${eventId}`, {
        method: 'DELETE', auth: { bearer: flight.token.admin },
    }, true);
    assert.ok(store.has(`blob/${pageId}`));

    const res = await flight.fetch('/api/retention', {
        method: 'POST', auth: { bearer: flight.token.admin }, body: { action: 'blob' },
    }, true);

    assert.equal(res.body.deleted, 1);
    assert.ok(!store.has(`blob/${pageId}`));
});

flight.landing();

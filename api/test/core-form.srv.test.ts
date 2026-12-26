import test from 'node:test';
import assert from 'node:assert';
import Flight from './flight.js';
import type { IncomingMessage, ServerResponse } from 'node:http';

const flight = new Flight();

flight.init({ takserver: true });
flight.takeoff();
flight.user();
flight.user({ username: 'user', admin: false });

let formId: string;
let userFormId: string;

test('GET: api/core/form - empty', async () => {
    try {
        const res = await flight.fetch('/api/core/form', {
            method: 'GET',
            auth: {
                bearer: flight.token.admin,
            },
        }, true);

        assert.deepEqual(res.body, {
            total: 0,
            items: [],
        });
    } catch (err) {
        assert.ifError(err);
    }
});

test('POST: api/core/form', async () => {
    try {
        const res = await flight.fetch('/api/core/form', {
            method: 'POST',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                name: 'Damage Assessment',
                description: 'Structure damage assessment form',
                schema: {
                    type: 'object',
                    required: ['severity'],
                    properties: {
                        severity: {
                            type: 'string',
                            enum: ['Minor', 'Major', 'Destroyed'],
                        },
                        notes: {
                            type: 'string',
                        },
                    },
                },
                channels: [7, 42],
            },
        }, true);

        assert.ok(res.body.id, 'has id');
        formId = res.body.id;
        assert.ok(res.body.created, 'has created');
        assert.ok(res.body.updated, 'has updated');
        delete res.body.id;
        delete res.body.created;
        delete res.body.updated;

        assert.deepEqual(res.body, {
            username: 'admin@example.com',
            name: 'Damage Assessment',
            description: 'Structure damage assessment form',
            schema: {
                type: 'object',
                required: ['severity'],
                properties: {
                    severity: {
                        type: 'string',
                        enum: ['Minor', 'Major', 'Destroyed'],
                    },
                    notes: {
                        type: 'string',
                    },
                },
            },
            channels: [7, 42],
        });
    } catch (err) {
        assert.ifError(err);
    }
});

test('GET: api/core/form/:form', async () => {
    try {
        const res = await flight.fetch(`/api/core/form/${formId}`, {
            method: 'GET',
            auth: {
                bearer: flight.token.admin,
            },
        }, true);

        assert.equal(res.body.id, formId);
        assert.equal(res.body.name, 'Damage Assessment');
        assert.deepEqual(res.body.channels, [7, 42]);
    } catch (err) {
        assert.ifError(err);
    }
});

test('GET: api/core/form - filter by shared channel', async () => {
    try {
        const res = await flight.fetch('/api/core/form?channel=7', {
            method: 'GET',
            auth: {
                bearer: flight.token.admin,
            },
        }, true);

        assert.equal(res.body.total, 1);
        assert.equal(res.body.items[0].id, formId);
    } catch (err) {
        assert.ifError(err);
    }
});

test('GET: api/core/form - filter by any of several channels', async () => {
    try {
        const res = await flight.fetch('/api/core/form?channel=13&channel=7', {
            method: 'GET',
            auth: {
                bearer: flight.token.admin,
            },
        }, true);

        assert.equal(res.body.total, 1);
        assert.equal(res.body.items[0].id, formId);
    } catch (err) {
        assert.ifError(err);
    }
});

test('GET: api/core/form - filter by unshared channel', async () => {
    try {
        const res = await flight.fetch('/api/core/form?channel=13', {
            method: 'GET',
            auth: {
                bearer: flight.token.admin,
            },
        }, true);

        assert.deepEqual(res.body, {
            total: 0,
            items: [],
        });
    } catch (err) {
        assert.ifError(err);
    }
});

test('GET: api/core/form - hidden from user without channel access', async () => {
    try {
        const res = await flight.fetch('/api/core/form', {
            method: 'GET',
            auth: {
                bearer: flight.token.user,
            },
        }, true);

        assert.deepEqual(res.body, {
            total: 0,
            items: [],
        });
    } catch (err) {
        assert.ifError(err);
    }
});

test('GET: api/core/form/:form - 403 for user without channel access', async () => {
    try {
        const res = await flight.fetch(`/api/core/form/${formId}`, {
            method: 'GET',
            auth: {
                bearer: flight.token.user,
            },
        }, false);

        assert.equal(res.status, 403);
    } catch (err) {
        assert.ifError(err);
    }
});

test('POST: api/core/form - author sees their own Form', async () => {
    try {
        const res = await flight.fetch('/api/core/form', {
            method: 'POST',
            auth: {
                bearer: flight.token.user,
            },
            body: {
                name: 'Personal Checklist',
                schema: { type: 'object' },
            },
        }, true);

        userFormId = res.body.id;
        assert.equal(res.body.username, 'user@example.com');
        assert.equal(res.body.description, '', 'description defaults to an empty string');
        assert.deepEqual(res.body.channels, []);

        const list = await flight.fetch('/api/core/form', {
            method: 'GET',
            auth: {
                bearer: flight.token.user,
            },
        }, true);

        assert.equal(list.body.total, 1);
        assert.equal(list.body.items[0].id, userFormId);
    } catch (err) {
        assert.ifError(err);
    }
});

test('PATCH: api/core/form/:form - 403 for non-author', async () => {
    try {
        const res = await flight.fetch(`/api/core/form/${formId}`, {
            method: 'PATCH',
            auth: {
                bearer: flight.token.user,
            },
            body: {
                name: 'Sneaky Edit',
            },
        }, false);

        assert.equal(res.status, 403);
    } catch (err) {
        assert.ifError(err);
    }
});

test('PATCH: api/core/form/:form', async () => {
    try {
        const res = await flight.fetch(`/api/core/form/${formId}`, {
            method: 'PATCH',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                name: 'Damage Assessment v2',
                schema: {
                    type: 'object',
                    properties: {
                        severity: { type: 'string' },
                    },
                },
            },
        }, true);

        assert.equal(res.body.name, 'Damage Assessment v2');
        assert.deepEqual(res.body.schema, {
            type: 'object',
            properties: {
                severity: { type: 'string' },
            },
        }, 'schema object is replaced, not merged');
        assert.deepEqual(res.body.channels, [7, 42], 'sharing is preserved');
    } catch (err) {
        assert.ifError(err);
    }
});

test('PATCH: api/core/form/:form - replace channels', async () => {
    try {
        const res = await flight.fetch(`/api/core/form/${formId}`, {
            method: 'PATCH',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                channels: [1],
            },
        }, true);

        assert.deepEqual(res.body.channels, [1]);
    } catch (err) {
        assert.ifError(err);
    }
});

test('PATCH: api/core/form/:form - clear channels', async () => {
    try {
        const res = await flight.fetch(`/api/core/form/${formId}`, {
            method: 'PATCH',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                channels: [],
            },
        }, true);

        assert.deepEqual(res.body.channels, []);
    } catch (err) {
        assert.ifError(err);
    }
});

test('DELETE: api/core/form/:form - 403 for non-author', async () => {
    try {
        const res = await flight.fetch(`/api/core/form/${formId}`, {
            method: 'DELETE',
            auth: {
                bearer: flight.token.user,
            },
        }, false);

        assert.equal(res.status, 403);
    } catch (err) {
        assert.ifError(err);
    }
});

test('DELETE: api/core/form/:form', async () => {
    try {
        const res = await flight.fetch(`/api/core/form/${formId}`, {
            method: 'DELETE',
            auth: {
                bearer: flight.token.admin,
            },
        }, true);

        assert.deepEqual(res.body, {
            status: 200,
            message: 'Core Form Deleted',
        });

        const get = await flight.fetch(`/api/core/form/${formId}`, {
            method: 'GET',
            auth: {
                bearer: flight.token.admin,
            },
        }, false);

        assert.equal(get.status, 404);
    } catch (err) {
        assert.ifError(err);
    }
});

/** Report one channel to every certificate, active, with the given directions */
function memberOf(directions: string[], bitpos = 7, name = 'SAR') {
    return async (request: IncomingMessage, response: ServerResponse): Promise<boolean> => {
        if (request.method !== 'GET' || request.url !== '/Marti/api/groups/all?useCache=true') return false;

        response.setHeader('Content-Type', 'application/json');
        response.write(JSON.stringify({
            version: '3',
            type: 'com.bbn.marti.remote.groups.Group',
            data: directions.map(direction => ({ name, direction, created: '2026-01-01', type: 'SYSTEM', bitpos, active: true })),
        }));
        response.end();
        return true;
    };
}

test('POST & PATCH: api/core/form - sharing takes a Channel the user can send to', async () => {
    const readOnly = memberOf(['OUT']);
    const both = memberOf(['IN', 'OUT']);

    try {
        flight.tak.mockMarti.unshift(readOnly);
        await flight.refreshChannels('user@example.com');

        for (const channels of [[7], [99]]) {
            const res = await flight.fetch('/api/core/form', {
                method: 'POST',
                auth: { bearer: flight.token.user },
                body: { name: 'Not Shareable', schema: { type: 'object' }, channels },
            }, false);

            assert.equal(res.status, 400);
            assert.equal(res.body.message, `channels contains Channels that do not exist or that you are not able to send to: ${channels[0]}`);
        }

        const patch = await flight.fetch(`/api/core/form/${userFormId}`, {
            method: 'PATCH',
            auth: { bearer: flight.token.user },
            body: { channels: [7] },
        }, false);
        assert.equal(patch.status, 400);

        flight.tak.mockMarti.splice(flight.tak.mockMarti.indexOf(readOnly), 1, both);
        await flight.refreshChannels('user@example.com');

        const shared = await flight.fetch(`/api/core/form/${userFormId}`, {
            method: 'PATCH',
            auth: { bearer: flight.token.user },
            body: { channels: [7] },
        }, true);
        assert.deepEqual(shared.body.channels, [7]);

        // Channels already on the Form are kept without being checked again
        flight.tak.mockMarti.splice(flight.tak.mockMarti.indexOf(both), 1, readOnly);
        await flight.refreshChannels('user@example.com');

        const kept = await flight.fetch(`/api/core/form/${userFormId}`, {
            method: 'PATCH',
            auth: { bearer: flight.token.user },
            body: { channels: [7] },
        }, true);
        assert.deepEqual(kept.body.channels, [7]);

        await flight.fetch(`/api/core/form/${userFormId}`, {
            method: 'PATCH',
            auth: { bearer: flight.token.user },
            body: { channels: [] },
        }, true);
    } catch (err) {
        assert.ifError(err);
    } finally {
        for (const mock of [readOnly, both]) {
            const index = flight.tak.mockMarti.indexOf(mock);
            if (index !== -1) flight.tak.mockMarti.splice(index, 1);
        }
        await flight.refreshChannels('user@example.com');
    }
});

flight.landing();

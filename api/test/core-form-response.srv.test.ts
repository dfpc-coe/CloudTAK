import test from 'node:test';
import assert from 'node:assert';
import type { IncomingMessage, ServerResponse } from 'node:http';
import Flight from './flight.js';

const flight = new Flight();

flight.init({ takserver: true });
flight.takeoff();
flight.user();
flight.user({ username: 'user', admin: false });

let formId: string;
let secondFormId: string;
let eventId: string;
let responseId: string;
let linkedResponseId: string;

test('POST: api/core/form - 400 for invalid schema', async () => {
    try {
        const res = await flight.fetch('/api/core/form', {
            method: 'POST',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                name: 'Broken Form',
                schema: {
                    type: 123,
                },
            },
        }, false);

        assert.equal(res.status, 400);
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
                schema: {
                    type: 'object',
                    required: ['severity'],
                    additionalProperties: false,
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
            },
        }, true);

        formId = res.body.id;

        const second = await flight.fetch('/api/core/form', {
            method: 'POST',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                name: 'Second Form',
                schema: { type: 'object' },
            },
        }, true);

        secondFormId = second.body.id;
    } catch (err) {
        assert.ifError(err);
    }
});

test('POST: api/core/form - 400 for $async schema', async () => {
    try {
        const res = await flight.fetch('/api/core/form', {
            method: 'POST',
            auth: {
                bearer: flight.token.user,
            },
            body: {
                name: 'Async Form',
                schema: {
                    $async: true,
                    type: 'object',
                    required: ['a'],
                },
            },
        }, false);

        assert.equal(res.status, 400);
    } catch (err) {
        assert.ifError(err);
    }
});

test('POST: api/core/form/:form/response - 400 for stored $async schema', async () => {
    try {
        if (!flight.config) throw new Error('Flight config not initialized');

        const form = await flight.config.models.CoreForm.generate({
            name: 'Stored Async Form',
            username: 'user@example.com',
            schema: {
                $async: true,
                type: 'object',
                required: ['a'],
            },
        });

        const res = await flight.fetch(`/api/core/form/${form.id}/response`, {
            method: 'POST',
            auth: {
                bearer: flight.token.user,
            },
            body: {
                response: {},
            },
        }, false);

        assert.equal(res.status, 400);

        const alive = await flight.fetch('/api', {
            method: 'GET',
        }, false);

        assert.equal(alive.status, 200);
    } catch (err) {
        assert.ifError(err);
    }
});

test('POST: api/core/form - 400 for unsupported schema pattern', async () => {
    try {
        const res = await flight.fetch('/api/core/form', {
            method: 'POST',
            auth: {
                bearer: flight.token.user,
            },
            body: {
                name: 'Backreference Form',
                schema: {
                    type: 'object',
                    properties: {
                        a: {
                            type: 'string',
                            pattern: '^(a)\\1$',
                        },
                    },
                },
            },
        }, false);

        assert.equal(res.status, 400);
    } catch (err) {
        assert.ifError(err);
    }
});

test('POST: api/core/form/:form/response - backtracking schema pattern answers promptly', { timeout: 5000 }, async () => {
    try {
        const form = await flight.fetch('/api/core/form', {
            method: 'POST',
            auth: {
                bearer: flight.token.user,
            },
            body: {
                name: 'Slow Pattern Form',
                schema: {
                    type: 'object',
                    properties: {
                        a: {
                            type: 'string',
                            pattern: '^(a+)+$',
                        },
                    },
                },
            },
        }, true);

        const res = await flight.fetch(`/api/core/form/${form.body.id}/response`, {
            method: 'POST',
            auth: {
                bearer: flight.token.user,
            },
            body: {
                response: {
                    a: `${'a'.repeat(40)}!`,
                },
            },
        }, false);

        assert.equal(res.status, 400);

        const matching = await flight.fetch(`/api/core/form/${form.body.id}/response`, {
            method: 'POST',
            auth: {
                bearer: flight.token.user,
            },
            body: {
                response: {
                    a: 'aaaa',
                },
            },
        }, true);

        assert.ok(matching.body.id, 'matching value is still accepted');
    } catch (err) {
        assert.ifError(err);
    }
});

test('POST: api/core/form/:form/response - each schema pattern is applied to its own property', async () => {
    try {
        const form = await flight.fetch('/api/core/form', {
            method: 'POST',
            auth: {
                bearer: flight.token.user,
            },
            body: {
                name: 'Two Pattern Form',
                schema: {
                    type: 'object',
                    properties: {
                        letters: {
                            type: 'string',
                            pattern: '^[a-z]+$',
                        },
                        digits: {
                            type: 'string',
                            pattern: '^[0-9]+$',
                        },
                    },
                },
            },
        }, true);

        const valid = await flight.fetch(`/api/core/form/${form.body.id}/response`, {
            method: 'POST',
            auth: {
                bearer: flight.token.user,
            },
            body: {
                response: {
                    letters: 'abc',
                    digits: '123',
                },
            },
        }, false);

        assert.equal(valid.status, 200);

        const invalid = await flight.fetch(`/api/core/form/${form.body.id}/response`, {
            method: 'POST',
            auth: {
                bearer: flight.token.user,
            },
            body: {
                response: {
                    letters: 'abc',
                    digits: 'abc',
                },
            },
        }, false);

        assert.equal(invalid.status, 400);
    } catch (err) {
        assert.ifError(err);
    }
});

test('GET: api/core/form/:form/response - empty', async () => {
    try {
        const res = await flight.fetch(`/api/core/form/${formId}/response`, {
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

test('POST: api/core/form/:form/response', async () => {
    try {
        const res = await flight.fetch(`/api/core/form/${formId}/response`, {
            method: 'POST',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                response: {
                    severity: 'Major',
                    notes: 'Roof collapse on the east wing',
                },
            },
        }, true);

        assert.ok(res.body.id, 'has id');
        responseId = res.body.id;
        assert.ok(res.body.created, 'has created');
        assert.ok(res.body.updated, 'has updated');
        delete res.body.id;
        delete res.body.created;
        delete res.body.updated;

        assert.deepEqual(res.body, {
            form: formId,
            username: 'admin@example.com',
            response: {
                severity: 'Major',
                notes: 'Roof collapse on the east wing',
            },
            events: [],
        });
    } catch (err) {
        assert.ifError(err);
    }
});

test('POST: api/core/form/:form/response - 400 for missing required field', async () => {
    try {
        const res = await flight.fetch(`/api/core/form/${formId}/response`, {
            method: 'POST',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                response: {
                    notes: 'No severity given',
                },
            },
        }, false);

        assert.equal(res.status, 400);
    } catch (err) {
        assert.ifError(err);
    }
});

test('POST: api/core/form/:form/response - 400 for invalid enum value', async () => {
    try {
        const res = await flight.fetch(`/api/core/form/${formId}/response`, {
            method: 'POST',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                response: {
                    severity: 'Catastrophic',
                },
            },
        }, false);

        assert.equal(res.status, 400);
    } catch (err) {
        assert.ifError(err);
    }
});

test('POST: api/core/form/:form/response - linked to an Event', async () => {
    try {
        const event = await flight.fetch('/api/core/event', {
            method: 'POST',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                name: 'Structure Fire',
                type: '10031000001213000000',
                geometry: {
                    type: 'Point',
                    coordinates: [-105.2705, 40.015],
                },
                channels: [7],
            },
        }, true);

        eventId = event.body.id;

        const res = await flight.fetch(`/api/core/form/${formId}/response`, {
            method: 'POST',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                response: {
                    severity: 'Destroyed',
                },
                events: [eventId],
            },
        }, true);

        linkedResponseId = res.body.id;
        assert.deepEqual(res.body.events, [eventId]);
    } catch (err) {
        assert.ifError(err);
    }
});

test('POST: api/core/form/:form/response - 404 for nonexistent event', async () => {
    try {
        const res = await flight.fetch(`/api/core/form/${formId}/response`, {
            method: 'POST',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                response: {
                    severity: 'Minor',
                },
                events: ['00000000-0000-0000-0000-000000000000'],
            },
        }, false);

        assert.equal(res.status, 404);
    } catch (err) {
        assert.ifError(err);
    }
});

test('GET: api/core/form/:form/response - filter by event', async () => {
    try {
        const res = await flight.fetch(`/api/core/form/${formId}/response`, {
            method: 'GET',
            auth: {
                bearer: flight.token.admin,
            },
        }, true);

        assert.equal(res.body.total, 2);

        const filtered = await flight.fetch(`/api/core/form/${formId}/response?event=${eventId}`, {
            method: 'GET',
            auth: {
                bearer: flight.token.admin,
            },
        }, true);

        assert.equal(filtered.body.total, 1);
        assert.equal(filtered.body.items[0].id, linkedResponseId);
    } catch (err) {
        assert.ifError(err);
    }
});

test('GET: api/core/form/:form/response/:response', async () => {
    try {
        const res = await flight.fetch(`/api/core/form/${formId}/response/${responseId}`, {
            method: 'GET',
            auth: {
                bearer: flight.token.admin,
            },
        }, true);

        assert.equal(res.body.id, responseId);
        assert.equal(res.body.form, formId);
    } catch (err) {
        assert.ifError(err);
    }
});

test('GET: api/core/form/:form/response/:response - 404 for Response of another Form', async () => {
    try {
        const res = await flight.fetch(`/api/core/form/${secondFormId}/response/${responseId}`, {
            method: 'GET',
            auth: {
                bearer: flight.token.admin,
            },
        }, false);

        assert.equal(res.status, 404);
    } catch (err) {
        assert.ifError(err);
    }
});

test('GET: api/core/form/:form/response - 403 for user without Form access', async () => {
    try {
        const res = await flight.fetch(`/api/core/form/${formId}/response`, {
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

test('POST: api/core/form/:form/response - 403 for user without Form access', async () => {
    try {
        const res = await flight.fetch(`/api/core/form/${formId}/response`, {
            method: 'POST',
            auth: {
                bearer: flight.token.user,
            },
            body: {
                response: {
                    severity: 'Minor',
                },
            },
        }, false);

        assert.equal(res.status, 403);
    } catch (err) {
        assert.ifError(err);
    }
});

test('PATCH: api/core/form/:form/response/:response', async () => {
    try {
        const res = await flight.fetch(`/api/core/form/${formId}/response/${responseId}`, {
            method: 'PATCH',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                response: {
                    severity: 'Minor',
                },
            },
        }, true);

        assert.deepEqual(res.body.response, {
            severity: 'Minor',
        }, 'response data is replaced, not merged');
    } catch (err) {
        assert.ifError(err);
    }
});

test('PATCH: api/core/form/:form/response/:response - 400 for invalid data', async () => {
    try {
        const res = await flight.fetch(`/api/core/form/${formId}/response/${responseId}`, {
            method: 'PATCH',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                response: {
                    severity: 'Minor',
                    unexpected: true,
                },
            },
        }, false);

        assert.equal(res.status, 400);
    } catch (err) {
        assert.ifError(err);
    }
});

test('PATCH: api/core/form/:form/response/:response - replace events', async () => {
    try {
        const res = await flight.fetch(`/api/core/form/${formId}/response/${responseId}`, {
            method: 'PATCH',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                events: [eventId],
            },
        }, true);

        assert.deepEqual(res.body.events, [eventId]);

        const cleared = await flight.fetch(`/api/core/form/${formId}/response/${responseId}`, {
            method: 'PATCH',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                events: [],
            },
        }, true);

        assert.deepEqual(cleared.body.events, []);
    } catch (err) {
        assert.ifError(err);
    }
});

test('DELETE: api/core/event/:event - linked Response survives Event delete', async () => {
    try {
        await flight.fetch(`/api/core/event/${eventId}`, {
            method: 'DELETE',
            auth: {
                bearer: flight.token.admin,
            },
        }, true);

        const res = await flight.fetch(`/api/core/form/${formId}/response/${linkedResponseId}`, {
            method: 'GET',
            auth: {
                bearer: flight.token.admin,
            },
        }, true);

        assert.deepEqual(res.body.events, [], 'link removed by cascade');
    } catch (err) {
        assert.ifError(err);
    }
});

test('DELETE: api/core/form/:form/response/:response - 403 for user without Form access', async () => {
    try {
        const res = await flight.fetch(`/api/core/form/${formId}/response/${responseId}`, {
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

test('DELETE: api/core/form/:form/response/:response', async () => {
    try {
        const res = await flight.fetch(`/api/core/form/${formId}/response/${responseId}`, {
            method: 'DELETE',
            auth: {
                bearer: flight.token.admin,
            },
        }, true);

        assert.deepEqual(res.body, {
            status: 200,
            message: 'Form Response Deleted',
        });

        const get = await flight.fetch(`/api/core/form/${formId}/response/${responseId}`, {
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

test('DELETE: api/core/form/:form - Responses removed with the Form', async () => {
    try {
        await flight.fetch(`/api/core/form/${formId}`, {
            method: 'DELETE',
            auth: {
                bearer: flight.token.admin,
            },
        }, true);

        const res = await flight.fetch(`/api/core/form/${formId}/response/${linkedResponseId}`, {
            method: 'GET',
            auth: {
                bearer: flight.token.admin,
            },
        }, false);

        assert.equal(res.status, 404);
    } catch (err) {
        assert.ifError(err);
    }
});

let linkedEventId: string;

test('GET: api/core/event/:event/response - linked Responses with embedded Form', async () => {
    try {
        const form = await flight.fetch('/api/core/form', {
            method: 'POST',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                name: 'After Action Review',
                schema: { type: 'object' },
            },
        }, true);

        const event = await flight.fetch('/api/core/event', {
            method: 'POST',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                name: 'Flood Response',
                type: '10031000001213000000',
                geometry: {
                    type: 'Point',
                    coordinates: [-105.2705, 40.015],
                },
                channels: [7],
            },
        }, true);

        linkedEventId = event.body.id;

        const linked = await flight.fetch(`/api/core/form/${form.body.id}/response`, {
            method: 'POST',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                response: { status: 'complete' },
                events: [linkedEventId],
            },
        }, true);

        // A Response not linked to the Event must not appear
        await flight.fetch(`/api/core/form/${form.body.id}/response`, {
            method: 'POST',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                response: { status: 'unlinked' },
            },
        }, true);

        const res = await flight.fetch(`/api/core/event/${linkedEventId}/response`, {
            method: 'GET',
            auth: {
                bearer: flight.token.admin,
            },
        }, true);

        assert.equal(res.body.total, 1);
        assert.equal(res.body.items[0].id, linked.body.id);
        assert.equal(res.body.items[0].username, 'admin@example.com');
        assert.deepEqual(res.body.items[0].response, { status: 'complete' });
        assert.equal(res.body.items[0].form.id, form.body.id);
        assert.equal(res.body.items[0].form.name, 'After Action Review');
    } catch (err) {
        assert.ifError(err);
    }
});

test('GET: api/core/event/:event/response - 403 for user without Event access', async () => {
    try {
        const res = await flight.fetch(`/api/core/event/${linkedEventId}/response`, {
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

test('POST: api/core/form/:form/response - 403 for linking an Event without access', async () => {
    try {
        const form = await flight.fetch('/api/core/form', {
            method: 'POST',
            auth: {
                bearer: flight.token.user,
            },
            body: {
                name: 'User Authored Form',
                schema: { type: 'object' },
            },
        }, true);

        const res = await flight.fetch(`/api/core/form/${form.body.id}/response`, {
            method: 'POST',
            auth: {
                bearer: flight.token.user,
            },
            body: {
                response: {},
                events: [linkedEventId],
            },
        }, false);

        assert.equal(res.status, 403);
    } catch (err) {
        assert.ifError(err);
    }
});

test('PATCH: api/core/form/:form/response/:response - 403 for linking an Event without access', async () => {
    try {
        const form = await flight.fetch('/api/core/form', {
            method: 'POST',
            auth: {
                bearer: flight.token.user,
            },
            body: {
                name: 'User Authored Patch Form',
                schema: { type: 'object' },
            },
        }, true);

        const created = await flight.fetch(`/api/core/form/${form.body.id}/response`, {
            method: 'POST',
            auth: {
                bearer: flight.token.user,
            },
            body: {
                response: {},
            },
        }, true);

        const res = await flight.fetch(`/api/core/form/${form.body.id}/response/${created.body.id}`, {
            method: 'PATCH',
            auth: {
                bearer: flight.token.user,
            },
            body: {
                events: [linkedEventId],
            },
        }, false);

        assert.equal(res.status, 403);
    } catch (err) {
        assert.ifError(err);
    }
});

/** Report the given channels to every certificate, active, with the given directions */
function memberOf(directions: string[], channels: number[] = [7]) {
    return async (request: IncomingMessage, response: ServerResponse): Promise<boolean> => {
        if (request.method !== 'GET' || request.url !== '/Marti/api/groups/all?useCache=true') return false;

        response.setHeader('Content-Type', 'application/json');
        response.write(JSON.stringify({
            version: '3',
            type: 'com.bbn.marti.remote.groups.Group',
            data: channels.flatMap(bitpos => directions.map(direction => ({ name: `Channel ${bitpos}`, direction, created: '2026-01-01', type: 'SYSTEM', bitpos, active: true }))),
        }));
        response.end();
        return true;
    };
}

let sharedFormId: string;
let privateFormId: string;

test('Response - a read-only member cannot add a Response to an Event', async () => {
    const readOnly = memberOf(['OUT']);

    try {
        const form = await flight.fetch('/api/core/form', {
            method: 'POST',
            auth: { bearer: flight.token.admin },
            body: { name: 'Channel Form', schema: { type: 'object' }, channels: [7] },
        }, true);
        sharedFormId = form.body.id;

        flight.tak.mockMarti.unshift(readOnly);
        await flight.refreshChannels('user@example.com');

        const unlinked = await flight.fetch(`/api/core/form/${sharedFormId}/response`, {
            method: 'POST',
            auth: { bearer: flight.token.user },
            body: { response: {} },
        }, true);

        const res = await flight.fetch(`/api/core/form/${sharedFormId}/response`, {
            method: 'POST',
            auth: { bearer: flight.token.user },
            body: { response: {}, events: [linkedEventId] },
        }, false);
        assert.equal(res.status, 403);
        assert.equal(res.body.message, 'You have read-only access to the Channels this Event is shared with');

        const patch = await flight.fetch(`/api/core/form/${sharedFormId}/response/${unlinked.body.id}`, {
            method: 'PATCH',
            auth: { bearer: flight.token.user },
            body: { events: [linkedEventId] },
        }, false);
        assert.equal(patch.status, 403);
        assert.equal(patch.body.message, 'You have read-only access to the Channels this Event is shared with');
    } catch (err) {
        assert.ifError(err);
    } finally {
        flight.tak.mockMarti.splice(flight.tak.mockMarti.indexOf(readOnly), 1);
    }
});

test('Response - only the creator can add a Response to an Event with editing disabled', async () => {
    const both = memberOf(['IN', 'OUT']);

    try {
        flight.tak.mockMarti.unshift(both);
        await flight.refreshChannels('user@example.com');

        const added = await flight.fetch(`/api/core/form/${sharedFormId}/response`, {
            method: 'POST',
            auth: { bearer: flight.token.user },
            body: { response: {}, events: [linkedEventId] },
        }, true);
        assert.deepEqual(added.body.events, [linkedEventId]);

        await flight.fetch(`/api/core/event/${linkedEventId}`, {
            method: 'PATCH',
            auth: { bearer: flight.token.admin },
            body: { editable: false },
        }, true);

        const res = await flight.fetch(`/api/core/form/${sharedFormId}/response`, {
            method: 'POST',
            auth: { bearer: flight.token.user },
            body: { response: {}, events: [linkedEventId] },
        }, false);
        assert.equal(res.status, 403);
        assert.equal(res.body.message, 'The Event creator has disabled editing of this Event');

        const unchanged = await flight.fetch(`/api/core/form/${sharedFormId}/response/${added.body.id}`, {
            method: 'PATCH',
            auth: { bearer: flight.token.user },
            body: { response: { note: 'still mine' }, events: [linkedEventId] },
        }, true);
        assert.deepEqual(unchanged.body.events, [linkedEventId]);

        await flight.fetch(`/api/core/form/${sharedFormId}/response`, {
            method: 'POST',
            auth: { bearer: flight.token.admin },
            body: { response: {}, events: [linkedEventId] },
        }, true);

        await flight.fetch(`/api/core/event/${linkedEventId}`, {
            method: 'PATCH',
            auth: { bearer: flight.token.admin },
            body: { editable: true },
        }, true);
    } catch (err) {
        assert.ifError(err);
    } finally {
        flight.tak.mockMarti.splice(flight.tak.mockMarti.indexOf(both), 1);
    }
});

test('Response - Event edit rights are enough for a Form tied to the Event', async () => {
    const both = memberOf(['IN', 'OUT']);

    try {
        flight.tak.mockMarti.unshift(both);
        await flight.refreshChannels('user@example.com');

        const untied = await flight.fetch('/api/core/form', {
            method: 'POST',
            auth: { bearer: flight.token.admin },
            body: { name: 'Untied Private Form', schema: { type: 'object' } },
        }, true);

        const form = await flight.fetch('/api/core/form', {
            method: 'POST',
            auth: { bearer: flight.token.admin },
            body: { name: 'Tied Private Form', schema: { type: 'object', required: ['done'], properties: { done: { type: 'boolean' } } } },
        }, true);
        privateFormId = form.body.id;

        const before = await flight.fetch(`/api/core/form/${privateFormId}/response`, {
            method: 'POST',
            auth: { bearer: flight.token.user },
            body: { response: { done: true }, events: [linkedEventId] },
        }, false);
        assert.equal(before.status, 403);
        assert.equal(before.body.message, 'You do not have permission to access this Form');

        await flight.fetch(`/api/core/form/${privateFormId}/response`, {
            method: 'POST',
            auth: { bearer: flight.token.admin },
            body: { response: { done: false }, events: [linkedEventId] },
        }, true);

        const res = await flight.fetch(`/api/core/form/${privateFormId}/response`, {
            method: 'POST',
            auth: { bearer: flight.token.user },
            body: { response: { done: true }, events: [linkedEventId] },
        }, true);
        assert.equal(res.body.username, 'user@example.com');
        assert.deepEqual(res.body.events, [linkedEventId]);

        const invalid = await flight.fetch(`/api/core/form/${privateFormId}/response`, {
            method: 'POST',
            auth: { bearer: flight.token.user },
            body: { response: {}, events: [linkedEventId] },
        }, false);
        assert.equal(invalid.status, 400);

        const standalone = await flight.fetch(`/api/core/form/${privateFormId}/response`, {
            method: 'POST',
            auth: { bearer: flight.token.user },
            body: { response: { done: true } },
        }, false);
        assert.equal(standalone.status, 403);

        const other = await flight.fetch(`/api/core/form/${untied.body.id}/response`, {
            method: 'POST',
            auth: { bearer: flight.token.user },
            body: { response: {}, events: [linkedEventId] },
        }, false);
        assert.equal(other.status, 403);

        const get = await flight.fetch(`/api/core/form/${privateFormId}`, {
            method: 'GET',
            auth: { bearer: flight.token.user },
        }, false);
        assert.equal(get.status, 403);

        const list = await flight.fetch(`/api/core/form/${privateFormId}/response`, {
            method: 'GET',
            auth: { bearer: flight.token.user },
        }, false);
        assert.equal(list.status, 403);

        const mine = await flight.fetch(`/api/core/form/${privateFormId}/response/${res.body.id}`, {
            method: 'PATCH',
            auth: { bearer: flight.token.user },
            body: { response: { done: false } },
        }, true);
        assert.deepEqual(mine.body.response, { done: false });

        const all = await flight.fetch(`/api/core/event/${linkedEventId}/response`, {
            method: 'GET',
            auth: { bearer: flight.token.admin },
        }, true);
        const theirs = all.body.items.find((item: { username: string; form: { id: string } }) => item.form.id === privateFormId && item.username === 'admin@example.com');

        const foreign = await flight.fetch(`/api/core/form/${privateFormId}/response/${theirs.id}`, {
            method: 'GET',
            auth: { bearer: flight.token.user },
        }, false);
        assert.equal(foreign.status, 403);

        await flight.fetch(`/api/core/form/${privateFormId}/response/${res.body.id}`, {
            method: 'DELETE',
            auth: { bearer: flight.token.user },
        }, true);
    } catch (err) {
        assert.ifError(err);
    } finally {
        flight.tak.mockMarti.splice(flight.tak.mockMarti.indexOf(both), 1);
    }
});

test('Response - Event edit rights are enough for a Form attached to a Board of the Event', async () => {
    const wide = memberOf(['IN', 'OUT'], [7, 8]);
    const narrow = memberOf(['IN', 'OUT']);
    let active = wide;

    try {
        flight.tak.mockMarti.unshift(wide);
        await flight.refreshChannels('user@example.com');

        const event = await flight.fetch('/api/core/event', {
            method: 'POST',
            auth: { bearer: flight.token.admin },
            body: {
                name: 'Two Channel Event',
                type: '10031000001213000000',
                geometry: { type: 'Point', coordinates: [-105.2705, 40.015] },
                channels: [7, 8],
            },
        }, true);

        const boards = await flight.fetch('/api/board?channel=8', {
            method: 'GET',
            auth: { bearer: flight.token.admin },
        }, true);

        const columns = await flight.fetch(`/api/board/column?board=${boards.body.items[0].id}`, {
            method: 'GET',
            auth: { bearer: flight.token.admin },
        }, true);

        const form = await flight.fetch('/api/core/form', {
            method: 'POST',
            auth: { bearer: flight.token.admin },
            body: { name: 'Column Form', schema: { type: 'object' }, channels: [8] },
        }, true);

        const unattached = await flight.fetch('/api/core/form', {
            method: 'POST',
            auth: { bearer: flight.token.admin },
            body: { name: 'Unattached Form', schema: { type: 'object' }, channels: [8] },
        }, true);

        await flight.fetch(`/api/board/column/${columns.body.items[0].id}/form`, {
            method: 'PUT',
            auth: { bearer: flight.token.admin },
            body: { form: form.body.id, required: true },
        }, true);

        flight.tak.mockMarti.splice(flight.tak.mockMarti.indexOf(wide), 1);
        flight.tak.mockMarti.unshift(narrow);
        active = narrow;
        await flight.refreshChannels('user@example.com');

        const get = await flight.fetch(`/api/core/form/${form.body.id}`, {
            method: 'GET',
            auth: { bearer: flight.token.user },
        }, false);
        assert.equal(get.status, 403);

        const res = await flight.fetch(`/api/core/form/${form.body.id}/response`, {
            method: 'POST',
            auth: { bearer: flight.token.user },
            body: { response: {}, events: [event.body.id] },
        }, true);
        assert.deepEqual(res.body.events, [event.body.id]);

        const other = await flight.fetch(`/api/core/form/${form.body.id}/response`, {
            method: 'POST',
            auth: { bearer: flight.token.user },
            body: { response: {}, events: [linkedEventId] },
        }, false);
        assert.equal(other.status, 403);

        const refused = await flight.fetch(`/api/core/form/${unattached.body.id}/response`, {
            method: 'POST',
            auth: { bearer: flight.token.user },
            body: { response: {}, events: [event.body.id] },
        }, false);
        assert.equal(refused.status, 403);
    } catch (err) {
        assert.ifError(err);
    } finally {
        flight.tak.mockMarti.splice(flight.tak.mockMarti.indexOf(active), 1);
    }
});

flight.landing();

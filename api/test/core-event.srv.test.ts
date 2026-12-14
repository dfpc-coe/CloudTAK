import test from 'node:test';
import assert from 'node:assert';
import jwt from 'jsonwebtoken';
import type { IncomingMessage, ServerResponse } from 'node:http';
import Flight from './flight.js';
import { setChannels } from '../common/models/CoreEntity.js';

const flight = new Flight();

flight.init({ takserver: true });
flight.takeoff();
flight.user();
flight.user({ username: 'user', admin: false });
flight.integration('test-task');

flight.connection();

let eventId: string;

test('GET: api/core/event - empty', async () => {
    try {
        const res = await flight.fetch('/api/core/event', {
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

test('POST: api/core/event', async () => {
    try {
        const res = await flight.fetch('/api/core/event', {
            method: 'POST',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                name: 'Wildfire Report',
                type: '10031000001213000000',
                priority: 'high',
                location: '1234 Main St, Boulder, CO',
                remarks: 'Fast moving fire North of Boulder',
                geometry: {
                    type: 'Point',
                    coordinates: [-105.2705, 40.015],
                },
                metadata: {
                    source: 'test-suite',
                },
                links: [{
                    name: 'Incident Report',
                    url: 'https://example.com/incident/1234',
                }],
                style: {
                    'icon': 'f7f71666-8b28-4b57-9fbb-e38e61d33b79/Public Safety/Fire.png',
                    'marker-color': '#ff0000',
                    'marker-opacity': 0.5,
                },
                channels: [7, 42],
            },
        }, true);

        assert.ok(res.body.id, 'has id');
        eventId = res.body.id;
        assert.ok(res.body.created, 'has created');
        assert.ok(res.body.updated, 'has updated');
        assert.ok(res.body.started, 'has started');
        delete res.body.id;
        delete res.body.created;
        delete res.body.updated;
        delete res.body.started;

        assert.deepEqual(res.body, {
            missions: [],
            username: 'admin@example.com',
            connection: null,
            priority: 'high',
            type: '10031000001213000000',
            name: 'Wildfire Report',
            active: true,
            ended: null,
            external_ids: {},
            editable: true,
            location: '1234 Main St, Boulder, CO',
            remarks: 'Fast moving fire North of Boulder',
            metadata: {
                source: 'test-suite',
            },
            links: [{
                name: 'Incident Report',
                url: 'https://example.com/incident/1234',
            }],
            style: {
                'icon': 'f7f71666-8b28-4b57-9fbb-e38e61d33b79/Public Safety/Fire.png',
                'marker-color': '#ff0000',
                'marker-opacity': 0.5,
            },
            geometry: {
                type: 'Point',
                coordinates: [-105.2705, 40.015],
            },
            channels: [7, 42],
            boards: [],
        });
    } catch (err) {
        assert.ifError(err);
    }
});

test('GET: api/core/event/:event', async () => {
    try {
        const res = await flight.fetch(`/api/core/event/${eventId}`, {
            method: 'GET',
            auth: {
                bearer: flight.token.admin,
            },
        }, true);

        assert.equal(res.body.id, eventId);
        assert.equal(res.body.name, 'Wildfire Report');
        assert.deepEqual(res.body.channels, [7, 42]);
    } catch (err) {
        assert.ifError(err);
    }
});

test('GET: api/core/event - filter by shared channel', async () => {
    try {
        const res = await flight.fetch('/api/core/event?channel=7', {
            method: 'GET',
            auth: {
                bearer: flight.token.admin,
            },
        }, true);

        assert.equal(res.body.total, 1);
        assert.equal(res.body.items[0].id, eventId);
    } catch (err) {
        assert.ifError(err);
    }
});

test('GET: api/core/event - filter by multiple channels matches any', async () => {
    try {
        const res = await flight.fetch('/api/core/event?channel=13&channel=7', {
            method: 'GET',
            auth: {
                bearer: flight.token.admin,
            },
        }, true);

        assert.equal(res.body.total, 1);
        assert.equal(res.body.items[0].id, eventId);
    } catch (err) {
        assert.ifError(err);
    }
});

test('GET: api/core/event - filter by multiple unshared channels', async () => {
    try {
        const res = await flight.fetch('/api/core/event?channel=13&channel=99', {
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

test('GET: api/core/event - filter by unshared channel', async () => {
    try {
        const res = await flight.fetch('/api/core/event?channel=13', {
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

test('GET: api/core/event - hidden from user without channel access', async () => {
    try {
        const res = await flight.fetch('/api/core/event', {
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

test('GET: api/core/event/:event - 403 for user without channel access', async () => {
    try {
        const res = await flight.fetch(`/api/core/event/${eventId}`, {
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

test('PATCH: api/core/event/:event - 403 for user without channel access', async () => {
    try {
        const res = await flight.fetch(`/api/core/event/${eventId}`, {
            method: 'PATCH',
            auth: {
                bearer: flight.token.user,
            },
            body: {
                remarks: 'Sneaky Edit',
            },
        }, false);

        assert.equal(res.status, 403);
    } catch (err) {
        assert.ifError(err);
    }
});

test('PATCH: api/core/event/:event', async () => {
    try {
        const res = await flight.fetch(`/api/core/event/${eventId}`, {
            method: 'PATCH',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                priority: 'critical',
                remarks: 'Fire has jumped the ridge',
                external_id: { system: 'cad', value: 'INC-1234' },
                ended: '2026-07-14T12:00:00.000Z',
                geometry: {
                    type: 'Point',
                    coordinates: [-105.3005, 40.0455],
                },
                channels: [1],
            },
        }, true);

        assert.equal(res.body.priority, 'critical');
        assert.equal(res.body.remarks, 'Fire has jumped the ridge');
        assert.equal(res.body.name, 'Wildfire Report');
        assert.deepEqual(res.body.external_ids, { cad: 'INC-1234' });
        assert.ok(res.body.ended, 'has ended');
        assert.deepEqual(res.body.geometry, {
            type: 'Point',
            coordinates: [-105.3005, 40.0455],
        });
        assert.deepEqual(res.body.channels, [1]);
    } catch (err) {
        assert.ifError(err);
    }
});

test('PATCH: api/core/event/:event - external IDs merge per system & an empty value removes one', async () => {
    try {
        const added = await flight.fetch(`/api/core/event/${eventId}`, {
            method: 'PATCH',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                external_id: { system: 'caltopo', value: 'B42325' },
            },
        }, true);

        assert.deepEqual(added.body.external_ids, { cad: 'INC-1234', caltopo: 'B42325' });

        const replaced = await flight.fetch(`/api/core/event/${eventId}`, {
            method: 'PATCH',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                external_id: { system: 'cad', value: 'INC-5678' },
            },
        }, true);

        assert.deepEqual(replaced.body.external_ids, { cad: 'INC-5678', caltopo: 'B42325' });

        const removed = await flight.fetch(`/api/core/event/${eventId}`, {
            method: 'PATCH',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                external_id: { system: 'caltopo', value: '' },
            },
        }, true);

        assert.deepEqual(removed.body.external_ids, { cad: 'INC-5678' });

        const legacy = await flight.fetch(`/api/core/event/${eventId}`, {
            method: 'PATCH',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                external_id: 'LEGACY-1',
            },
        }, false);

        assert.equal(legacy.status, 400);

        const invalid = await flight.fetch(`/api/core/event/${eventId}`, {
            method: 'PATCH',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                external_id: { system: 'not a system', value: 'x' },
            },
        }, false);

        assert.equal(invalid.status, 400);
    } catch (err) {
        assert.ifError(err);
    }
});

test('PATCH: api/core/event/:event - creator can disable editing', async () => {
    try {
        const res = await flight.fetch(`/api/core/event/${eventId}`, {
            method: 'PATCH',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                editable: false,
            },
        }, true);

        assert.equal(res.body.editable, false);

        const reenable = await flight.fetch(`/api/core/event/${eventId}`, {
            method: 'PATCH',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                editable: true,
            },
        }, true);

        assert.equal(reenable.body.editable, true);
    } catch (err) {
        assert.ifError(err);
    }
});

test('PATCH: api/core/event/:event - update metadata', async () => {
    try {
        const res = await flight.fetch(`/api/core/event/${eventId}`, {
            method: 'PATCH',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                metadata: {
                    source: 'test-suite',
                    severity: 'extreme',
                    acres: 500,
                },
            },
        }, true);

        assert.deepEqual(res.body.metadata, {
            source: 'test-suite',
            severity: 'extreme',
            acres: 500,
        });

        const replaced = await flight.fetch(`/api/core/event/${eventId}`, {
            method: 'PATCH',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                metadata: {},
            },
        }, true);

        assert.deepEqual(replaced.body.metadata, {}, 'metadata object is replaced, not merged');
    } catch (err) {
        assert.ifError(err);
    }
});

test('PATCH: api/core/event/:event - update links & style', async () => {
    try {
        const res = await flight.fetch(`/api/core/event/${eventId}`, {
            method: 'PATCH',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                links: [{
                    name: 'Incident Report',
                    url: 'https://example.com/incident/1234',
                }, {
                    name: 'Evacuation Map',
                    url: 'https://example.com/incident/1234/evac',
                }, {
                    name: 'Call +1 808-555-0027',
                    url: 'tel:+18085550027',
                }],
                // The shape the Event View submits - the icon picker and the
                // opacity range both feed the style object
                style: {
                    'icon': '2525E:10031000001213000000',
                    'marker-color': '#00ff00',
                    'marker-opacity': 0.75,
                },
            },
        }, true);

        assert.deepEqual(res.body.links, [{
            name: 'Incident Report',
            url: 'https://example.com/incident/1234',
        }, {
            name: 'Evacuation Map',
            url: 'https://example.com/incident/1234/evac',
        }, {
            name: 'Call +1 808-555-0027',
            url: 'tel:+18085550027',
        }]);

        assert.deepEqual(res.body.style, {
            'icon': '2525E:10031000001213000000',
            'marker-color': '#00ff00',
            'marker-opacity': 0.75,
        }, 'style object is replaced, not merged');

        const cleared = await flight.fetch(`/api/core/event/${eventId}`, {
            method: 'PATCH',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                links: [],
                style: {},
            },
        }, true);

        assert.deepEqual(cleared.body.links, []);
        assert.deepEqual(cleared.body.style, {});

        for (const url of ['javascript:alert(1)', 'tel:', 'tel:call me', 'ftp://example.com']) {
            const invalid = await flight.fetch(`/api/core/event/${eventId}`, {
                method: 'PATCH',
                auth: {
                    bearer: flight.token.admin,
                },
                body: {
                    links: [{ name: 'Bad Link', url }],
                },
            }, false);

            assert.equal(invalid.status, 400, `${url} is rejected`);
        }
    } catch (err) {
        assert.ifError(err);
    }
});

test('PATCH: api/core/event/:event - set and clear missions', async () => {
    try {
        const res = await flight.fetch(`/api/core/event/${eventId}`, {
            method: 'PATCH',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                missions: [{
                    name: 'Boulder Wildfire',
                    guid: 'f3170b6c-fbf1-45b7-9077-2e2e63251eb7',
                }],
            },
        }, true);

        assert.deepEqual(res.body.missions, [{
            name: 'Boulder Wildfire',
            guid: 'f3170b6c-fbf1-45b7-9077-2e2e63251eb7',
        }]);

        const invalid = await flight.fetch(`/api/core/event/${eventId}`, {
            method: 'PATCH',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                missions: [{ name: 'No GUID' }],
            },
        }, false);

        assert.equal(invalid.status, 400);

        const cleared = await flight.fetch(`/api/core/event/${eventId}`, {
            method: 'PATCH',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                missions: [],
            },
        }, true);

        assert.deepEqual(cleared.body.missions, []);
    } catch (err) {
        assert.ifError(err);
    }
});

test('PATCH: api/core/event/:event - active true clears ended', async () => {
    try {
        const res = await flight.fetch(`/api/core/event/${eventId}`, {
            method: 'PATCH',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                active: true,
            },
        }, true);

        assert.equal(res.body.active, true);
        assert.equal(res.body.ended, null);
    } catch (err) {
        assert.ifError(err);
    }
});

test('PATCH: api/core/event/:event - active false sets ended', async () => {
    try {
        const res = await flight.fetch(`/api/core/event/${eventId}`, {
            method: 'PATCH',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                active: false,
            },
        }, true);

        assert.equal(res.body.active, false);
        assert.ok(res.body.ended, 'ended set automatically');

        const again = await flight.fetch(`/api/core/event/${eventId}`, {
            method: 'PATCH',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                active: false,
                remarks: 'Still ended',
            },
        }, true);

        assert.equal(again.body.ended, res.body.ended, 'existing ended preserved');

        const explicit = await flight.fetch(`/api/core/event/${eventId}`, {
            method: 'PATCH',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                active: false,
                ended: '2026-07-20T12:00:00.000Z',
            },
        }, true);

        assert.ok(String(explicit.body.ended).startsWith('2026-07-20'), 'explicit ended wins');
    } catch (err) {
        assert.ifError(err);
    }
});

test('PATCH: api/core/event/:event - a future ended keeps the Event active until then', async () => {
    try {
        const patch = async (body: Record<string, unknown>) => {
            const res = await flight.fetch(`/api/core/event/${eventId}`, {
                method: 'PATCH',
                auth: { bearer: flight.token.admin },
                body,
            }, true);

            assert.equal(res.status, 200);
            return res.body;
        };

        const scheduled = await patch({ ended: new Date(Date.now() + 60 * 60 * 1000).toISOString() });
        assert.equal(scheduled.active, true, 'active until ended');
        assert.ok(scheduled.ended);

        const pushed = await patch({ ended: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString() });
        assert.equal(pushed.active, true);
        assert.ok(new Date(pushed.ended).getTime() > new Date(scheduled.ended).getTime(), 'ended pushed out');

        // Ending now moves a future ended back to now
        const ended = await patch({ active: false });
        assert.equal(ended.active, false);
        assert.ok(new Date(ended.ended).getTime() < new Date(pushed.ended).getTime(), 'ended moved to now');

        const again = await patch({ active: false, remarks: 'Still ended' });
        assert.equal(again.ended, ended.ended, 'a past ended is preserved');

        const past = await patch({ ended: '2026-07-20T12:00:00.000Z' });
        assert.equal(past.active, false, 'a past ended ends the Event');

        const started = await patch({ started: '2026-07-01T12:00:00.000Z' });
        assert.notEqual(started.started, past.started, 'started updated');
        assert.ok(String(started.started).startsWith('2026-0'));

        const reopened = await patch({ active: true });
        assert.equal(reopened.active, true);
        assert.equal(reopened.ended, null, 'reactivating leaves the Event open ended');
    } catch (err) {
        assert.ifError(err);
    }
});

test('PATCH: api/core/event/:event - channels cannot be cleared', async () => {
    try {
        const res = await flight.fetch(`/api/core/event/${eventId}`, {
            method: 'PATCH',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                channels: [],
            },
        }, false);

        assert.equal(res.status, 400);

        const create = await flight.fetch('/api/core/event', {
            method: 'POST',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                name: 'Unshared Event',
                type: '10031000001213000000',
                geometry: {
                    type: 'Point',
                    coordinates: [-105.2705, 40.015],
                },
            },
        }, false);

        assert.equal(create.status, 400);
    } catch (err) {
        assert.ifError(err);
    }
});

let connectionToken: string;
let machineEventId: string;

test('POST: api/connection/1/token - create machine token', async () => {
    try {
        const res = await flight.fetch('/api/connection/1/token', {
            method: 'POST',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                permissions: ['event:*'],
                name: 'Core Event Token',
            },
        }, true);

        assert.ok(res.body.token, 'has token');
        connectionToken = res.body.token;
    } catch (err) {
        assert.ifError(err);
    }
});

test('POST: api/core/event - connection token', async () => {
    try {
        const res = await flight.fetch('/api/core/event', {
            method: 'POST',
            auth: {
                bearer: connectionToken,
            },
            body: {
                name: 'Sensor Alert',
                type: '10031000001213000000',
                priority: 'low',
                external_id: { system: 'sensor', value: 'SENSOR-1' },
                geometry: {
                    type: 'Point',
                    coordinates: [-104.9903, 39.7392],
                },
                channels: [7],
            },
        }, true);

        assert.ok(res.body.id, 'has id');
        machineEventId = res.body.id;

        assert.equal(res.body.username, null);
        assert.equal(res.body.connection, 1);
        assert.equal(res.body.name, 'Sensor Alert');
        assert.deepEqual(res.body.external_ids, { sensor: 'SENSOR-1' });
        assert.deepEqual(res.body.channels, [7]);
        assert.deepEqual(res.body.links, [], 'links default to an empty array');
        assert.deepEqual(res.body.style, {}, 'style defaults to an empty object');
    } catch (err) {
        assert.ifError(err);
    }
});

test('POST: api/core/event - 400 for channels the user is not a member of', async () => {
    try {
        const res = await flight.fetch('/api/core/event', {
            method: 'POST',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                name: 'Unknown Channel',
                type: '10031000001213000000',
                geometry: {
                    type: 'Point',
                    coordinates: [-104.9903, 39.7392],
                },
                channels: [7, 99, 100],
            },
        }, false);

        assert.equal(res.status, 400);
        assert.equal(res.body.message, 'channels contains Channels that do not exist or that you are not able to send to: 99, 100');
    } catch (err) {
        assert.ifError(err);
    }
});

test('PATCH: api/core/event/:event - 400 for added channels the user is not a member of', async () => {
    try {
        const created = await flight.fetch('/api/core/event', {
            method: 'POST',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                name: 'Membership',
                type: '10031000001213000000',
                geometry: {
                    type: 'Point',
                    coordinates: [-104.9903, 39.7392],
                },
                channels: [7],
            },
        }, true);

        assert.deepEqual(created.body.channels, [7]);

        const res = await flight.fetch(`/api/core/event/${created.body.id}`, {
            method: 'PATCH',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                name: 'Renamed',
                channels: [7, 99],
            },
        }, false);

        assert.equal(res.status, 400);
        assert.equal(res.body.message, 'channels contains Channels that do not exist or that you are not able to send to: 99');

        // Channels already on the Event are kept even once the requester has left them
        await setChannels(flight.config!.pg, created.body.id, [99]);

        const kept = await flight.fetch(`/api/core/event/${created.body.id}`, {
            method: 'PATCH',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                channels: [7, 99],
            },
        }, true);

        assert.equal(kept.body.name, 'Membership');
        assert.deepEqual(kept.body.channels, [7, 99]);
    } catch (err) {
        assert.ifError(err);
    }
});

test('POST: api/core/event - 400 for a user without channels', async () => {
    try {
        const res = await flight.fetch('/api/core/event', {
            method: 'POST',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                name: 'No Channels',
                type: '10031000001213000000',
                geometry: {
                    type: 'Point',
                    coordinates: [-104.9903, 39.7392],
                },
            },
        }, false);

        assert.equal(res.status, 400);
        assert.equal(res.body.message, 'channels is required - at least one Channel to share the Event with');
    } catch (err) {
        assert.ifError(err);
    }
});

test('PATCH: api/core/event/:event - an Event without channels inherits the Channels of its Connection', async () => {
    try {
        const created = await flight.fetch('/api/core/event', {
            method: 'POST',
            auth: {
                bearer: connectionToken,
            },
            body: {
                name: 'Orphaned Event',
                type: '10031000001213000000',
                geometry: { type: 'Point', coordinates: [-104.9903, 39.7392] },
                channels: [7],
            },
        }, true);

        // Events created before sharing was required may have no channels
        await setChannels(flight.config!.pg, created.body.id, []);

        const groups = [
            { name: 'Ops', direction: 'IN', created: '2026-01-01', type: 'SYSTEM', bitpos: 4, active: true },
            { name: 'Ops', direction: 'OUT', created: '2026-01-01', type: 'SYSTEM', bitpos: 4, active: true },
        ];

        flight.tak.mockMarti.unshift(async (request: IncomingMessage, response: ServerResponse) => {
            if (request.method !== 'GET' || request.url !== '/Marti/api/groups/all?useCache=true') return false;

            response.setHeader('Content-Type', 'application/json');
            response.write(JSON.stringify({ version: '3', type: 'com.bbn.marti.remote.groups.Group', data: groups }));
            response.end();
            return true;
        });
        await flight.refreshChannels(1);

        const res = await flight.fetch(`/api/core/event/${created.body.id}`, {
            method: 'PATCH',
            auth: {
                bearer: connectionToken,
            },
            body: {
                remarks: 'Updated',
            },
        }, true);

        assert.equal(res.body.remarks, 'Updated');
        assert.deepEqual(res.body.channels, [4]);

        flight.tak.mockMarti.shift();
        await flight.refreshChannels(1);

        await flight.fetch(`/api/core/event/${created.body.id}`, {
            method: 'DELETE',
            auth: {
                bearer: connectionToken,
            },
        }, true);
    } catch (err) {
        assert.ifError(err);
    }
});

test('POST: api/core/event - connection token inherits the Channels of the Connection', async () => {
    try {
        const groups = [
            { name: 'Ops', direction: 'IN', created: '2026-01-01', type: 'SYSTEM', bitpos: 4, active: true },
            { name: 'Ops', direction: 'OUT', created: '2026-01-01', type: 'SYSTEM', bitpos: 4, active: true },
            { name: 'Inactive', direction: 'IN', created: '2026-01-01', type: 'SYSTEM', bitpos: 6, active: false },
        ];

        flight.tak.mockMarti.unshift(async (request: IncomingMessage, response: ServerResponse) => {
            if (request.method !== 'GET' || request.url !== '/Marti/api/groups/all?useCache=true') return false;

            response.setHeader('Content-Type', 'application/json');
            response.write(JSON.stringify({ version: '3', type: 'com.bbn.marti.remote.groups.Group', data: groups }));
            response.end();
            return true;
        });
        await flight.refreshChannels(1);

        const res = await flight.fetch('/api/core/event', {
            method: 'POST',
            auth: {
                bearer: connectionToken,
            },
            body: {
                name: 'Inherited Channels',
                type: '10031000001213000000',
                external_id: { system: 'sensor', value: 'SENSOR-2' },
                geometry: {
                    type: 'Point',
                    coordinates: [-104.9903, 39.7392],
                },
            },
        }, true);

        assert.equal(res.body.connection, 1);
        assert.deepEqual(res.body.channels, [4]);

        flight.tak.mockMarti.shift();
        await flight.refreshChannels(1);

        await flight.fetch(`/api/core/event/${res.body.id}`, {
            method: 'DELETE',
            auth: {
                bearer: connectionToken,
            },
        }, true);
    } catch (err) {
        assert.ifError(err);
    }
});

test('GET: api/core/event - connection token scoped to own events', async () => {
    try {
        const res = await flight.fetch('/api/core/event', {
            method: 'GET',
            auth: {
                bearer: connectionToken,
            },
        }, true);

        assert.equal(res.body.total, 1);
        assert.equal(res.body.items[0].id, machineEventId);
    } catch (err) {
        assert.ifError(err);
    }
});

test('GET: api/core/event/:event - connection token', async () => {
    try {
        const res = await flight.fetch(`/api/core/event/${machineEventId}`, {
            method: 'GET',
            auth: {
                bearer: connectionToken,
            },
        }, true);

        assert.equal(res.body.id, machineEventId);
        assert.equal(res.body.connection, 1);
    } catch (err) {
        assert.ifError(err);
    }
});

test('GET: api/core/event/:event - 403 for connection token on user event', async () => {
    try {
        const res = await flight.fetch(`/api/core/event/${eventId}`, {
            method: 'GET',
            auth: {
                bearer: connectionToken,
            },
        }, false);

        assert.equal(res.status, 403);
    } catch (err) {
        assert.ifError(err);
    }
});

test('PATCH: api/core/event/:event - connection token edits own event', async () => {
    try {
        const res = await flight.fetch(`/api/core/event/${machineEventId}`, {
            method: 'PATCH',
            auth: {
                bearer: connectionToken,
            },
            body: {
                priority: 'high',
                remarks: 'Sensor reading has increased',
                ended: '2026-07-14T12:00:00.000Z',
                channels: [7, 9],
            },
        }, true);

        assert.equal(res.body.priority, 'high');
        assert.equal(res.body.remarks, 'Sensor reading has increased');
        assert.ok(res.body.ended, 'has ended');
        assert.deepEqual(res.body.channels, [7, 9]);
    } catch (err) {
        assert.ifError(err);
    }
});

test('PATCH: api/core/event/:event - 403 for connection token on user event', async () => {
    try {
        const res = await flight.fetch(`/api/core/event/${eventId}`, {
            method: 'PATCH',
            auth: {
                bearer: connectionToken,
            },
            body: {
                remarks: 'Machine Edit',
            },
        }, false);

        assert.equal(res.status, 403);
    } catch (err) {
        assert.ifError(err);
    }
});

// The mock TAK Server reports no channels by default - report channel 7 active
// for every certificate so Connection 1 shares a channel with the user Event
const channelSeven = async (request: IncomingMessage, response: ServerResponse): Promise<boolean> => {
    if (request.method !== 'GET' || request.url !== '/Marti/api/groups/all?useCache=true') return false;

    response.setHeader('Content-Type', 'application/json');
    response.write(JSON.stringify({
        version: '3',
        type: 'com.bbn.marti.remote.groups.Group',
        data: ['IN', 'OUT'].map(direction => ({ name: 'SAR', direction, created: '2026-01-01', type: 'SYSTEM', bitpos: 7, active: true, description: '' })),
    }));
    response.end();
    return true;
};

let sharedEventId: string;

test('GET: api/core/event/:event - connection token with a shared channel active', async () => {
    try {
        flight.tak.mockMarti.unshift(channelSeven);
        await flight.refreshChannels(1);

        // Created by a user, not the Connection, and shared with channel 7
        const created = await flight.fetch('/api/core/event', {
            method: 'POST',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                name: 'Missing Hunter',
                type: '13031100001110000000',
                geometry: { type: 'Point', coordinates: [-108.4357, 38.5663] },
                channels: [7],
            },
        }, true);

        sharedEventId = created.body.id;

        const res = await flight.fetch(`/api/core/event/${sharedEventId}`, {
            method: 'GET',
            auth: {
                bearer: connectionToken,
            },
        }, true);

        assert.equal(res.body.id, sharedEventId);
        assert.equal(res.body.connection, null);
        assert.deepEqual(res.body.channels, [7]);
    } catch (err) {
        assert.ifError(err);
    }
});

test('POST: api/core/event - active channels are validated without asking the TAK Server', async () => {
    let lookups = 0;
    const counter = async (request: IncomingMessage): Promise<boolean> => {
        if (request.url === '/Marti/api/groups/all?useCache=true') lookups++;
        return false;
    };

    try {
        flight.tak.mockMarti.unshift(counter);

        const created = await flight.fetch('/api/core/event', {
            method: 'POST',
            auth: {
                bearer: connectionToken,
            },
            body: {
                name: 'Hub Validated',
                type: '13031100001110000000',
                geometry: { type: 'Point', coordinates: [-108.4357, 38.5663] },
                channels: [7],
            },
        }, true);

        assert.deepEqual(created.body.channels, [7]);
        assert.equal(lookups, 0);

        const res = await flight.fetch('/api/core/event', {
            method: 'POST',
            auth: {
                bearer: connectionToken,
            },
            body: {
                name: 'Inactive Channel',
                type: '13031100001110000000',
                geometry: { type: 'Point', coordinates: [-108.4357, 38.5663] },
                channels: [7, 99],
            },
        }, false);

        assert.equal(res.status, 400);
        assert.equal(res.body.message, 'channels contains Channels that do not exist or that the Connection is not able to send to: 99');
        assert.equal(lookups, 0);
    } catch (err) {
        assert.ifError(err);
    } finally {
        flight.tak.mockMarti.splice(flight.tak.mockMarti.indexOf(counter), 1);
    }
});

test('PATCH: api/core/event/:event - connection token with a shared channel active', async () => {
    try {
        const res = await flight.fetch(`/api/core/event/${sharedEventId}`, {
            method: 'PATCH',
            auth: {
                bearer: connectionToken,
            },
            body: {
                links: [{ name: 'Slack: #sar-incident', url: 'https://example.slack.com/archives/C0123' }],
            },
        }, true);

        assert.deepEqual(res.body.links, [{ name: 'Slack: #sar-incident', url: 'https://example.slack.com/archives/C0123' }]);
    } catch (err) {
        assert.ifError(err);
    } finally {
        flight.tak.mockMarti.splice(flight.tak.mockMarti.indexOf(channelSeven), 1);
        await flight.refreshChannels(1);
    }
});

test('GET: api/core/event/:event - 403 for connection token once the shared channel is inactive', async () => {
    try {
        const res = await flight.fetch(`/api/core/event/${sharedEventId}`, {
            method: 'GET',
            auth: {
                bearer: connectionToken,
            },
        }, false);

        assert.equal(res.status, 403);
    } catch (err) {
        assert.ifError(err);
    }
});

test('PATCH: api/core/event/:event - layer token from same connection', async () => {
    try {
        await flight.config!.models.Layer.generate({
            name: 'Core Event Layer',
            task: 1,
            version: '1.0.0',
            connection: 1,
            permissions: ['event:update'],
        });

        await flight.config!.models.Layer.generate({
            name: 'Unscoped Layer',
            task: 1,
            version: '1.0.0',
            connection: 1,
            permissions: ['event:read'],
        });

        const unscopedToken = 'etl.' + jwt.sign({ access: 'layer', id: 2, internal: true }, 'coe-wildland-fire');

        const denied = await flight.fetch(`/api/core/event/${machineEventId}`, {
            method: 'PATCH',
            auth: { bearer: unscopedToken },
            body: { remarks: 'Layer Edit' },
        }, false);

        assert.equal(denied.status, 403);
        assert.equal(denied.body.message, 'Layer token does not have the event:update permission');

        const layerToken = 'etl.' + jwt.sign({ access: 'layer', id: 1, internal: true }, 'coe-wildland-fire');

        const res = await flight.fetch(`/api/core/event/${machineEventId}`, {
            method: 'PATCH',
            auth: {
                bearer: layerToken,
            },
            body: {
                remarks: 'Layer Edit',
            },
        }, true);

        assert.equal(res.body.remarks, 'Layer Edit');
    } catch (err) {
        assert.ifError(err);
    }
});

test('DELETE: api/core/event/:event - layer token without event:delete', async () => {
    try {
        const unscopedToken = 'etl.' + jwt.sign({ access: 'layer', id: 2, internal: true }, 'coe-wildland-fire');

        const res = await flight.fetch(`/api/core/event/${machineEventId}`, {
            method: 'DELETE',
            auth: { bearer: unscopedToken },
        }, false);

        assert.equal(res.status, 403);
        assert.equal(res.body.message, 'Layer token does not have the event:delete permission');
    } catch (err) {
        assert.ifError(err);
    }
});

test('DELETE: api/core/event/:event - connection token cannot delete a user Event', async () => {
    try {
        const res = await flight.fetch(`/api/core/event/${eventId}`, {
            method: 'DELETE',
            auth: { bearer: connectionToken },
        }, false);

        assert.equal(res.status, 403);
        assert.equal(res.body.message, 'Only the Event creator can delete this Event');
    } catch (err) {
        assert.ifError(err);
    }
});

test('DELETE: api/core/event/:event - layer token from same connection', async () => {
    try {
        await flight.config!.models.Layer.commit(1, { permissions: ['event:delete'] });

        const layerToken = 'etl.' + jwt.sign({ access: 'layer', id: 1, internal: true }, 'coe-wildland-fire');

        const res = await flight.fetch(`/api/core/event/${machineEventId}`, {
            method: 'DELETE',
            auth: { bearer: layerToken },
        }, true);

        assert.deepEqual(res.body, {
            status: 200,
            message: 'Core Event Deleted',
        });

        const get = await flight.fetch(`/api/core/event/${machineEventId}`, {
            method: 'GET',
            auth: { bearer: flight.token.admin },
        }, false);

        assert.equal(get.status, 404);
    } catch (err) {
        assert.ifError(err);
    }
});

test('DELETE: api/core/event/:event - 403 for non-creator', async () => {
    try {
        const res = await flight.fetch(`/api/core/event/${eventId}`, {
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

const takMissions = new Map<string, string>();

function mockMissions(): void {
    flight.tak.mockMarti.push(async (request: IncomingMessage, response: ServerResponse) => {
        if (!request.url || !request.url.startsWith('/Marti/api/missions')) return false;

        const url = new URL(request.url, 'http://localhost');
        const name = decodeURIComponent(url.pathname.replace('/Marti/api/missions', '').replace(/^\//, ''));

        response.setHeader('Content-Type', 'application/json');

        if (request.method === 'DELETE') {
            const guid = url.searchParams.get('guid');
            for (const [key, value] of takMissions) {
                if (value === guid) takMissions.delete(key);
            }
            response.write(JSON.stringify({ data: [] }));
        } else if (request.method === 'GET' && !takMissions.has(name)) {
            response.statusCode = 404;
            response.write(JSON.stringify({ message: 'Not Found' }));
        } else {
            if (request.method === 'POST') takMissions.set(name, crypto.randomUUID());

            response.write(JSON.stringify({
                data: [{
                    name,
                    guid: takMissions.get(name),
                    description: url.searchParams.get('description') || '',
                    tool: 'public',
                    keywords: [],
                    createTime: '2026-01-01T00:00:00Z',
                    externalData: [],
                    feeds: [],
                    mapLayers: [],
                    inviteOnly: false,
                    expiration: -1,
                    uids: [],
                    contents: [],
                    passwordProtected: false,
                    token: 'mission-token',
                    groups: url.searchParams.get('group')?.split(',') || [],
                }],
            }));
        }

        response.end();
        return true;
    });
}

test('POST: api/core/event?mission=true - creates & associates a Mission', async () => {
    mockMissions();

    try {
        const res = await flight.fetch('/api/core/event?mission=true', {
            method: 'POST',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                name: 'Mission Event',
                type: '10031000001213000000',
                started: '2026-03-04T12:00:00Z',
                remarks: 'Event with a Mission',
                geometry: {
                    type: 'Point',
                    coordinates: [-105.2705, 40.015],
                },
                channels: [7, 42],
            },
        }, true);

        assert.deepEqual(res.body.missions, [{ name: '2026-03-04-Mission Event', guid: takMissions.get('2026-03-04-Mission Event') }]);

        const create = flight.tak.martiRequests.find((r: string) => r.startsWith('POST /Marti/api/missions/2026-03-04-Mission%20Event'));
        assert.ok(create, 'Mission created on the TAK Server');

        const params = new URL(create.split(' ')[1], 'http://localhost').searchParams;
        assert.equal(params.get('group'), 'Channel 7,Channel 42');
        assert.equal(params.get('description'), 'Event with a Mission');
        assert.equal(params.get('creatorUid'), 'ANDROID-CloudTAK-admin@example.com');
    } catch (err) {
        assert.ifError(err);
    }
});

test('POST: api/core/event?mission=true - appends a counter when the Mission name is taken', async () => {
    try {
        for (const suffix of ['-2', '-3']) {
            const res = await flight.fetch('/api/core/event?mission=true', {
                method: 'POST',
                auth: {
                    bearer: flight.token.admin,
                },
                body: {
                    name: 'Mission Event',
                    type: '10031000001213000000',
                    started: '2026-03-04T12:00:00Z',
                    geometry: {
                        type: 'Point',
                        coordinates: [-105.2705, 40.015],
                    },
                    channels: [7],
                },
            }, true);

            const name = `2026-03-04-Mission Event${suffix}`;
            assert.deepEqual(res.body.missions, [{ name, guid: takMissions.get(name) }]);
        }
    } catch (err) {
        assert.ifError(err);
    }
});

test('POST: api/core/event?mission=true - connection token creates a Data Sync', async () => {
    try {
        const res = await flight.fetch('/api/core/event?mission=true', {
            method: 'POST',
            auth: {
                bearer: connectionToken,
            },
            body: {
                name: 'Machine Mission Event',
                type: '10031000001213000000',
                started: '2026-03-04T12:00:00Z',
                external_id: { system: 'sensor', value: 'SENSOR-MISSION' },
                geometry: {
                    type: 'Point',
                    coordinates: [-104.9903, 39.7392],
                },
                channels: [7],
            },
        }, true);

        const guid = takMissions.get('2026-03-04-Machine Mission Event');
        assert.deepEqual(res.body.missions, [{ name: '2026-03-04-Machine Mission Event', guid }]);

        const data = await flight.fetch('/api/connection/1/data', {
            method: 'GET',
            auth: {
                bearer: flight.token.admin,
            },
        }, false);

        const sync = data.body.items.find((item: { name: string }) => item.name === '2026-03-04-Machine Mission Event');
        assert.ok(sync, 'Data Sync created for the Connection');
        assert.equal(sync.mission_guid, guid);
        assert.equal(sync.mission_sync, true);
        assert.deepEqual(sync.mission_groups, ['Channel 7']);
    } catch (err) {
        assert.ifError(err);
    }
});

test('POST: api/core/event?mission=true - Mission is removed when the Event cannot be created', async () => {
    try {
        const res = await flight.fetch('/api/core/event?mission=true', {
            method: 'POST',
            auth: {
                bearer: connectionToken,
            },
            body: {
                name: 'Duplicate Sensor Alert',
                type: '10031000001213000000',
                started: '2026-03-04T12:00:00Z',
                external_id: { system: 'sensor', value: 'SENSOR-MISSION' },
                geometry: {
                    type: 'Point',
                    coordinates: [-104.9903, 39.7392],
                },
                channels: [7],
            },
        }, false);

        assert.equal(res.status, 400);
        assert.equal(takMissions.has('2026-03-04-Duplicate Sensor Alert'), false, 'Mission rolled back');

        const data = await flight.fetch('/api/connection/1/data', {
            method: 'GET',
            auth: {
                bearer: flight.token.admin,
            },
        }, false);

        assert.equal(data.body.items.some((item: { name: string }) => item.name === '2026-03-04-Duplicate Sensor Alert'), false, 'Data Sync rolled back');
    } catch (err) {
        assert.ifError(err);
    }
});

test('POST: api/core/event/:event/mission - creates a Mission from an existing Event', async () => {
    try {
        const before = await flight.fetch(`/api/core/event/${eventId}`, {
            method: 'GET',
            auth: {
                bearer: flight.token.admin,
            },
        }, true);

        const res = await flight.fetch(`/api/core/event/${eventId}/mission`, {
            method: 'POST',
            auth: {
                bearer: flight.token.admin,
            },
        }, true);

        const name = `${new Date(before.body.started).toISOString().slice(0, 10)}-${before.body.name}`;
        assert.deepEqual(res.body, { name, guid: takMissions.get(name), token: 'mission-token' });

        const after = await flight.fetch(`/api/core/event/${eventId}`, {
            method: 'GET',
            auth: {
                bearer: flight.token.admin,
            },
        }, true);

        assert.deepEqual(after.body.missions, [...before.body.missions, { name, guid: res.body.guid }]);
    } catch (err) {
        assert.ifError(err);
    }
});

test('POST: api/core/event/:event/mission - 403 for user without channel access', async () => {
    try {
        const res = await flight.fetch(`/api/core/event/${eventId}/mission`, {
            method: 'POST',
            auth: {
                bearer: flight.token.user,
            },
        }, false);

        assert.equal(res.status, 403);
    } catch (err) {
        assert.ifError(err);
    }
});

test('DELETE: api/core/event/:event', async () => {
    try {
        const res = await flight.fetch(`/api/core/event/${eventId}`, {
            method: 'DELETE',
            auth: {
                bearer: flight.token.admin,
            },
        }, true);

        assert.deepEqual(res.body, {
            status: 200,
            message: 'Core Event Deleted',
        });

        const get = await flight.fetch(`/api/core/event/${eventId}`, {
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

flight.landing();

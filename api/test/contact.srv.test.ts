import test from 'node:test';
import assert from 'node:assert';
import Flight from './flight.js';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { ScimGroupDirection } from '../common/enums.js';

const flight = new Flight();

flight.init({ takserver: true });
flight.takeoff();
flight.user();
flight.user({ username: 'reader', admin: false });
flight.user({ username: 'writer', admin: false });
flight.user({ username: 'other', admin: false });
flight.user({ username: 'disabled', admin: false });

test('Contacts: mock TAK Server Channel membership', async () => {
    const groups = [
        { name: 'Ops', direction: 'IN', created: '2026-01-01', type: 'SYSTEM', bitpos: 4, active: true },
        { name: 'Ops', direction: 'OUT', created: '2026-01-01', type: 'SYSTEM', bitpos: 4, active: true },
        { name: 'Fire', direction: 'OUT', created: '2026-01-01', type: 'SYSTEM', bitpos: 5, active: false },
    ];

    flight.tak.mockMarti.unshift(async (request: IncomingMessage, response: ServerResponse) => {
        if (request.method !== 'GET' || request.url !== '/Marti/api/groups/all?useCache=true') return false;

        response.setHeader('Content-Type', 'application/json');
        response.write(JSON.stringify({ version: '3', type: 'com.bbn.marti.remote.groups.Group', data: groups }));
        response.end();
        return true;
    });
});

test('Contacts: provision Groups', async () => {
    const models = flight.config!.models;

    await models.ScimGroup.store(undefined, {
        display_name: 'tak_Ops', external_id: null, name: 'Ops', direction: ScimGroupDirection.BOTH, bitpos: 4,
    }, ['admin@example.com', 'reader@example.com', 'disabled@example.com']);

    await models.ScimGroup.store(undefined, {
        display_name: 'tak_Ops_WRITE', external_id: null, name: 'Ops', direction: ScimGroupDirection.IN, bitpos: 4,
    }, ['writer@example.com']);

    await models.ScimGroup.store(undefined, {
        display_name: 'tak_Fire_READ', external_id: null, name: 'Fire', direction: ScimGroupDirection.OUT, bitpos: 5,
    }, ['reader@example.com']);

    await models.ScimGroup.store(undefined, {
        display_name: 'tak_Secret', external_id: null, name: 'Secret', direction: ScimGroupDirection.BOTH, bitpos: 9,
    }, ['other@example.com']);

    await models.Profile.commit('reader@example.com', { name: 'Reader Person' });
    await models.Profile.commit('writer@example.com', { name: 'Writer Person' });
    await models.Profile.commit('disabled@example.com', { disabled: true });
    await models.ProfileConfig.commit('reader@example.com', {
        'tak::callsign': 'Engine 51',
        'tak::phone': '5551234567',
    });
});

test('GET: api/contact - channel is required', async () => {
    const res = await flight.fetch('/api/contact', {
        method: 'GET',
        auth: { bearer: flight.token.admin },
    }, false);

    assert.equal(res.status, 400);
});

test('GET: api/contact - Channel the requester is not a member of', async () => {
    const res = await flight.fetch('/api/contact?channel=9', {
        method: 'GET',
        auth: { bearer: flight.token.admin },
    }, false);

    assert.equal(res.status, 400);
    assert.match(res.body.message, /you are not a member of: 9/);

    const mixed = await flight.fetch('/api/contact?channel=4&channel=9', {
        method: 'GET',
        auth: { bearer: flight.token.admin },
    }, false);

    assert.equal(mixed.status, 400);
});

test('GET: api/contact - members that can read a Channel', async () => {
    const res = await flight.fetch('/api/contact?channel=4', {
        method: 'GET',
        auth: { bearer: flight.token.reader },
    }, true);

    assert.equal(res.body.total, 2);

    const reader = res.body.items.find((contact: { username: string }) => contact.username === 'reader@example.com');
    assert.equal(typeof reader.uuid, 'string');
    delete reader.uuid;

    assert.deepEqual(reader, {
        username: 'reader@example.com',
        name: 'Reader Person',
        tak_callsign: 'Engine 51',
        tak_phone: '5551234567',
        tak_group: 'Orange',
        tak_role: 'Team Member',
        active: false,
        channels: [4],
    });

    assert.deepEqual(
        res.body.items.map((contact: { username: string }) => contact.username).sort(),
        ['admin@example.com', 'reader@example.com'],
        'write only and disabled members are not returned',
    );
});

test('GET: api/contact - direction', async () => {
    const write = await flight.fetch('/api/contact?channel=4&direction=write&sort=username', {
        method: 'GET',
        auth: { bearer: flight.token.admin },
    }, true);

    assert.deepEqual(
        write.body.items.map((contact: { username: string }) => contact.username),
        ['admin@example.com', 'reader@example.com', 'writer@example.com'],
    );

    const any = await flight.fetch('/api/contact?channel=5&direction=any', {
        method: 'GET',
        auth: { bearer: flight.token.admin },
    }, true);

    assert.deepEqual(any.body.items.map((contact: { username: string }) => contact.username), ['reader@example.com']);

    const none = await flight.fetch('/api/contact?channel=5&direction=write', {
        method: 'GET',
        auth: { bearer: flight.token.admin },
    }, true);

    assert.deepEqual(none.body, { total: 0, items: [] });
});

test('GET: api/contact - multiple Channels', async () => {
    const res = await flight.fetch('/api/contact?channel=4&channel=5&sort=username&order=desc', {
        method: 'GET',
        auth: { bearer: flight.token.admin },
    }, true);

    assert.equal(res.body.total, 2);
    assert.deepEqual(res.body.items.map((contact: { username: string; channels: number[] }) => [contact.username, contact.channels]), [
        ['reader@example.com', [4, 5]],
        ['admin@example.com', [4]],
    ]);
});

test('GET: api/contact - filter & paging', async () => {
    const callsign = await flight.fetch('/api/contact?channel=4&filter=engine', {
        method: 'GET',
        auth: { bearer: flight.token.admin },
    }, true);

    assert.deepEqual(callsign.body.items.map((contact: { username: string }) => contact.username), ['reader@example.com']);

    const name = await flight.fetch('/api/contact?channel=4&direction=any&filter=person&limit=1&page=1&sort=username', {
        method: 'GET',
        auth: { bearer: flight.token.admin },
    }, true);

    assert.equal(name.body.total, 2);
    assert.deepEqual(name.body.items.map((contact: { username: string }) => contact.username), ['writer@example.com']);
});

flight.landing();

import test from 'node:test';
import assert from 'node:assert';
import Flight from './flight.js';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { ScimGroupDirection } from '../common/enums.js';

const flight = new Flight();

flight.init({ takserver: true });
flight.takeoff();

function mockGroups(groups: Array<{
    name: string;
    direction: string;
    type: string;
    bitpos: number;
    description?: string;
}>): void {
    flight.tak.mockMarti.unshift(async (request: IncomingMessage, response: ServerResponse) => {
        if (!request.method || !request.url) {
            return false;
        } else if (request.method === 'GET' && request.url === '/Marti/api/groups/all?useCache=true') {
            response.setHeader('Content-Type', 'application/json');
            response.write(JSON.stringify({
                version: '3',
                type: 'com.bbn.marti.remote.groups.Group',
                data: groups.map((group) => {
                    return {
                        created: '2025-06-26T16:51:41.028Z',
                        active: true,
                        ...group,
                    };
                }),
            }));
            response.end();

            return true;
        } else {
            return false;
        }
    });
}

async function stored() {
    const list = await flight.stateful!.models.ScimGroup.list({ limit: 100 });

    return list.items.sort((a, b) => a.display_name.localeCompare(b.display_name));
}

let created = '';
let updated = '';

test('Groups Sync: Populate Groups', async () => {
    try {
        // The same Group is returned once per direction - ensure IN/OUT are deduped
        mockGroups([
            { name: 'MESA - FIRE', direction: 'IN', type: 'SYSTEM', bitpos: 2, description: 'Mesa County Fire' },
            { name: 'MESA - FIRE', direction: 'OUT', type: 'SYSTEM', bitpos: 2, description: 'Mesa County Fire' },
            { name: '__ANON__', direction: 'OUT', type: 'SYSTEM', bitpos: 0 },
        ]);

        await flight.stateful!.groups.sync();

        const groups = await stored();

        assert.equal(groups.length, 2);
        assert.equal(groups[0].display_name, 'tak___ANON__');
        assert.equal(groups[0].name, '__ANON__');
        assert.equal(groups[0].bitpos, 0);
        assert.equal(groups[0].type, 'SYSTEM');
        assert.equal(groups[0].description, '');
        assert.equal(groups[0].direction, 'BOTH');
        assert.equal(groups[0].external_id, null);
        assert.equal(groups[1].display_name, 'tak_MESA - FIRE');
        assert.equal(groups[1].name, 'MESA - FIRE');
        assert.equal(groups[1].bitpos, 2);
        assert.equal(groups[1].type, 'SYSTEM');
        assert.equal(groups[1].description, 'Mesa County Fire');

        created = groups[1].created;
        updated = groups[1].updated;

        await flight.stateful!.groups.sync();

        assert.equal((await stored())[1].updated, updated, 'an unchanged Group is not rewritten');
    } catch (err) {
        assert.ifError(err);
    }

    flight.tak.reset();
});

test('Groups Sync: Update & Prune Groups', async () => {
    try {
        mockGroups([
            { name: 'MESA - FIRE', direction: 'OUT', type: 'SYSTEM', bitpos: 2, description: 'Updated Description' },
            { name: 'MESA - EMS', direction: 'OUT', type: 'SYSTEM', bitpos: 3, description: 'Mesa County EMS' },
        ]);

        await flight.stateful!.groups.sync();

        const groups = await stored();

        assert.equal(groups.length, 2);
        assert.equal(groups[0].name, 'MESA - EMS');
        assert.equal(groups[0].bitpos, 3);
        assert.equal(groups[0].description, 'Mesa County EMS');
        assert.equal(groups[1].name, 'MESA - FIRE');
        assert.equal(groups[1].bitpos, 2);
        assert.equal(groups[1].description, 'Updated Description');

        // Updating an existing Group must preserve its id & original created timestamp
        assert.equal(groups[1].created, created);
        assert.notEqual(groups[1].updated, updated);
    } catch (err) {
        assert.ifError(err);
    }

    flight.tak.reset();
});

test('Groups Sync: Empty response leaves Groups untouched', async () => {
    try {
        mockGroups([]);

        await flight.stateful!.groups.sync();

        assert.equal((await stored()).length, 2);
    } catch (err) {
        assert.ifError(err);
    }

    flight.tak.reset();
});

test('Groups Sync: Skipped until server is configured', async () => {
    try {
        const server = flight.stateful!.server;

        flight.stateful!.server = { ...server, auth: {} };

        assert.equal(flight.stateful!.groups.configured(), false);

        await flight.stateful!.groups.sync();

        // An unconfigured server must result in no TAK Server API calls
        assert.equal(flight.tak.martiRequests.length, 0);

        assert.equal((await stored()).length, 2);

        flight.stateful!.server = server;

        assert.equal(flight.stateful!.groups.configured(), true);
    } catch (err) {
        assert.ifError(err);
    }

    flight.tak.reset();
});

test('Groups Sync: SCIM provisioned Groups are only augmented', async () => {
    try {
        const models = flight.stateful!.models;

        await models.Setting.typedSet('scim::enabled', true);
        await models.Setting.typedSet('scim::group::enabled', true);

        await models.ScimGroup.generate({
            display_name: 'tak_MESA - SAR',
            name: 'MESA - SAR',
        });

        await models.ScimGroup.delete((await stored())[0].id);

        const read = await models.ScimGroup.generate({
            display_name: 'tak_MESA - LAW_READ',
            name: 'MESA - LAW',
            direction: ScimGroupDirection.OUT,
            provisioned: true,
        });

        const write = await models.ScimGroup.generate({
            display_name: 'tak_MESA - LAW_WRITE',
            name: 'MESA - LAW',
            direction: ScimGroupDirection.IN,
            provisioned: true,
        });

        await models.ScimGroup.generate({
            display_name: 'tak_MESA - EMS',
            name: 'MESA - EMS',
            bitpos: 3,
            provisioned: true,
        });

        await models.ScimGroup.generate({
            display_name: 'old_MESA - LAW',
            name: 'MESA - LAW',
            provisioned: true,
        });

        mockGroups([
            { name: 'MESA - FIRE', direction: 'OUT', type: 'SYSTEM', bitpos: 2, description: 'Updated Description' },
            { name: 'MESA - LAW', direction: 'OUT', type: 'SYSTEM', bitpos: 4, description: 'Mesa County Law' },
            { name: 'MESA - SAR', direction: 'OUT', type: 'SYSTEM', bitpos: 5 },
        ]);

        await flight.stateful!.groups.sync();

        const groups = await stored();

        assert.deepEqual(
            groups.map(group => [group.display_name, group.bitpos]),
            [
                ['tak_MESA - EMS', null],
                ['tak_MESA - LAW_READ', 4],
                ['tak_MESA - LAW_WRITE', 4],
            ],
            'mirrored Groups and Groups of another prefix are removed, a Group the TAK Server no longer has loses its bitpos',
        );

        assert.equal(groups[1].id, read.id);
        assert.equal(groups[1].description, 'Mesa County Law');
        assert.equal(groups[1].direction, 'OUT');
        assert.equal(groups[1].updated, read.updated, 'TAK Server fields do not modify the SCIM Group');
        assert.equal(groups[2].id, write.id);
        assert.equal(groups[2].type, 'SYSTEM');
    } catch (err) {
        assert.ifError(err);
    }

    flight.tak.reset();
});

test('Groups Sync: Groups mirror the TAK Server once SCIM is disabled', async () => {
    try {
        await flight.stateful!.models.Setting.typedSet('scim::enabled', false);

        mockGroups([
            { name: 'MESA - LAW', direction: 'OUT', type: 'SYSTEM', bitpos: 4, description: 'Mesa County Law' },
        ]);

        await flight.stateful!.groups.sync();

        assert.deepEqual(
            (await stored()).map(group => [group.display_name, group.name, group.bitpos]),
            [['tak_MESA - LAW', 'MESA - LAW', 4]],
        );
    } catch (err) {
        assert.ifError(err);
    }

    flight.tak.reset();
});

test('Groups Sync: A sync requested during a sync runs once it finishes', async () => {
    try {
        mockGroups([
            { name: 'MESA - LAW', direction: 'OUT', type: 'SYSTEM', bitpos: 4, description: 'Mesa County Law' },
        ]);

        const groups = flight.stateful!.groups;

        const running = groups.sync();
        await groups.sync();

        assert.equal(groups.pending, true);

        await running;

        assert.equal(groups.pending, false);

        while (groups.syncing) await new Promise(resolve => setTimeout(resolve, 10));

        assert.equal(flight.tak.martiRequests.filter(request => request.includes('/Marti/api/groups/all')).length, 2);
    } catch (err) {
        assert.ifError(err);
    }

    flight.tak.reset();
});

flight.landing();

import test from 'node:test';
import assert from 'node:assert';
import Flight from './flight.js';

const flight = new Flight();

flight.init({ takserver: true });
flight.takeoff();
flight.user();
flight.connection();

const stale = new Date(Date.now() - 60 * 60 * 1000).toISOString();
const fresh = new Date(Date.now() + 60 * 60 * 1000).toISOString();

test('PUT api/connection/1/feature - stale feature', async () => {
    try {
        const res = await flight.fetch('/api/connection/1/feature', {
            method: 'PUT',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                id: 'stale-feature',
                type: 'Feature',
                path: '/Retention/',
                properties: {
                    type: 'a-f-g',
                    how: 'm-g',
                    time: stale,
                    start: stale,
                    stale: stale,
                    callsign: 'Stale Feature',
                    center: [1, 1],
                },
                geometry: {
                    type: 'Point',
                    coordinates: [1, 1],
                },
            },
        }, true);

        assert.equal(res.body.id, 'stale-feature');
    } catch (err) {
        assert.ifError(err);
    }
});

test('PUT api/connection/1/feature - fresh feature', async () => {
    try {
        const res = await flight.fetch('/api/connection/1/feature', {
            method: 'PUT',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                id: 'fresh-feature',
                type: 'Feature',
                path: '/Retention/',
                properties: {
                    type: 'a-f-g',
                    how: 'm-g',
                    time: fresh,
                    start: fresh,
                    stale: fresh,
                    callsign: 'Fresh Feature',
                    center: [2, 2],
                },
                geometry: {
                    type: 'Point',
                    coordinates: [2, 2],
                },
            },
        }, true);

        assert.equal(res.body.id, 'fresh-feature');
    } catch (err) {
        assert.ifError(err);
    }
});

test('POST api/retention - connection feature action', async () => {
    try {
        const res = await flight.fetch('/api/retention', {
            method: 'POST',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                action: 'connection-feature',
            },
        }, true);

        assert.equal(res.body.name, 'connection-feature');
        assert.equal(res.body.status, 'success');
        assert.equal(res.body.deleted, 1);
        assert.equal(typeof res.body.duration, 'number');
        assert.ok(res.body.duration >= 0);
    } catch (err) {
        assert.ifError(err);
    }
});

test('GET api/connection/1/feature - only fresh remains', async () => {
    try {
        const res = await flight.fetch('/api/connection/1/feature', {
            method: 'GET',
            auth: {
                bearer: flight.token.admin,
            },
        }, true);

        assert.deepEqual(res.body, {
            total: 1,
            items: [{
                id: 'fresh-feature',
                type: 'Feature',
                path: '/Retention/',
                properties: {
                    type: 'a-f-g',
                    how: 'm-g',
                    time: fresh,
                    start: fresh,
                    stale: fresh,
                    center: [2, 2],
                    callsign: 'Fresh Feature',
                },
                geometry: {
                    type: 'Point',
                    coordinates: [2, 2, 0],
                },
            }],
        });
    } catch (err) {
        assert.ifError(err);
    }
});

const events: Record<string, string> = {};

for (const [name, ended] of [
    ['Expired Event', new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString()],
    ['Recently Closed Event', stale],
    ['Open Event', null],
] as Array<[string, string | null]>) {
    test(`POST api/core/event - ${name}`, async () => {
        try {
            const res = await flight.fetch('/api/core/event', {
                method: 'POST',
                auth: {
                    bearer: flight.token.admin,
                },
                body: {
                    name,
                    type: '10031000001213000000',
                    ended,
                    geometry: {
                        type: 'Point',
                        coordinates: [-105.2705, 40.015],
                    },
                    channels: [7],
                },
            }, true);

            events[name] = res.body.id;
        } catch (err) {
            assert.ifError(err);
        }
    });
}

test('PUT api/config - event retention days', async () => {
    try {
        await flight.fetch('/api/config', {
            method: 'PUT',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                'retention::event::days': 2,
            },
        }, true);
    } catch (err) {
        assert.ifError(err);
    }
});

test('POST api/retention - event action', async () => {
    try {
        const res = await flight.fetch('/api/retention', {
            method: 'POST',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                action: 'event',
            },
        }, true);

        assert.equal(res.body.name, 'event');
        assert.equal(res.body.status, 'success');
        assert.equal(res.body.deleted, 1);
    } catch (err) {
        assert.ifError(err);
    }
});

test('GET api/core/event - closed within retention & open remain', async () => {
    try {
        const res = await flight.fetch('/api/core/event', {
            method: 'GET',
            auth: {
                bearer: flight.token.admin,
            },
        }, true);

        assert.equal(res.body.total, 2);
        assert.deepEqual(
            res.body.items.map((event: { id: string }) => event.id).sort(),
            [events['Recently Closed Event'], events['Open Event']].sort(),
        );
    } catch (err) {
        assert.ifError(err);
    }
});

const DAY = 24 * 60 * 60 * 1000;
const sessions: Record<string, string> = {};
test('POST api/retention - session action removes sessions expired for more than a week', async () => {
    try {
        const models = flight.config!.models;
        const add = async (name: string, created: number, refresh: number | null): Promise<void> => {
            const session = await models.ProfileSession.generate({
                username: 'admin@example.com',
                created: new Date(Date.now() - created * DAY).toISOString(),
                ip: '127.0.0.1',
                refresh_expires: refresh === null ? null : new Date(Date.now() + refresh * DAY).toISOString(),
            });
            sessions[name] = session.id;
        };
        await add('expired 8 days ago', 40, -8);
        await add('expired 1 day ago', 40, -1);
        await add('still valid', 5, 25);
        await add('no refresh, old', 40, null);
        await add('no refresh, recent', 2, null);
        const res = await flight.fetch('/api/retention', {
            method: 'POST',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                action: 'session',
            },
        }, true);
        assert.equal(res.body.name, 'session');
        assert.equal(res.body.status, 'success');
        assert.equal(res.body.deleted, 2);
        const left = new Set((await models.ProfileSession.listFor('admin@example.com')).items.map((item) => item.id));
        assert.deepEqual(
            Object.keys(sessions).filter((name) => left.has(sessions[name])).sort(),
            ['expired 1 day ago', 'no refresh, recent', 'still valid'],
        );
    } catch (err) {
        assert.ifError(err);
    }
});
test('POST api/retention - session action with nothing expired', async () => {
    try {
        const res = await flight.fetch('/api/retention', {
            method: 'POST',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                action: 'session',
            },
        }, true);
        assert.equal(res.body.deleted, 0);
        assert.equal(res.body.message, 'No expired login sessions found');
    } catch (err) {
        assert.ifError(err);
    }
});
flight.landing();

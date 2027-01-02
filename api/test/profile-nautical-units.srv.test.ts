import test from 'node:test';
import assert from 'node:assert';
import Flight from './flight.js';

const flight = new Flight();

flight.init({ takserver: true });
flight.takeoff();
flight.user();

test('PUT api/config - nautical miles and knots can be the server defaults', async () => {
    try {
        const res = await flight.fetch('/api/config', {
            method: 'PUT',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                'display::distance': 'nautical mile',
                'display::speed': 'knots',
            },
        }, false);

        assert.deepEqual(res.body, {
            'display::distance': 'nautical mile',
            'display::speed': 'knots',
        });
    } catch (err) {
        assert.ifError(err);
    }
});

flight.user({ username: 'mariner', admin: false });

test('PATCH api/profile - a user takes the server defaults and can choose the units', async () => {
    try {
        const first = await flight.fetch('/api/profile', {
            method: 'GET',
            auth: {
                bearer: flight.token.mariner,
            },
        }, true);
        assert.equal(first.body.display_distance, 'nautical mile');
        assert.equal(first.body.display_speed, 'knots');

        for (const [distance, speed] of [['mile', 'mi/h'], ['nautical mile', 'knots']]) {
            const res = await flight.fetch('/api/profile', {
                method: 'PATCH',
                auth: {
                    bearer: flight.token.mariner,
                },
                body: {
                    display_distance: distance,
                    display_speed: speed,
                },
            }, true);
            assert.equal(res.body.display_distance, distance);
            assert.equal(res.body.display_speed, speed);
        }
    } catch (err) {
        assert.ifError(err);
    }
});

flight.landing();

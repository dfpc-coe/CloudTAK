import test from 'node:test';
import assert from 'node:assert';
import Flight from './flight.js';

const flight = new Flight();

flight.init({ takserver: true });
flight.takeoff();
flight.user();

test('GET api/config/display', async () => {
    try {
        const res = await flight.fetch('/api/config/display', {
            method: 'GET',
            auth: {
                bearer: flight.token.admin,
            },
        }, true);

        const { time_zone: _zones, ...rest } = res.body;
        assert.deepEqual(rest, {
            stale: {
                value: '10 Minutes',
                options: ['Immediate', '10 Minutes', '30 Minutes', '1 Hour', 'Never'],
            },
            distance: {
                value: 'mile',
                options: ['meter', 'kilometer', 'mile'],
            },
            elevation: {
                value: 'feet',
                options: ['meter', 'feet'],
            },
            area: {
                value: 'acre',
                options: ['square meter', 'square feet', 'acre', 'hectare'],
            },
            speed: {
                value: 'mi/h',
                options: ['m/s', 'km/h', 'mi/h'],
            },
            projection: {
                value: 'globe',
                options: ['mercator', 'globe'],
            },
            zoom: {
                value: 'conditional',
                options: ['always', 'conditional', 'never'],
            },
            style: {
                value: 'System Default',
                options: ['System Default', 'Light', 'Dark'],
            },
            coordinate: {
                value: 'dd',
                options: ['dd', 'dm', 'dms', 'mgrs', 'utm', 'bng'],
            },
            text: {
                value: 'Medium',
                options: ['Small', 'Medium', 'Large'],
            },
            icon_rotation: {
                value: true,
                options: [true, false],
            },
            radiation_dose: {
                value: 'sieverts',
                options: ['sieverts', 'rems'],
            },
            clock: {
                value: 'Device Default',
                options: ['Device Default', '12 Hour', '24 Hour'],
            },
        });

        // Every named zone is offered, after the two that are not named
        assert.equal(res.body.time_zone.value, 'Device Default');
        assert.deepEqual(res.body.time_zone.options.slice(0, 2), ['Device Default', 'UTC']);
        assert.ok(res.body.time_zone.options.includes('Pacific/Auckland'));
        assert.equal(new Set(res.body.time_zone.options).size, res.body.time_zone.options.length, 'no zone twice');
    } catch (err) {
        assert.ifError(err);
    }
});

test('PUT api/config', async () => {
    try {
        const res = await flight.fetch('/api/config', {
            method: 'PUT',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                'display::stale': '30 Minutes',
                'display::distance': 'kilometer',
                'display::elevation': 'meter',
                'display::area': 'hectare',
                'display::style': 'Light',
                'display::icon_rotation': false,
                'display::radiation_dose': 'rems',
            },
        }, false);

        assert.deepEqual(res.body, {
            'display::stale': '30 Minutes',
            'display::distance': 'kilometer',
            'display::elevation': 'meter',
            'display::area': 'hectare',
            'display::style': 'Light',
            'display::icon_rotation': false,
            'display::radiation_dose': 'rems',
        });
    } catch (err) {
        assert.ifError(err);
    }
});

test('GET api/config/display - icon_rotation false conversion', async () => {
    try {
        const res = await flight.fetch('/api/config/display', {
            method: 'GET',
            auth: {
                bearer: flight.token.admin,
            },
        }, true);

        assert.equal(res.body.icon_rotation.value, false, 'string "false" converted to boolean false');
    } catch (err) {
        assert.ifError(err);
    }
});

test('PUT api/config - reset icon_rotation to true', async () => {
    try {
        const res = await flight.fetch('/api/config', {
            method: 'PUT',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                'display::icon_rotation': true,
            },
        }, false);

        assert.deepEqual(res.body, {
            'display::icon_rotation': true,
        });
    } catch (err) {
        assert.ifError(err);
    }
});

test('GET api/config/display - icon_rotation true conversion', async () => {
    try {
        const res = await flight.fetch('/api/config/display', {
            method: 'GET',
            auth: {
                bearer: flight.token.admin,
            },
        }, true);

        assert.equal(res.body.icon_rotation.value, true, 'string "true" converted to boolean true');
    } catch (err) {
        assert.ifError(err);
    }
});

flight.user({
    username: 'defaults',
    admin: false,
});

test('GET api/profile', async () => {
    try {
        const res = await flight.fetch('/api/profile', {
            method: 'GET',
            auth: {
                bearer: flight.token.defaults,
            },
        }, true);

        assert.match(res.body.uuid, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
        delete res.body.uuid;
        assert.ok(res.body.last_login);
        delete res.body.last_login;
        assert.ok(res.body.created);
        delete res.body.created;
        assert.ok(res.body.updated);
        delete res.body.updated;

        assert.deepEqual(res.body, {
            active: false,
            username: 'defaults@example.com',
            tak_phone: '',
            tak_callsign: 'CloudTAK User',
            tak_remarks: 'CloudTAK User',
            tak_group: 'Orange',
            tak_role: 'Team Member',
            tak_type: 'a-f-G-E-V-C',
            tak_loc: null,
            tak_loc_freq: 2000,
            menu_order: [],
            icon_favorites: [],
            display_stale: '30 Minutes',
            display_distance: 'kilometer',
            display_elevation: 'meter',
            display_area: 'hectare',
            display_speed: 'mi/h',
            display_projection: 'globe',
            display_zoom: 'conditional',
            display_style: 'Light',
            display_coordinate: 'dd',
            display_text: 'Medium',
            display_icon_rotation: true,
            display_radiation_dose: 'rems',
            display_wakelock: 'Charging',
            display_time_zone: 'Device Default',
            display_clock: 'Device Default',
            notification_contact: true,
            notification_import: true,
            notification_alert: true,
            notification_medical: true,
            notification_mission: true,
            notification_chat: true,
            geometry_point_type: 'u-d-p',
            geometry_point_color: '#ff0000',
            geometry_point_icon: '',
            disabled: false,
            system_admin: false,
            agency_admin: [],
        });
    } catch (err) {
        assert.ifError(err);
    }
});

flight.landing();

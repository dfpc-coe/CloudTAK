import test from 'node:test';
import assert from 'node:assert';
import Flight from './flight.js';

const flight = new Flight();

flight.init({ takserver: true });
flight.takeoff();
flight.user();

test('GET: api/profile', async () => {
    try {
        const res = await flight.fetch('/api/profile', {
            method: 'GET',
            auth: {
                bearer: flight.token.admin,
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
            username: 'admin@example.com',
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
            display_stale: '10 Minutes',
            display_distance: 'mile',
            display_elevation: 'feet',
            display_area: 'acre',
            display_speed: 'mi/h',
            display_projection: 'globe',
            display_zoom: 'conditional',
            display_style: 'System Default',
            display_coordinate: 'dd',
            display_icon_rotation: true,
            display_text: 'Medium',
            display_radiation_dose: 'sieverts',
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
            system_admin: true,
            agency_admin: [],
        });
    } catch (err) {
        assert.ifError(err);
    }
});

test('PATCH: api/profile', async () => {
    try {
        const res = await flight.fetch('/api/profile', {
            method: 'PATCH',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                tak_callsign: 'Test Callsign',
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
            username: 'admin@example.com',
            tak_phone: '',
            tak_callsign: 'Test Callsign',
            tak_remarks: 'CloudTAK User',
            tak_group: 'Orange',
            tak_role: 'Team Member',
            tak_type: 'a-f-G-E-V-C',
            tak_loc: null,
            tak_loc_freq: 2000,
            menu_order: [],
            icon_favorites: [],
            display_stale: '10 Minutes',
            display_distance: 'mile',
            display_elevation: 'feet',
            display_area: 'acre',
            display_speed: 'mi/h',
            display_projection: 'globe',
            display_zoom: 'conditional',
            display_style: 'System Default',
            display_coordinate: 'dd',
            display_text: 'Medium',
            display_icon_rotation: true,
            display_radiation_dose: 'sieverts',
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
            system_admin: true,
            agency_admin: [],
        });
    } catch (err) {
        assert.ifError(err);
    }
});

test('PATCH: api/profile - Phone', async () => {
    try {
        const res = await flight.fetch('/api/profile', {
            method: 'PATCH',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                tak_phone: '5551234567',
            },
        }, true);

        assert.equal(res.body.tak_phone, '5551234567');
        assert.equal(res.body.tak_callsign, 'Test Callsign');
    } catch (err) {
        assert.ifError(err);
    }
});

test('PATCH: api/profile - Notification Types', async () => {
    try {
        const res = await flight.fetch('/api/profile', {
            method: 'PATCH',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                notification_contact: false,
            },
        }, true);

        assert.equal(res.body.notification_contact, false);
        assert.equal(res.body.notification_chat, true);

        const reset = await flight.fetch('/api/profile', {
            method: 'PATCH',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                notification_contact: true,
            },
        }, true);

        assert.equal(reset.body.notification_contact, true);
    } catch (err) {
        assert.ifError(err);
    }
});

test('PUT: api/config - Change Defaults', async () => {
    try {
        const res = await flight.fetch('/api/config', {
            method: 'PUT',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                'display::stale': 'Immediate',
                'display::distance': 'meter',
                'display::elevation': 'meter',
                'display::area': 'square meter',
                'display::speed': 'm/s',
                'display::projection': 'mercator',
                'display::zoom': 'always',
                'display::style': 'Dark',
                'display::coordinate': 'mgrs',
                'display::text': 'Large',
                'display::icon_rotation': false,
                'display::radiation_dose': 'rems',
            },
        }, true);

        assert.ok(res.body['display::stale']);
    } catch (err) {
        assert.ifError(err);
    }
});

flight.user({ username: 'configtest', admin: false });

test('GET: api/profile - New User / New Defaults', async () => {
    try {
        const res = await flight.fetch('/api/profile', {
            method: 'GET',
            auth: {
                bearer: flight.token.configtest,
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
            username: 'configtest@example.com',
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
            display_stale: 'Immediate',
            display_distance: 'meter',
            display_elevation: 'meter',
            display_area: 'square meter',
            display_speed: 'm/s',
            display_projection: 'mercator',
            display_zoom: 'always',
            display_style: 'Dark',
            display_coordinate: 'mgrs',
            display_text: 'Large',
            display_icon_rotation: false,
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

test('PATCH: api/profile - Icon Favorites', async () => {
    try {
        const res = await flight.fetch('/api/profile', {
            method: 'PATCH',
            auth: {
                bearer: flight.token.configtest,
            },
            body: {
                icon_favorites: ['iconset-uid:folder/icon', 'other-uid:icon'],
            },
        }, true);

        assert.deepEqual(res.body.icon_favorites, ['iconset-uid:folder/icon', 'other-uid:icon']);

        const get = await flight.fetch('/api/profile', {
            method: 'GET',
            auth: {
                bearer: flight.token.configtest,
            },
        }, true);

        assert.deepEqual(get.body.icon_favorites, ['iconset-uid:folder/icon', 'other-uid:icon']);

        const cleared = await flight.fetch('/api/profile', {
            method: 'PATCH',
            auth: {
                bearer: flight.token.configtest,
            },
            body: {
                icon_favorites: [],
            },
        }, true);

        assert.deepEqual(cleared.body.icon_favorites, []);
    } catch (err) {
        assert.ifError(err);
    }
});

test('PUT: api/config - the time zone and clock of the organisation reach a user who chose none', async () => {
    try {
        await flight.fetch('/api/config', {
            method: 'PUT',
            auth: { bearer: flight.token.admin },
            body: { 'display::time_zone': 'Pacific/Auckland', 'display::clock': '24 Hour' },
        }, true);
        const own = await flight.fetch('/api/profile', { method: 'GET', auth: { bearer: flight.token.configtest } }, true);
        assert.equal(own.body.display_time_zone, 'Pacific/Auckland');
        assert.equal(own.body.display_clock, '24 Hour');
        const other = await flight.fetch('/api/profile', { method: 'GET', auth: { bearer: flight.token.admin } }, true);
        assert.equal(other.body.display_time_zone, 'Pacific/Auckland', 'a user created before the setting is reached too');
    } catch (err) {
        assert.ifError(err);
    }
});
test('PATCH: api/profile - the user\'s own time zone and clock win over the organisation', async () => {
    try {
        const res = await flight.fetch('/api/profile', {
            method: 'PATCH',
            auth: { bearer: flight.token.configtest },
            body: { display_time_zone: 'UTC', display_clock: '12 Hour' },
        }, true);
        assert.equal(res.body.display_time_zone, 'UTC');
        assert.equal(res.body.display_clock, '12 Hour');
        const other = await flight.fetch('/api/profile', { method: 'GET', auth: { bearer: flight.token.admin } }, true);
        assert.equal(other.body.display_time_zone, 'Pacific/Auckland', 'nobody else changes');
        // A new organisation default does not override a choice
        await flight.fetch('/api/config', {
            method: 'PUT',
            auth: { bearer: flight.token.admin },
            body: { 'display::time_zone': 'America/Denver' },
        }, true);
        const again = await flight.fetch('/api/profile', { method: 'GET', auth: { bearer: flight.token.configtest } }, true);
        assert.equal(again.body.display_time_zone, 'UTC');
    } catch (err) {
        assert.ifError(err);
    }
});
test('PATCH: api/profile and PUT: api/config - an unknown time zone or clock is refused', async () => {
    try {
        const profile = await flight.fetch('/api/profile', {
            method: 'PATCH',
            auth: { bearer: flight.token.configtest },
            body: { display_time_zone: 'Mars/Olympus_Mons' },
        }, false);
        assert.equal(profile.status, 400);
        const config = await flight.fetch('/api/config', {
            method: 'PUT',
            auth: { bearer: flight.token.admin },
            body: { 'display::time_zone': 'Mars/Olympus_Mons' },
        }, false);
        assert.equal(config.status, 400);
        const clock = await flight.fetch('/api/profile', {
            method: 'PATCH',
            auth: { bearer: flight.token.configtest },
            body: { display_clock: '13 Hour' },
        }, false);
        assert.equal(clock.status, 400);
        const after = await flight.fetch('/api/profile', { method: 'GET', auth: { bearer: flight.token.configtest } }, true);
        assert.equal(after.body.display_time_zone, 'UTC', 'nothing was stored');
    } catch (err) {
        assert.ifError(err);
    }
});

flight.landing();

import test from 'node:test';
import assert from 'node:assert';
import jwt from 'jsonwebtoken';
import Flight from './flight.js';

const flight = new Flight();

flight.init({ takserver: true });
flight.takeoff();
flight.user();
flight.user({ username: 'owner', admin: false });
flight.user({ username: 'agency', admin: false });

const DENIED = 'You don\'t have permission to access this resource';

function basemap(name: string, scope: string) {
    return {
        name,
        scope,
        url: 'https://test.com/test/{z}/{x}/{y}',
        protocol: 'zxy',
    };
}

async function call(token: string, method: string, url: string, body?: object) {
    return await flight.fetch(url, {
        method,
        auth: { bearer: flight.token[token] },
        body,
    }, false);
}

test('Setup: Agency Admin', async () => {
    await flight.config!.models.Profile.commit('agency@example.com', {
        agency_admin: [7],
    });

    flight.token.agency = jwt.sign({ access: 'agency', email: 'agency@example.com' }, 'coe-wildland-fire');
});

test('Basemap: Setup', async () => {
    const owner = await call('owner', 'POST', '/api/basemap', basemap('Owner Private', 'user'));
    assert.equal(owner.body.id, 1);
    assert.equal(owner.body.username, 'owner@example.com');

    const admin = await call('admin', 'POST', '/api/basemap', basemap('Admin Private', 'user'));
    assert.equal(admin.body.id, 2);
    assert.equal(admin.body.username, 'admin@example.com');

    const server = await call('admin', 'POST', '/api/basemap', basemap('Server', 'server'));
    assert.equal(server.body.id, 3);
    assert.equal(server.body.username, null);
});

test('Basemap: Agency Admin cannot read another user\'s private basemap', async () => {
    for (const id of [1, 2]) {
        const res = await call('agency', 'GET', `/api/basemap/${id}`);
        assert.equal(res.status, 400);
        assert.equal(res.body.message, DENIED);
    }

    const server = await call('agency', 'GET', '/api/basemap/3');
    assert.equal(server.status, 200);
});

test('Basemap: Agency Admin cannot edit another user\'s private basemap', async () => {
    for (const id of [1, 2]) {
        const res = await call('agency', 'PATCH', `/api/basemap/${id}`, {
            url: 'https://changed.com/test/{z}/{x}/{y}',
        });
        assert.equal(res.status, 400);
        assert.equal(res.body.message, DENIED);
    }

    const owner = await call('owner', 'GET', '/api/basemap/1');
    assert.equal(owner.body.url, 'https://test.com/test/{z}/{x}/{y}');
});

test('Basemap: Agency Admin cannot take over another user\'s private basemap', async () => {
    const res = await call('agency', 'PATCH', '/api/basemap/1', { scope: 'user' });
    assert.equal(res.status, 400);
    assert.equal(res.body.message, DENIED);

    const owner = await call('owner', 'GET', '/api/basemap/1');
    assert.equal(owner.status, 200);
    assert.equal(owner.body.username, 'owner@example.com');
});

test('Basemap: Agency Admin cannot edit or delete a server basemap', async () => {
    const patch = await call('agency', 'PATCH', '/api/basemap/3', { name: 'Changed' });
    assert.equal(patch.status, 400);
    assert.equal(patch.body.message, 'Only System Admin can edit Server Resources');

    const del = await call('agency', 'DELETE', '/api/basemap/3');
    assert.equal(del.status, 400);
    assert.equal(del.body.message, 'Only System Admin can edit Server Resources');
});

test('Basemap: Agency Admin cannot create a server basemap', async () => {
    const res = await call('agency', 'POST', '/api/basemap', basemap('Agency Server', 'server'));
    assert.equal(res.status, 400);
    assert.equal(res.body.message, 'Only Server Admins can create Server scoped basemaps');
});

test('Basemap: Agency Admin manages their own basemap', async () => {
    const created = await call('agency', 'POST', '/api/basemap', basemap('Agency Private', 'user'));
    assert.equal(created.status, 200);
    assert.equal(created.body.id, 4);
    assert.equal(created.body.username, 'agency@example.com');

    const patch = await call('agency', 'PATCH', '/api/basemap/4', { name: 'Agency Renamed' });
    assert.equal(patch.status, 200);
    assert.equal(patch.body.name, 'Agency Renamed');
    assert.equal(patch.body.username, 'agency@example.com');
});

test('Basemap: Agency Admin cannot nest under another user\'s private basemap', async () => {
    const res = await call('agency', 'PATCH', '/api/basemap/4', { parent: 1 });
    assert.equal(res.status, 400);
    assert.equal(res.body.message, 'You don\'t have permission to access the parent resource');

    const server = await call('agency', 'PATCH', '/api/basemap/4', { parent: 3 });
    assert.equal(server.status, 200);
    assert.equal(server.body.parent, 3);
});

test('Basemap: Agency Admin cannot delete another user\'s private basemap', async () => {
    for (const id of [1, 2]) {
        const res = await call('agency', 'DELETE', `/api/basemap/${id}`);
        assert.equal(res.status, 400);
        assert.equal(res.body.message, DENIED);
    }

    const owner = await call('owner', 'GET', '/api/basemap/1');
    assert.equal(owner.status, 200);
});

test('Basemap: Agency Admin deletes their own basemap', async () => {
    const res = await call('agency', 'DELETE', '/api/basemap/4');
    assert.equal(res.status, 200);
});

test('Basemap: System Admin manages another user\'s private basemap', async () => {
    const get = await call('admin', 'GET', '/api/basemap/1');
    assert.equal(get.status, 200);

    const patch = await call('admin', 'PATCH', '/api/basemap/1', { name: 'Admin Renamed' });
    assert.equal(patch.status, 200);
    assert.equal(patch.body.username, 'owner@example.com');

    const del = await call('admin', 'DELETE', '/api/basemap/1');
    assert.equal(del.status, 200);
});

test('Iconset: Setup', async () => {
    const owner = await call('owner', 'POST', '/api/iconset', {
        uid: 'aaaaaaaa-0000-4000-8000-000000000001',
        version: 1,
        name: 'Owner Private',
        scope: 'user',
    });
    assert.equal(owner.status, 200);
    assert.equal(owner.body.username, 'owner@example.com');

    const server = await call('admin', 'POST', '/api/iconset', {
        uid: 'aaaaaaaa-0000-4000-8000-000000000002',
        version: 1,
        name: 'Server',
        scope: 'server',
    });
    assert.equal(server.status, 200);
    assert.equal(server.body.username, null);
});

test('Iconset: Agency Admin cannot read another user\'s private iconset', async () => {
    const res = await call('agency', 'GET', '/api/iconset/aaaaaaaa-0000-4000-8000-000000000001');
    assert.equal(res.status, 400);
    assert.equal(res.body.message, DENIED);

    const server = await call('agency', 'GET', '/api/iconset/aaaaaaaa-0000-4000-8000-000000000002');
    assert.equal(server.status, 200);
});

test('Iconset: Agency Admin cannot edit or delete another user\'s private iconset', async () => {
    const patch = await call('agency', 'PATCH', '/api/iconset/aaaaaaaa-0000-4000-8000-000000000001', { default_group: 'changed' });
    assert.equal(patch.status, 400);
    assert.equal(patch.body.message, DENIED);

    const icon = await call('agency', 'POST', '/api/iconset/aaaaaaaa-0000-4000-8000-000000000001/icon', {
        name: 'icon.png',
        data: 'data:image/png;base64,AAAA',
    });
    assert.equal(icon.status, 400);
    assert.equal(icon.body.message, DENIED);

    const del = await call('agency', 'DELETE', '/api/iconset/aaaaaaaa-0000-4000-8000-000000000001');
    assert.equal(del.status, 400);
    assert.equal(del.body.message, DENIED);

    const owner = await call('owner', 'GET', '/api/iconset/aaaaaaaa-0000-4000-8000-000000000001');
    assert.equal(owner.status, 200);
    assert.equal(owner.body.default_group, null);
});

test('Iconset: Agency Admin cannot edit or delete a server iconset', async () => {
    const patch = await call('agency', 'PATCH', '/api/iconset/aaaaaaaa-0000-4000-8000-000000000002', { default_group: 'changed' });
    assert.equal(patch.status, 400);
    assert.equal(patch.body.message, 'Only System Admin can edit Server Resource');

    const del = await call('agency', 'DELETE', '/api/iconset/aaaaaaaa-0000-4000-8000-000000000002');
    assert.equal(del.status, 400);
    assert.equal(del.body.message, 'Only System Admin can edit Server Resource');
});

test('Iconset: Agency Admin cannot create a server iconset', async () => {
    const explicit = await call('agency', 'POST', '/api/iconset', {
        uid: 'aaaaaaaa-0000-4000-8000-000000000003',
        version: 1,
        name: 'Agency Server',
        scope: 'server',
    });
    assert.equal(explicit.status, 400);
    assert.equal(explicit.body.message, 'Only Server Admins can create Server scoped iconsets');

    const omitted = await call('agency', 'POST', '/api/iconset', {
        uid: 'aaaaaaaa-0000-4000-8000-000000000003',
        version: 1,
        name: 'Agency Private',
    });
    assert.equal(omitted.status, 200);
    assert.equal(omitted.body.username, 'agency@example.com');
});

test('Iconset: Agency Admin manages their own iconset', async () => {
    const patch = await call('agency', 'PATCH', '/api/iconset/aaaaaaaa-0000-4000-8000-000000000003', { default_group: 'changed' });
    assert.equal(patch.status, 200);
    assert.equal(patch.body.default_group, 'changed');

    const del = await call('agency', 'DELETE', '/api/iconset/aaaaaaaa-0000-4000-8000-000000000003');
    assert.equal(del.status, 200);
});

test('Iconset: System Admin manages another user\'s private iconset', async () => {
    const get = await call('admin', 'GET', '/api/iconset/aaaaaaaa-0000-4000-8000-000000000001');
    assert.equal(get.status, 200);

    const del = await call('admin', 'DELETE', '/api/iconset/aaaaaaaa-0000-4000-8000-000000000001');
    assert.equal(del.status, 200);
});

flight.landing();

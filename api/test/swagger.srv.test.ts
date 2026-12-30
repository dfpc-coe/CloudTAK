import test from 'node:test';
import assert from 'node:assert';
import Flight from './flight.js';

const flight = new Flight();

flight.init({ takserver: true });
flight.takeoff();
flight.user();

test('GET: api/swagger', async () => {
    try {
        const res = await flight.fetch('/api/swagger', {
            method: 'GET',
            auth: {
                bearer: flight.token.admin,
            },
        }, true);

        assert.ok(res.body.info);
        assert.equal(res.body.info.title, 'CloudTAK API');
    } catch (err) {
        assert.ifError(err);
    }
});

test('GET: api/openapi - operation level security', async () => {
    try {
        const res = await flight.fetch('/api/openapi', {
            method: 'GET',
            auth: { bearer: flight.token.admin },
        }, true);

        assert.equal(res.body.security, undefined);
        assert.deepEqual(res.body.paths['/api/profile'].get.security, [{ bearerAuth: [] }]);
        assert.ok(res.body.components.securitySchemes.layerAuth);
        assert.ok(res.body.components.securitySchemes.connectionAuth);
        assert.deepEqual(res.body.paths['/api/core/device'].get.security, [
            { layerAuth: ['device:read'] },
            { connectionAuth: ['device:read'] },
            { bearerAuth: [] },
        ]);

        assert.deepEqual(res.body.paths['/api/search/forward'].get.security, [
            { layerAuth: ['search:read'] },
            { bearerAuth: [] },
        ]);
        assert.deepEqual(res.body.paths['/api/search/suggest'].get.security, [
            { layerAuth: ['search:read'] },
            { bearerAuth: [] },
        ]);

        assert.deepEqual(res.body.paths['/api/config'].put.security, [{ bearerAuth: ['admin'] }]);
        assert.deepEqual(res.body.paths['/api/login'].post.security, []);
        assert.deepEqual(res.body.paths['/api/iconset/{:iconset}'].get.security, [
            { bearerAuth: [] },
            { bearerQueryAuth: [] },
        ]);
        assert.deepEqual(res.body.paths['/api/layer/{:layerid}/cot'].post.security, [{ layerAuth: [] }]);
    } catch (err) {
        assert.ifError(err);
    }
});

test('GET: api/openapi - every Mission route declares its Layer token permissions', async () => {
    const res = await flight.fetch('/api/openapi', {
        method: 'GET',
        auth: { bearer: flight.token.admin },
    }, true);

    const declared: Record<string, Array<string> | null> = {};

    for (const path of Object.keys(res.body.paths).sort()) {
        if (!path.startsWith('/api/marti/mission')) continue;

        for (const method of Object.keys(res.body.paths[path])) {
            const security: Array<Record<string, Array<string>>> = res.body.paths[path][method].security;
            const layer = security.find((scheme) => scheme.layerAuth);

            declared[`${method.toUpperCase()} ${path}`] = layer ? layer.layerAuth : null;
        }
    }

    // null: users only. A Mission route added without an entry here fails this test
    assert.deepEqual(declared, {
        'POST /api/marti/mission': ['mission:create'],
        'GET /api/marti/mission': ['mission:read'],
        'GET /api/marti/missions/{:guid}': ['mission:read'],
        'DELETE /api/marti/missions/{:guid}': ['mission:delete'],
        'PATCH /api/marti/missions/{:guid}': ['mission:update'],
        'GET /api/marti/missions/{:guid}/archive': ['mission:read'],
        'GET /api/marti/missions/{:guid}/changes': ['mission:read'],
        'GET /api/marti/missions/{:guid}/contacts': ['mission:read', 'mission-user:read'],
        'GET /api/marti/missions/{:guid}/cot': ['mission:read', 'mission-feature:read'],
        'PUT /api/marti/missions/{:guid}/cot': ['mission:read', 'mission-feature:create'],
        'DELETE /api/marti/missions/{:guid}/cot/{:uid}': ['mission:read', 'mission-feature:delete'],
        'GET /api/marti/missions/{:guid}/invite': ['mission:read', 'mission-user:read'],
        'POST /api/marti/missions/{:guid}/invite': ['mission:read', 'mission-user:create'],
        'DELETE /api/marti/missions/{:guid}/invite': ['mission:read', 'mission-user:delete'],
        'GET /api/marti/missions/{:guid}/layer': ['mission:read', 'mission-layer:read'],
        'POST /api/marti/missions/{:guid}/layer': ['mission:read', 'mission-layer:create'],
        'GET /api/marti/missions/{:guid}/layer/{:layerid}': ['mission:read', 'mission-layer:read'],
        'PATCH /api/marti/missions/{:guid}/layer/{:uid}': ['mission:read', 'mission-layer:update'],
        'DELETE /api/marti/missions/{:guid}/layer/{:uid}': ['mission:read', 'mission-layer:delete'],
        'PUT /api/marti/missions/{:guid}/layer/{:uid}/cot': ['mission:read', 'mission-layer:update'],
        'DELETE /api/marti/missions/{:guid}/layer/{:uid}/cot/{:cotuid}': ['mission:read', 'mission-layer:update'],
        'GET /api/marti/missions/{:guid}/log': ['mission:read', 'mission-log:read'],
        'POST /api/marti/missions/{:guid}/log': ['mission:read', 'mission-log:create'],
        'PATCH /api/marti/missions/{:guid}/log/{:logid}': ['mission:read', 'mission-log:update'],
        'DELETE /api/marti/missions/{:guid}/log/{:log}': ['mission:read', 'mission-log:delete'],
        'GET /api/marti/missions/{:guid}/property': ['mission:read'],
        'PUT /api/marti/missions/{:guid}/property': ['mission:update'],
        'DELETE /api/marti/missions/{:guid}/property': ['mission:update'],
        'GET /api/marti/missions/{:guid}/property/{:key}': ['mission:read'],
        'DELETE /api/marti/missions/{:guid}/property/{:key}': ['mission:update'],
        'GET /api/marti/missions/{:guid}/qr': ['mission:read'],
        'GET /api/marti/missions/{:guid}/role': ['mission:read', 'mission-user:read'],
        'PUT /api/marti/missions/{:guid}/role': ['mission:read', 'mission-user:update'],
        'GET /api/marti/missions/{:guid}/subscriptions': ['mission:read', 'mission-user:read'],
        'GET /api/marti/missions/{:guid}/subscriptions/roles': ['mission:read', 'mission-user:read'],
        'PUT /api/marti/missions/{:guid}/upload': null,
        'POST /api/marti/missions/{:guid}/upload': ['mission:read', 'mission-file:create'],
        'DELETE /api/marti/missions/{:guid}/upload/{:hash}': ['mission:read', 'mission-file:delete'],
        'DELETE /api/marti/missions/{:guid}/user': ['mission:read', 'mission-user:delete'],
    });
});

flight.landing();

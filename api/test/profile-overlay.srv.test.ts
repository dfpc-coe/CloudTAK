import test from 'node:test';
import assert from 'node:assert';
import Flight from './flight.js';
import Sinon from 'sinon';
import { S3Client, HeadObjectCommand } from '@aws-sdk/client-s3';
import type { IncomingMessage, ServerResponse } from 'node:http';

const flight = new Flight();

flight.init({ takserver: true });
flight.takeoff();
flight.user();

test('GET: api/profile/overlay - empty', async () => {
    try {
        const res = await flight.fetch('/api/profile/overlay', {
            method: 'GET',
            auth: {
                bearer: flight.token.admin,
            },
        }, true);

        assert.deepEqual(res.body, {
            removed: [],
            total: 0,
            items: [],
            available: {
                terrain: false,
                snapping: false,
            },
        });
    } catch (err) {
        assert.ifError(err);
    }
});

test('GET: api/profile/overlay - profile mode, S3 present -> kept in items', async () => {
    let stub: Sinon.SinonStub | undefined;

    try {
        const post = await flight.fetch('/api/profile/overlay', {
            method: 'POST',
            auth: { bearer: flight.token.admin },
            body: {
                name: 'Kept Profile Overlay',
                mode: 'profile',
                url: '/profile/admin@example.com/kept.pmtiles',
            },
        }, false);

        assert.equal(post.status, 200, `POST overlay failed: ${JSON.stringify(post.body)}`);

        stub = Sinon.stub(S3Client.prototype, 'send').callsFake((command) => {
            if (command instanceof HeadObjectCommand) return Promise.resolve({});
            throw new Error(`Unexpected S3 command: ${command.constructor.name}`);
        });

        const res = await flight.fetch('/api/profile/overlay', {
            method: 'GET',
            auth: { bearer: flight.token.admin },
        }, true);

        assert.equal(res.body.total, 1);
        assert.equal(res.body.items.length, 1);
        assert.equal(res.body.removed.length, 0);
        assert.equal(res.body.items[0].name, 'Kept Profile Overlay');
        // No PMTiles server in tests - an unresolvable document must not drop the overlay
        assert.equal(res.body.items[0].tilejson, null);

        stub.restore();
        stub = undefined;

        // Explicit cleanup so subsequent tests start with an empty list
        await flight.fetch(`/api/profile/overlay?id=${post.body.id}`, {
            method: 'DELETE',
            auth: { bearer: flight.token.admin },
        }, false);
    } catch (err) {
        assert.ifError(err);
    } finally {
        stub?.restore();
        Sinon.restore();
    }
});

test('POST: api/profile/overlay - existing url -> patched in place', async () => {
    try {
        const first = await flight.fetch('/api/profile/overlay', {
            method: 'POST',
            auth: { bearer: flight.token.admin },
            body: {
                name: 'Idempotent Overlay',
                mode: 'profile',
                url: '/profile/admin@example.com/idempotent.pmtiles',
            },
        }, true);

        const second = await flight.fetch('/api/profile/overlay', {
            method: 'POST',
            auth: { bearer: flight.token.admin },
            body: {
                name: 'Idempotent Overlay Renamed',
                mode: 'profile',
                opacity: 0.5,
                visible: false,
                url: `${flight.base}/profile/admin@example.com/idempotent.pmtiles`,
            },
        }, true);

        assert.equal(second.body.id, first.body.id);
        assert.equal(second.body.name, 'Idempotent Overlay Renamed');
        assert.equal(second.body.opacity, 0.5);
        assert.equal(second.body.visible, false);
        assert.equal(second.body.url, '/profile/admin@example.com/idempotent.pmtiles');
        assert.equal(second.body.created, first.body.created);

        const mismatch = await flight.fetch('/api/profile/overlay', {
            method: 'POST',
            auth: { bearer: flight.token.admin },
            body: {
                name: 'Idempotent Overlay',
                mode: 'data',
                mode_id: '1',
                url: '/profile/admin@example.com/idempotent.pmtiles',
            },
        }, false);

        assert.equal(mismatch.status, 400, `Expected 400 but got: ${JSON.stringify(mismatch.body)}`);
        assert.equal(mismatch.body.message, 'Overlay already exists with mode "profile" - mode cannot be changed');

        await flight.fetch(`/api/profile/overlay?id=${first.body.id}`, {
            method: 'DELETE',
            auth: { bearer: flight.token.admin },
        }, true);
    } catch (err) {
        assert.ifError(err);
    }
});

test('GET: api/profile/overlay - profile mode, S3 absent -> moved to removed', async () => {
    let stub: Sinon.SinonStub | undefined;

    try {
        const post = await flight.fetch('/api/profile/overlay', {
            method: 'POST',
            auth: { bearer: flight.token.admin },
            body: {
                name: 'Missing Profile Overlay',
                mode: 'profile',
                url: '/profile/admin@example.com/gone.pmtiles',
            },
        }, false);

        assert.equal(post.status, 200, `POST overlay failed: ${JSON.stringify(post.body)}`);

        const notFound = new Error('Object not found');
        notFound.name = 'NotFound';

        stub = Sinon.stub(S3Client.prototype, 'send').callsFake((command) => {
            if (command instanceof HeadObjectCommand) return Promise.reject(notFound);
            throw new Error(`Unexpected S3 command: ${command.constructor.name}`);
        });

        const res = await flight.fetch('/api/profile/overlay', {
            method: 'GET',
            auth: { bearer: flight.token.admin },
        }, true);

        assert.equal(res.body.total, 0);
        assert.equal(res.body.items.length, 0);
        assert.equal(res.body.removed.length, 1);
        assert.equal(res.body.removed[0].name, 'Missing Profile Overlay');
    } catch (err) {
        assert.ifError(err);
    } finally {
        stub?.restore();
        Sinon.restore();
    }
});

test('GET: api/profile/overlay - profile mode, S3 error -> kept in items', async () => {
    let stub: Sinon.SinonStub | undefined;

    try {
        const post = await flight.fetch('/api/profile/overlay', {
            method: 'POST',
            auth: { bearer: flight.token.admin },
            body: {
                name: 'Unverifiable Profile Overlay',
                mode: 'profile',
                url: '/profile/admin@example.com/unverifiable.pmtiles',
            },
        }, false);

        assert.equal(post.status, 200, `POST overlay failed: ${JSON.stringify(post.body)}`);

        const forbidden = Object.assign(new Error('UnknownError'), {
            name: '403',
            $metadata: { httpStatusCode: 403 },
        });

        stub = Sinon.stub(S3Client.prototype, 'send').callsFake((command) => {
            if (command instanceof HeadObjectCommand) return Promise.reject(forbidden);
            throw new Error(`Unexpected S3 command: ${command.constructor.name}`);
        });

        const res = await flight.fetch('/api/profile/overlay', {
            method: 'GET',
            auth: { bearer: flight.token.admin },
        }, true);

        assert.equal(res.body.removed.length, 0);
        assert.equal(res.body.total, 1);
        assert.equal(res.body.items.length, 1);
        assert.equal(res.body.items[0].name, 'Unverifiable Profile Overlay');

        const del = await flight.fetch(`/api/profile/overlay?id=${res.body.items[0].id}`, {
            method: 'DELETE',
            auth: { bearer: flight.token.admin },
        }, true);

        assert.equal(del.status, 200);
    } catch (err) {
        assert.ifError(err);
    } finally {
        stub?.restore();
        Sinon.restore();
    }
});

test('GET: api/profile/overlay - data mode, S3 absent -> moved to removed', async () => {
    let stub: Sinon.SinonStub | undefined;

    try {
        const post = await flight.fetch('/api/profile/overlay', {
            method: 'POST',
            auth: { bearer: flight.token.admin },
            body: {
                name: 'Missing Data Overlay',
                mode: 'data',
                mode_id: 'layer-1',
                url: '/data/layer-1/mydata.pmtiles',
            },
        }, false);

        assert.equal(post.status, 200, `POST overlay failed: ${JSON.stringify(post.body)}`);

        const notFound = new Error('Object not found');
        notFound.name = 'NotFound';

        stub = Sinon.stub(S3Client.prototype, 'send').callsFake((command) => {
            if (command instanceof HeadObjectCommand) return Promise.reject(notFound);
            throw new Error(`Unexpected S3 command: ${command.constructor.name}`);
        });

        const res = await flight.fetch('/api/profile/overlay', {
            method: 'GET',
            auth: { bearer: flight.token.admin },
        }, true);

        assert.equal(res.body.total, 0);
        assert.equal(res.body.items.length, 0);
        assert.equal(res.body.removed.length, 1);
        assert.equal(res.body.removed[0].name, 'Missing Data Overlay');
    } catch (err) {
        assert.ifError(err);
    } finally {
        stub?.restore();
        Sinon.restore();
    }
});

test('POST: api/basemap - for overlay tests', async () => {
    try {
        const res = await flight.fetch('/api/basemap', {
            method: 'POST',
            auth: { bearer: flight.token.admin },
            body: {
                name: 'Overlay Test Basemap',
                url: 'https://tiles.example.com/basemap/{z}/{x}/{y}',
                protocol: 'zxy',
                type: 'raster-dem',
                encoding: 'terrarium',
                attribution: 'Overlay Test Attribution',
                sharing_enabled: false,
            },
        }, true);

        assert.equal(res.body.id, 1);
    } catch (err) {
        assert.ifError(err);
    }
});

test('GET: api/profile/overlay - basemap mode, basemap present -> kept in items', async () => {
    try {
        const post = await flight.fetch('/api/profile/overlay', {
            method: 'POST',
            auth: { bearer: flight.token.admin },
            body: {
                name: 'Kept Basemap Overlay',
                mode: 'basemap',
                mode_id: '1',
                url: 'https://tiles.example.com/basemap/{z}/{x}/{y}',
            },
        }, true);

        assert.equal(post.body.name, 'Kept Basemap Overlay');

        const res = await flight.fetch('/api/profile/overlay', {
            method: 'GET',
            auth: { bearer: flight.token.admin },
        }, true);

        assert.equal(res.body.total, 1);
        assert.equal(res.body.items.length, 1);
        assert.equal(res.body.removed.length, 0);
        assert.equal(res.body.items[0].name, 'Kept Basemap Overlay');
        // basemap overlays carry TileJSON actions
        assert.ok(res.body.items[0].actions);
        assert.equal(res.body.items[0].encoding, 'terrarium');
        assert.equal(res.body.items[0].attribution, 'Overlay Test Attribution');

        // TileJSON is derived from the basemap and carries no session token
        assert.deepEqual(res.body.items[0].tilejson, {
            tilejson: '3.0.0',
            version: '1.0.0',
            name: 'Overlay Test Basemap',
            description: '',
            scheme: 'xyz',
            type: 'raster-dem',
            bounds: [-180, -90, 180, 90],
            center: [0, 0, 8],
            attribution: 'Overlay Test Attribution',
            tileSize: 256,
            minzoom: 0,
            maxzoom: 16,
            tiles: [`${flight.base}/tiles/basemap/1/tiles/{z}/{x}/{y}`],
        });

        const single = await flight.fetch(`/api/profile/overlay/${post.body.id}`, {
            method: 'GET',
            auth: { bearer: flight.token.admin },
        }, true);

        assert.deepEqual(single.body.tilejson, res.body.items[0].tilejson);
    } catch (err) {
        assert.ifError(err);
    }
});

test('POST: api/profile/overlay - second basemap mode rejected -> only one basemap allowed', async () => {
    try {
        // A basemap overlay ("Kept Basemap Overlay") already exists from the previous test
        const post = await flight.fetch('/api/profile/overlay', {
            method: 'POST',
            auth: { bearer: flight.token.admin },
            body: {
                name: 'Second Basemap Overlay',
                mode: 'basemap',
                mode_id: '1',
                url: 'https://tiles.example.com/basemap-second/{z}/{x}/{y}',
            },
        }, false);

        assert.equal(post.status, 400, `Expected 400 but got: ${JSON.stringify(post.body)}`);
        assert.equal(post.body.message, 'A basemap overlay already exists - only a single basemap is allowed');

        // Ensure the rejected basemap was not persisted
        const res = await flight.fetch('/api/profile/overlay', {
            method: 'GET',
            auth: { bearer: flight.token.admin },
        }, true);

        assert.equal(res.body.items.filter((item: { mode: string }) => item.mode === 'basemap').length, 1);
    } catch (err) {
        assert.ifError(err);
    }
});

test('GET: api/profile/overlay - basemap mode, basemap deleted -> moved to removed', async () => {
    try {
        // Delete the basemap created in the previous test; the overlay still references id=1
        await flight.fetch('/api/basemap/1', {
            method: 'DELETE',
            auth: { bearer: flight.token.admin },
        }, false);

        const res = await flight.fetch('/api/profile/overlay', {
            method: 'GET',
            auth: { bearer: flight.token.admin },
        }, true);

        assert.equal(res.body.total, 0);
        assert.equal(res.body.items.length, 0);
        assert.equal(res.body.removed.length, 1);
        assert.equal(res.body.removed[0].name, 'Kept Basemap Overlay');
    } catch (err) {
        assert.ifError(err);
    }
});

test('GET: api/profile/overlay - mission mode, access denied -> moved to removed', async () => {
    try {
        // Mock subscribe (PUT) so the POST overlay succeeds
        flight.tak.mockMarti.push(async (request: IncomingMessage, response: ServerResponse) => {
            if (!request.method || !request.url) return false;
            if (request.method === 'PUT' && request.url.includes('/Marti/api/missions/test-mission/subscription')) {
                response.setHeader('Content-Type', 'application/json');
                response.write(JSON.stringify({
                    version: '3',
                    type: 'com.bbn.marti.sync.model.MissionSubscription',
                    data: {
                        clientUid: 'ANDROID-CloudTAK-admin@example.com',
                        username: 'admin',
                        createTime: '2024-01-01T00:00:00Z',
                        role: {
                            type: 'MISSION_SUBSCRIBER',
                            permissions: [],
                        },
                    },
                }));
                response.end();
                return true;
            }
            return false;
        });

        const post = await flight.fetch('/api/profile/overlay', {
            method: 'POST',
            auth: { bearer: flight.token.admin },
            body: {
                name: 'Denied Mission Overlay',
                mode: 'mission',
                mode_id: 'test-mission',
                url: 'https://tak.example.com/Marti/api/missions/test-mission',
            },
        }, false);

        assert.equal(post.status, 200, `POST overlay failed: ${JSON.stringify(post.body)}`);

        // Reset and set up access mock that denies access (empty data array)
        flight.tak.reset();
        flight.tak.mockMarti.push(async (request: IncomingMessage, response: ServerResponse) => {
            if (!request.method || !request.url) return false;
            if (request.method === 'GET' && request.url.includes('/Marti/api/missions/test-mission')) {
                response.setHeader('Content-Type', 'application/json');
                response.write(JSON.stringify({
                    version: '3',
                    type: 'com.bbn.marti.sync.model.Mission',
                    data: [],
                }));
                response.end();
                return true;
            }
            return false;
        });

        const res = await flight.fetch('/api/profile/overlay', {
            method: 'GET',
            auth: { bearer: flight.token.admin },
        }, true);

        assert.equal(res.body.total, 0);
        assert.equal(res.body.items.length, 0);
        assert.equal(res.body.removed.length, 1);
        assert.equal(res.body.removed[0].name, 'Denied Mission Overlay');
    } catch (err) {
        assert.ifError(err);
    } finally {
        flight.tak.reset();
    }
});

test('POST: api/profile/overlay - new overlays stack on top & basemaps stay pinned', async () => {
    const created: Array<number> = [];

    try {
        const first = await flight.fetch('/api/profile/overlay', {
            method: 'POST',
            auth: { bearer: flight.token.admin },
            body: {
                name: 'Stack First',
                mode: 'profile',
                url: '/profile/admin@example.com/stack-first.pmtiles',
            },
        }, true);
        created.push(first.body.id);

        const second = await flight.fetch('/api/profile/overlay', {
            method: 'POST',
            auth: { bearer: flight.token.admin },
            body: {
                name: 'Stack Second',
                mode: 'profile',
                url: '/profile/admin@example.com/stack-second.pmtiles',
            },
        }, true);
        created.push(second.body.id);

        assert.ok(first.body.pos >= 0);
        assert.equal(second.body.pos, first.body.pos + 1);

        const basemap = await flight.fetch('/api/basemap', {
            method: 'POST',
            auth: { bearer: flight.token.admin },
            body: {
                name: 'Pinned Basemap',
                url: 'https://tiles.example.com/pinned/{z}/{x}/{y}',
                protocol: 'zxy',
                type: 'raster',
                sharing_enabled: false,
            },
        }, true);

        const pinned = await flight.fetch('/api/profile/overlay', {
            method: 'POST',
            auth: { bearer: flight.token.admin },
            body: {
                name: 'Pinned Basemap Overlay',
                mode: 'basemap',
                mode_id: String(basemap.body.id),
                pos: 7,
                url: 'https://tiles.example.com/pinned/{z}/{x}/{y}',
            },
        }, true);
        created.push(pinned.body.id);

        assert.equal(pinned.body.pos, -1);

        const patched = await flight.fetch(`/api/profile/overlay/${pinned.body.id}`, {
            method: 'PATCH',
            auth: { bearer: flight.token.admin },
            body: { pos: 3 },
        }, true);

        assert.equal(patched.body.pos, -1);
    } catch (err) {
        assert.ifError(err);
    } finally {
        for (const id of created) {
            await flight.fetch(`/api/profile/overlay?id=${id}`, {
                method: 'DELETE',
                auth: { bearer: flight.token.admin },
            }, false);
        }
    }
});

test('POST: api/profile/overlay - style layer ids are scoped to the overlay', async () => {
    let id: number | undefined;

    try {
        const post = await flight.fetch('/api/profile/overlay', {
            method: 'POST',
            auth: { bearer: flight.token.admin },
            body: {
                name: 'Styled Overlay',
                mode: 'profile',
                type: 'raster',
                url: '/profile/admin@example.com/styled.pmtiles',
                styles: [{ id: 'tiles', type: 'raster', source: 'anything' }],
            },
        }, true);
        id = post.body.id;

        assert.deepEqual(post.body.styles, [{ id: `${id}-tiles`, type: 'raster', source: String(id) }]);

        const patch = await flight.fetch(`/api/profile/overlay/${id}`, {
            method: 'PATCH',
            auth: { bearer: flight.token.admin },
            body: {
                styles: [
                    { id: `${id}-tiles`, type: 'raster', source: String(id) },
                    { id: 'hillshade', type: 'raster', source: 'anything' },
                ],
            },
        }, true);

        assert.deepEqual(patch.body.styles, [
            { id: `${id}-tiles`, type: 'raster', source: String(id) },
            { id: `${id}-hillshade`, type: 'raster', source: String(id) },
        ]);
    } catch (err) {
        assert.ifError(err);
    } finally {
        if (id !== undefined) {
            await flight.fetch(`/api/profile/overlay?id=${id}`, {
                method: 'DELETE',
                auth: { bearer: flight.token.admin },
            }, false);
        }
    }
});

test('PATCH: api/profile/overlay - switching basemap replaces styles with the new basemap\'s', async () => {
    let id: number | undefined;

    try {
        const vector = await flight.fetch('/api/basemap', {
            method: 'POST',
            auth: { bearer: flight.token.admin },
            body: {
                name: 'Switch Vector Basemap',
                url: 'https://tiles.example.com/switch-vector/{z}/{x}/{y}',
                protocol: 'zxy',
                type: 'vector',
                sharing_enabled: false,
                styles: [
                    { id: 'background', type: 'background', paint: { 'background-color': '#dddddd' } },
                    { id: 'roads', type: 'line', source: 'basemap', 'source-layer': 'roads' },
                ],
            },
        }, true);

        const raster = await flight.fetch('/api/basemap', {
            method: 'POST',
            auth: { bearer: flight.token.admin },
            body: {
                name: 'Switch Raster Basemap',
                url: 'https://tiles.example.com/switch-raster/{z}/{x}/{y}',
                protocol: 'zxy',
                type: 'raster',
                sharing_enabled: false,
            },
        }, true);

        const post = await flight.fetch('/api/profile/overlay', {
            method: 'POST',
            auth: { bearer: flight.token.admin },
            body: {
                name: vector.body.name,
                mode: 'basemap',
                mode_id: String(vector.body.id),
                type: 'vector',
                url: `/api/basemap/${vector.body.id}/tiles`,
                styles: vector.body.styles,
            },
        }, true);
        id = post.body.id;

        const styles = [
            { id: `${id}-background`, type: 'background', paint: { 'background-color': '#dddddd' } },
            { id: `${id}-roads`, type: 'line', source: String(id), 'source-layer': 'roads' },
        ];

        assert.deepEqual(post.body.styles, styles);

        const toRaster = await flight.fetch(`/api/profile/overlay/${id}`, {
            method: 'PATCH',
            auth: { bearer: flight.token.admin },
            body: {
                name: raster.body.name,
                type: 'raster',
                mode_id: String(raster.body.id),
                url: `/api/basemap/${raster.body.id}/tiles`,
            },
        }, true);

        assert.equal(toRaster.body.type, 'raster');
        assert.deepEqual(toRaster.body.styles, []);

        const toVector = await flight.fetch(`/api/profile/overlay/${id}`, {
            method: 'PATCH',
            auth: { bearer: flight.token.admin },
            body: {
                name: vector.body.name,
                type: 'vector',
                mode_id: String(vector.body.id),
                url: `/api/basemap/${vector.body.id}/tiles`,
            },
        }, true);

        assert.deepEqual(toVector.body.styles, styles);
    } catch (err) {
        assert.ifError(err);
    } finally {
        if (id !== undefined) {
            await flight.fetch(`/api/profile/overlay?id=${id}`, {
                method: 'DELETE',
                auth: { bearer: flight.token.admin },
            }, false);
        }
    }
});

test('PATCH: api/profile/overlay/order', async () => {
    const created: Array<number> = [];

    try {
        for (const name of ['Order A', 'Order B', 'Order C']) {
            const post = await flight.fetch('/api/profile/overlay', {
                method: 'POST',
                auth: { bearer: flight.token.admin },
                body: {
                    name,
                    mode: 'profile',
                    url: `/profile/admin@example.com/${name.replace(' ', '-')}.pmtiles`,
                },
            }, true);
            created.push(post.body.id);
        }

        const reversed = [...created].reverse();

        const res = await flight.fetch('/api/profile/overlay/order', {
            method: 'PATCH',
            auth: { bearer: flight.token.admin },
            body: { ids: reversed },
        }, true);

        assert.deepEqual(res.body.items.map((o: { id: number; pos: number }) => [o.id, o.pos]), reversed.map((id, pos) => [id, pos]));

        const single = await flight.fetch(`/api/profile/overlay/${created[0]}`, {
            method: 'GET',
            auth: { bearer: flight.token.admin },
        }, true);

        assert.equal(single.body.pos, 2);

        const missing = await flight.fetch('/api/profile/overlay/order', {
            method: 'PATCH',
            auth: { bearer: flight.token.admin },
            body: { ids: [...created, 999999] },
        }, false);

        assert.equal(missing.status, 404);

        const duplicate = await flight.fetch('/api/profile/overlay/order', {
            method: 'PATCH',
            auth: { bearer: flight.token.admin },
            body: { ids: [created[0], created[0]] },
        }, false);

        assert.equal(duplicate.status, 400);
    } catch (err) {
        assert.ifError(err);
    } finally {
        for (const id of created) {
            await flight.fetch(`/api/profile/overlay?id=${id}`, {
                method: 'DELETE',
                auth: { bearer: flight.token.admin },
            }, false);
        }
    }
});

test('POST/PATCH: api/profile/overlay - parent', async () => {
    let stub: Sinon.SinonStub | undefined;

    const post = async (body: Record<string, unknown>) => await flight.fetch('/api/profile/overlay', {
        method: 'POST',
        auth: { bearer: flight.token.admin },
        body,
    }, false);

    const patch = async (id: number, body: Record<string, unknown>) => await flight.fetch(`/api/profile/overlay/${id}`, {
        method: 'PATCH',
        auth: { bearer: flight.token.admin },
        body,
    }, false);

    try {
        const parent = await post({ name: 'Parent', mode: 'profile', url: '/profile/admin@example.com/parent.pmtiles' });
        assert.equal(parent.status, 200, JSON.stringify(parent.body));
        assert.equal(parent.body.parent, null);

        const child = await post({ name: 'Child', mode: 'profile', url: '/profile/admin@example.com/child.pmtiles', parent: parent.body.id });
        assert.equal(child.status, 200, JSON.stringify(child.body));
        assert.equal(child.body.parent, parent.body.id);

        const other = await post({ name: 'Other', mode: 'profile', url: '/profile/admin@example.com/other.pmtiles' });
        assert.equal(other.status, 200, JSON.stringify(other.body));

        assert.equal((await patch(parent.body.id, { parent: parent.body.id })).status, 400, 'self parent');
        assert.equal((await patch(other.body.id, { parent: child.body.id })).status, 400, 'parent is a child');
        assert.equal((await patch(parent.body.id, { parent: other.body.id })).status, 400, 'overlay has children');
        assert.equal((await patch(other.body.id, { parent: 999999 })).status, 404, 'missing parent');

        const basemap = await post({ name: 'Parent Basemap', mode: 'basemap', mode_id: '1', url: '/api/basemap/1/tiles', parent: parent.body.id });
        assert.equal(basemap.status, 400, 'basemap cannot be a child');

        const attached = await patch(other.body.id, { parent: parent.body.id });
        assert.equal(attached.status, 200, JSON.stringify(attached.body));
        assert.equal(attached.body.parent, parent.body.id);

        const renamed = await patch(other.body.id, { name: 'Other Renamed' });
        assert.equal(renamed.body.parent, parent.body.id, 'parent is kept when omitted');

        const detached = await patch(other.body.id, { parent: null });
        assert.equal(detached.status, 200, JSON.stringify(detached.body));
        assert.equal(detached.body.parent, null);

        stub = Sinon.stub(S3Client.prototype, 'send').callsFake((command) => {
            if (command instanceof HeadObjectCommand) {
                if (String(command.input.Key).endsWith('/parent.pmtiles')) {
                    return Promise.reject(Object.assign(new Error('Not Found'), { name: 'NotFound', $metadata: { httpStatusCode: 404 } }));
                }
                return Promise.resolve({});
            }
            throw new Error(`Unexpected S3 command: ${command.constructor.name}`);
        });

        const list = await flight.fetch('/api/profile/overlay', {
            method: 'GET',
            auth: { bearer: flight.token.admin },
        }, true);

        stub.restore();
        stub = undefined;

        assert.deepEqual(list.body.items.map((o: { id: number }) => o.id), [other.body.id]);
        assert.deepEqual(
            list.body.removed.map((o: { id: number }) => o.id).sort((a: number, b: number) => a - b),
            [parent.body.id, child.body.id],
            'children are removed with a pruned parent',
        );

        const second = await post({ name: 'Parent 2', mode: 'profile', url: '/profile/admin@example.com/parent2.pmtiles' });
        await patch(other.body.id, { parent: second.body.id });

        const del = await flight.fetch(`/api/profile/overlay?id=${second.body.id}`, {
            method: 'DELETE',
            auth: { bearer: flight.token.admin },
        }, false);
        assert.equal(del.status, 200);

        const gone = await flight.fetch(`/api/profile/overlay/${other.body.id}`, {
            method: 'GET',
            auth: { bearer: flight.token.admin },
        }, false);
        assert.equal(gone.status, 404, 'children are deleted with their parent');
    } catch (err) {
        assert.ifError(err);
    } finally {
        if (stub) stub.restore();
    }
});

test('GET: api/profile/overlay - mode & mode_id filters', async () => {
    const stub = Sinon.stub(S3Client.prototype, 'send').callsFake((command) => {
        if (command instanceof HeadObjectCommand) return Promise.resolve({});
        throw new Error(`Unexpected S3 command: ${command.constructor.name}`);
    });

    try {
        for (const name of ['filter-a', 'filter-b']) {
            await flight.fetch('/api/profile/overlay', {
                method: 'POST',
                auth: { bearer: flight.token.admin },
                body: { name, mode: 'profile', mode_id: name, url: `/profile/admin@example.com/${name}.pmtiles` },
            }, true);
        }

        const all = await flight.fetch('/api/profile/overlay?mode=profile', {
            method: 'GET',
            auth: { bearer: flight.token.admin },
        }, true);

        assert.ok(all.body.items.length >= 2);
        assert.ok(all.body.items.every((o: { mode: string }) => o.mode === 'profile'));

        const one = await flight.fetch('/api/profile/overlay?mode=profile&mode_id=filter-b', {
            method: 'GET',
            auth: { bearer: flight.token.admin },
        }, true);

        assert.equal(one.body.total, 1);
        assert.deepEqual(one.body.items.map((o: { name: string }) => o.name), ['filter-b']);

        const none = await flight.fetch('/api/profile/overlay?mode=mission&mode_id=filter-b', {
            method: 'GET',
            auth: { bearer: flight.token.admin },
        }, true);

        assert.equal(none.body.total, 0);
    } catch (err) {
        assert.ifError(err);
    } finally {
        stub.restore();
    }
});

flight.landing();

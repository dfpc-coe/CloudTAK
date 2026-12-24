import test from 'node:test';
import assert from 'node:assert';
import http from 'node:http';
import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { sql } from 'drizzle-orm';
import Flight from './flight.js';

const flight = new Flight();

flight.init({ takserver: true });
flight.takeoff();
flight.user();
flight.user({ username: 'user', admin: false });

const tiles = http.createServer((req, res) => {
    const ext = String(req.url).includes(vector) ? 'mvt' : 'png';

    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({
        tilejson: '3.0.0',
        tiles: [`http://localhost/tiles/{z}/{x}/{y}.${ext}`],
    }));
});

const vector = crypto.randomUUID();
const raster = crypto.randomUUID();
const original = crypto.randomUUID();

let id = '';

test('Import Overlay: Setup', async () => {
    await new Promise<void>(resolve => tiles.listen(0, resolve));
    flight.config!.PMTILES_URL = `http://localhost:${(tiles.address() as AddressInfo).port}`;

    for (const [asset, name, artifacts] of [
        [vector, 'roads.geojson', [{ ext: '.pmtiles', size: 1 }]],
        [raster, 'imagery.tif', [{ ext: '.pmtiles', size: 1 }]],
        [original, 'notes.pdf', []],
    ] as Array<[string, string, Array<{ ext: string; size: number }>]>) {
        await flight.config!.models.ProfileFile.generate({
            id: asset,
            username: 'admin@example.com',
            name,
            size: 1,
            artifacts,
        });
    }

    const res = await flight.fetch('/api/import', {
        method: 'POST',
        auth: {
            bearer: flight.token.admin,
        },
        body: {
            name: 'test.zip',
        },
    }, true);

    id = res.body.id;

    for (const [asset, name] of [[vector, 'roads.geojson'], [raster, 'imagery.tif'], [original, 'notes.pdf']]) {
        await flight.fetch(`/api/import/${id}/result`, {
            method: 'POST',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                name,
                type: 'Asset',
                type_id: asset,
            },
        }, true);
    }
});

test('PATCH: api/import/<id> - Running does not create Overlays', async () => {
    await flight.fetch(`/api/import/${id}`, {
        method: 'PATCH',
        auth: {
            bearer: flight.token.admin,
        },
        body: {
            status: 'Running',
        },
    }, true);

    const overlays = await flight.config!.models.ProfileOverlay.list({
        where: sql`mode = 'profile'`,
    });

    assert.equal(overlays.total, 0);
});

test('PATCH: api/import/<id> - Success creates Overlays for Cloud Optimized Assets', async () => {
    await flight.fetch(`/api/import/${id}`, {
        method: 'PATCH',
        auth: {
            bearer: flight.token.admin,
        },
        body: {
            status: 'Success',
        },
    }, true);

    const overlays = await flight.config!.models.ProfileOverlay.list({
        sort: 'pos',
        where: sql`mode = 'profile'`,
    });

    assert.deepEqual(overlays.items.map(overlay => ({
        name: overlay.name,
        username: overlay.username,
        type: overlay.type,
        mode_id: overlay.mode_id,
        url: overlay.url,
    })).sort((a, b) => a.name.localeCompare(b.name)), [{
        name: 'imagery.tif',
        username: 'admin@example.com',
        type: 'raster',
        mode_id: 'imagery.tif',
        url: `/api/profile/asset/${raster}.pmtiles/tile`,
    }, {
        name: 'roads.geojson',
        username: 'admin@example.com',
        type: 'vector',
        mode_id: 'roads.geojson',
        url: `/api/profile/asset/${vector}.pmtiles/tile`,
    }]);
});

test('PATCH: api/import/<id> - Success does not create Overlays for another user\'s Asset', async () => {
    const foreign = crypto.randomUUID();

    await flight.config!.models.ProfileFile.generate({
        id: foreign,
        username: 'admin@example.com',
        name: 'foreign.geojson',
        size: 1,
        artifacts: [{ ext: '.pmtiles', size: 1 }],
    });

    const res = await flight.fetch('/api/import', {
        method: 'POST',
        auth: {
            bearer: flight.token.user,
        },
        body: {
            name: 'x',
        },
    }, true);

    await flight.fetch(`/api/import/${res.body.id}/result`, {
        method: 'POST',
        auth: {
            bearer: flight.token.user,
        },
        body: {
            name: 'x',
            type: 'Asset',
            type_id: foreign,
        },
    }, true);

    await flight.fetch(`/api/import/${res.body.id}`, {
        method: 'PATCH',
        auth: {
            bearer: flight.token.user,
        },
        body: {
            status: 'Success',
        },
    }, true);

    const overlays = await flight.config!.models.ProfileOverlay.list({
        where: sql`url = ${`/api/profile/asset/${foreign}.pmtiles/tile`}`,
    });

    assert.equal(overlays.total, 0);
});

test('Import Overlay: Teardown', async () => {
    await new Promise(resolve => tiles.close(resolve));
});

flight.landing();

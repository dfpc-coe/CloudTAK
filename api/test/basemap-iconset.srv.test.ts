import test from 'node:test';
import assert from 'node:assert';
import Flight from './flight.js';

const flight = new Flight();

flight.init({ takserver: true });
flight.takeoff();
flight.user();

const SVG = `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 12 12"><circle cx="6" cy="6" r="5" fill="rgb(255,0,0)"/></svg>').toString('base64')}`;

function iconset(uid: string) {
    return {
        uid,
        version: 1,
        name: 'Imported Stations',
        skip_resize: true,
        icons: [{
            name: 'esri-marker-abc',
            format: '.svg',
            iconset: uid,
            path: `${uid}/esri-marker-abc`,
            data: SVG,
            type2525b: null,
        }],
    };
}

function basemap(uid: string) {
    return {
        name: 'Stations',
        url: 'https://example.com/arcgis/rest/services/Stations/FeatureServer/0',
        protocol: 'featureserver',
        type: 'vector',
        format: 'mvt',
        styles: [{
            id: 'esri-layer',
            type: 'symbol',
            source: 'esri',
            'source-layer': 'out',
            layout: { 'icon-image': `${uid}:esri-marker-abc` },
        }],
        iconset: iconset(uid),
    };
}

test('POST: api/basemap - creates the provided Iconset', async () => {
    const res = await flight.fetch('/api/basemap', {
        method: 'POST',
        auth: { bearer: flight.token.admin },
        body: basemap('import-1'),
    }, true);

    assert.equal(res.body.iconset, 'import-1');
    assert.equal(res.body.username, 'admin@example.com');

    const created = await flight.fetch('/api/iconset/import-1', {
        method: 'GET',
        auth: { bearer: flight.token.admin },
    }, true);

    assert.equal(created.body.name, 'Imported Stations');
    assert.equal(created.body.username, 'admin@example.com');
    assert.equal(created.body.skip_resize, true);

    const icons = await flight.fetch('/api/icon?iconset=import-1', {
        method: 'GET',
        auth: { bearer: flight.token.admin },
    }, true);

    assert.equal(icons.body.total, 1);
    assert.equal(icons.body.items[0].name, 'esri-marker-abc');
    assert.equal(icons.body.items[0].format, '.svg');
    assert.equal(icons.body.items[0].path, 'import-1/esri-marker-abc');
    assert.equal(icons.body.items[0].data, SVG);

    const sprite = await flight.fetch('/api/iconset/import-1/sprite.json', {
        method: 'GET',
        auth: { bearer: flight.token.admin },
    }, true);

    assert.ok(sprite.body['esri-marker-abc']);
});

test('POST: api/basemap - Server scoped Basemap creates a Server Iconset', async () => {
    const res = await flight.fetch('/api/basemap', {
        method: 'POST',
        auth: { bearer: flight.token.admin },
        body: { ...basemap('import-server'), scope: 'server' },
    }, true);

    assert.equal(res.body.username, null);

    const created = await flight.fetch('/api/iconset/import-server', {
        method: 'GET',
        auth: { bearer: flight.token.admin },
    }, true);

    assert.equal(created.body.username, null);
});

test('POST: api/basemap - existing Iconset UID is rejected', async () => {
    try {
        await flight.fetch('/api/basemap', {
            method: 'POST',
            auth: { bearer: flight.token.admin },
            body: basemap('import-1'),
        }, true);

        assert.fail();
    } catch (err) {
        assert.equal(String(err), 'AssertionError [ERR_ASSERTION]: {"status":400,"message":"Iconset import-1 already exists","messages":[]}');
    }
});

test('POST: api/basemap - Iconset object requires a Vector basemap', async () => {
    try {
        await flight.fetch('/api/basemap', {
            method: 'POST',
            auth: { bearer: flight.token.admin },
            body: {
                name: 'Raster',
                url: 'https://example.com/{$z}/{$x}/{$y}.png',
                protocol: 'zxy',
                type: 'raster',
                iconset: iconset('import-raster'),
            },
        }, true);

        assert.fail();
    } catch (err) {
        assert.equal(String(err), 'AssertionError [ERR_ASSERTION]: {"status":400,"message":"An Iconset can only be created alongside a Vector basemap","messages":[]}');
    }
});

test('POST: api/basemap - invalid Icon creates nothing', async () => {
    const body = basemap('import-invalid');
    body.iconset.icons[0].data = 'data:text/html;base64,AAAA';

    try {
        await flight.fetch('/api/basemap', {
            method: 'POST',
            auth: { bearer: flight.token.admin },
            body,
        }, true);

        assert.fail();
    } catch (err) {
        assert.ok(String(err).includes('"status":400'), String(err));
        assert.ok(String(err).includes('Icon esri-marker-abc'), String(err));
    }

    const res = await flight.fetch('/api/iconset/import-invalid', {
        method: 'GET',
        auth: { bearer: flight.token.admin },
    }, false);

    assert.equal(res.status, 404);
});

test('POST: api/basemap - Iconset UID is still accepted', async () => {
    const res = await flight.fetch('/api/basemap', {
        method: 'POST',
        auth: { bearer: flight.token.admin },
        body: { ...basemap('import-1'), name: 'Stations 2', iconset: 'import-1' },
    }, true);

    assert.equal(res.body.iconset, 'import-1');
});

test('PATCH: api/basemap/:basemapid - Iconset object is rejected', async () => {
    const res = await flight.fetch('/api/basemap/1', {
        method: 'PATCH',
        auth: { bearer: flight.token.admin },
        body: { iconset: iconset('import-patch') },
    }, false);

    assert.equal(res.status, 400);

    const created = await flight.fetch('/api/iconset/import-patch', {
        method: 'GET',
        auth: { bearer: flight.token.admin },
    }, false);

    assert.equal(created.status, 404);
});

flight.landing();

import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import Worker from '../src/worker.js';
import { Readable } from 'node:stream';
import Sinon from 'sinon';
import {
    S3Client,
    GetObjectCommand,
    PutObjectCommand,
} from '@aws-sdk/client-s3';
import { MockAgent, setGlobalDispatcher, getGlobalDispatcher } from 'undici';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const GOOGLE = 'http://maps.google.com';

const placemark = (name: string, icon: string) => `
    <Placemark>
        <name>${name}</name>
        <Style><IconStyle><Icon><href>${icon}</href></Icon></IconStyle></Style>
        <Point><coordinates>-105.5,39.1</coordinates></Point>
    </Placemark>`;

const kml = (placemarks: Record<string, string>) => `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2"><Document>
    ${Object.entries(placemarks).map(([name, icon]) => placemark(name, GOOGLE + icon)).join('')}
</Document></kml>`;

async function importIcons(t: TestContext, opts: {
    name: string;
    body: string | Buffer;
    remote: Array<string | RegExp>;
    reply?: Buffer;
    iconset?: number;
}): Promise<{
    uploaded: string[];
    icons: Record<string, string>;
}> {
    const mockAgent = new MockAgent();
    const originalDispatcher = getGlobalDispatcher();

    mockAgent.disableNetConnect();
    setGlobalDispatcher(mockAgent);

    t.after(() => {
        Sinon.restore();
        setGlobalDispatcher(originalDispatcher);
        void mockAgent.close();
    });

    const googlePool = mockAgent.get(GOOGLE);
    for (const path of opts.remote) {
        googlePool.intercept({ path }).reply(200, opts.reply ?? png).persist();
    }

    const mockPool = mockAgent.get('http://localhost:5001');
    const asset = JSON.stringify({ id: 'ba58a298-a3fe-46b4-a29a-9dd33fbb2139', artifacts: [] });
    const uploaded: string[] = [];

    mockPool.intercept({ path: /iconset\/.*\/icon/, method: 'POST', query: { regen: 'false' } }).reply((req) => {
        const body = JSON.parse(req.body as string) as { name: string };
        assert.ok(body.name.endsWith('.png'), `${body.name} is uploaded as a PNG`);
        uploaded.push(body.name.replace(/\.png$/, ''));
        return { statusCode: 200, data: '{}' };
    }).persist();
    mockPool.intercept({ path: /iconset\/.*\/regen/, method: 'POST' }).reply(200, {}).persist();
    mockPool.intercept({ path: /iconset$/, method: 'POST' }).reply(opts.iconset ?? 200, {});
    mockPool.intercept({ path: /import\/.*\/result/, method: 'POST' }).reply(200, {}).persist();
    mockPool.intercept({ path: /profile\/asset/, method: 'POST' }).reply(200, asset);
    mockPool.intercept({ path: /profile\/asset\//, method: 'PATCH' }).reply(200, asset).persist();

    let geojson = '';

    Sinon.stub(S3Client.prototype, 'send').callsFake((command) => {
        if (command instanceof GetObjectCommand) {
            return Promise.resolve({ Body: Readable.from([opts.body]) });
        } else if (command instanceof PutObjectCommand && command.input.Key?.endsWith('.geojsonld')) {
            geojson = Buffer.from(command.input.Body as Uint8Array).toString();
        }

        return Promise.resolve({ ETag: '"123"' });
    });

    const worker = new Worker({
        api: 'http://localhost:5001',
        secret: 'coe-wildland-fire',
        bucket: 'test-bucket',
        job: {
            id: 'ba58a298-a3fe-46b4-a29a-9dd33fbb2139',
            created: '2025-08-25T18:08:21.563Z',
            updated: '2025-08-25T18:08:21.563Z',
            status: 'Running',
            error: null,
            result: {},
            name: opts.name,
            username: 'admin@example.com',
            source: 'Upload',
            config: {},
            source_id: null,
        },
    });

    worker.on('error', (err) => {
        assert.ifError(err);
    });

    await worker.process();

    const icons: Record<string, string> = {};
    for (const line of geojson.trim().split('\n')) {
        const feat = JSON.parse(line) as { properties: { name: string; icon: string } };
        icons[feat.properties.name] = feat.properties.icon.replace(/^[0-9a-f-]{36}:/, '');
    }

    return { uploaded, icons };
}

test('Worker Import: KML icons with the same file name', async (t) => {
    const { uploaded, icons } = await importIcons(t, {
        name: 'icons.kml',
        body: kml({
            Two: '/mapfiles/kml/pal2/icon18.png',
            Three: '/mapfiles/kml/pal3/icon18.png',
            Gif: '/mapfiles/kml/pal4/icon18.gif',
        }),
        remote: ['/mapfiles/kml/pal2/icon18.png', '/mapfiles/kml/pal3/icon18.png', '/mapfiles/kml/pal4/icon18.gif'],
    });

    assert.equal(new Set(uploaded).size, 3, 'Each icon is uploaded under its own name');
    assert.deepEqual([icons.Two, icons.Three, icons.Gif], uploaded);
    assert.equal(icons.Two, 'icon18');
    assert.match(icons.Three, UUID);
    assert.match(icons.Gif, UUID);
});

test('Worker Import: KML icon URLs without a .png extension', async (t) => {
    const { uploaded, icons } = await importIcons(t, {
        name: 'icons.kml',
        body: kml({
            Gif: '/mapfiles/kml/pal2/icon18.gif',
            Upper: '/mapfiles/kml/pal2/icon19.PNG',
            Bare: '/mapfiles/kml/marker',
            Query: '/mapfiles/kml/icon.png?v=abc',
        }),
        remote: ['/mapfiles/kml/pal2/icon18.gif', '/mapfiles/kml/pal2/icon19.PNG', '/mapfiles/kml/marker', '/mapfiles/kml/icon.png?v=abc'],
    });

    assert.deepEqual([icons.Gif, icons.Upper, icons.Bare, icons.Query], uploaded);
    assert.equal(icons.Gif, 'icon18');
    assert.equal(icons.Upper, 'icon19');
    assert.equal(icons.Bare, 'marker');
    assert.match(icons.Query, UUID);
});

test('Worker Import: KMZ icon bundled under the file name of a remote icon', async (t) => {
    const { uploaded, icons } = await importIcons(t, {
        name: 'icons.kmz',
        body: fs.readFileSync(new URL('./fixtures/icons-bundled.kmz', import.meta.url)),
        remote: ['/mapfiles/kml/pal2/icon18.png'],
    });

    assert.deepEqual([icons.Remote, icons.Bundled, icons.Nested], uploaded);
    assert.match(icons.Remote, UUID);
    assert.equal(icons.Bundled, 'icon18');
    assert.equal(icons.Nested, 'files/icon18');
});

test('Worker Import: KML icons are left alone when the Iconset is not created', async (t) => {
    const { uploaded, icons } = await importIcons(t, {
        name: 'icons.kml',
        body: kml({ Two: '/mapfiles/kml/pal2/icon18.png' }),
        remote: ['/mapfiles/kml/pal2/icon18.png'],
        iconset: 500,
    });

    assert.deepEqual(uploaded, []);
    assert.equal(icons.Two, 'http://maps.google.com/mapfiles/kml/pal2/icon18.png');
});

test('Worker Import: KMZ icon names are not treated as patterns', { timeout: 30000 }, async (t) => {
    const { uploaded, icons } = await importIcons(t, {
        name: 'icons.kmz',
        body: fs.readFileSync(new URL('./fixtures/icons-patterns.kmz', import.meta.url)),
        remote: [],
    });

    assert.deepEqual(uploaded, ['files/pin', 'pin']);
    assert.equal(icons.Relative, 'files/pin');
    assert.equal(icons.Suffix, 'pin');
    assert.equal(icons.Wildcard, '*');
    assert.equal(icons.Deep, '**/pin');
});

test('Worker Import: KML icon over the size limit is skipped', async (t) => {
    const { uploaded, icons } = await importIcons(t, {
        name: 'icons.kml',
        body: kml({ Big: '/mapfiles/kml/big.png' }),
        remote: ['/mapfiles/kml/big.png'],
        reply: Buffer.alloc(1024 * 1024 + 1),
    });

    assert.deepEqual(uploaded, []);
    assert.equal(icons.Big, 'http://maps.google.com/mapfiles/kml/big.png');
});

test('Worker Import: KML remote icons are capped', async (t) => {
    const placemarks: Record<string, string> = {};
    for (let i = 0; i < 510; i++) placemarks[`P${i}`] = `/mapfiles/kml/many/${i}.png`;

    const { uploaded, icons } = await importIcons(t, {
        name: 'icons.kml',
        body: kml(placemarks),
        remote: [/mapfiles\/kml\/many\//],
    });

    assert.equal(uploaded.length, 500);
    assert.equal(icons.P499, '499');
    assert.equal(icons.P500, 'http://maps.google.com/mapfiles/kml/many/500');
});

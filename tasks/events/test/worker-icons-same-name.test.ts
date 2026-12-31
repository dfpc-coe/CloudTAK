import test from 'node:test';
import assert from 'node:assert';
import Worker from '../src/worker.js';
import { Readable } from 'node:stream';
import Sinon from 'sinon';
import {
    S3Client,
    GetObjectCommand,
    PutObjectCommand,
} from '@aws-sdk/client-s3';
import { MockAgent, setGlobalDispatcher, getGlobalDispatcher } from 'undici';

const pal2 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const pal3 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

const placemark = (name: string, icon: string) => `
    <Placemark>
        <name>${name}</name>
        <Style><IconStyle><Icon><href>${icon}</href></Icon></IconStyle></Style>
        <Point><coordinates>-105.5,39.1</coordinates></Point>
    </Placemark>`;

const KML = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2"><Document>
    ${placemark('Two', 'http://maps.google.com/mapfiles/kml/pal2/icon18.png')}
    ${placemark('Three', 'http://maps.google.com/mapfiles/kml/pal3/icon18.png')}
</Document></kml>`;

test('Worker Import: KML icons with the same file name', async (t) => {
    const mockAgent = new MockAgent();
    const originalDispatcher = getGlobalDispatcher();

    mockAgent.disableNetConnect();
    setGlobalDispatcher(mockAgent);

    t.after(() => {
        Sinon.restore();
        setGlobalDispatcher(originalDispatcher);
        void mockAgent.close();
    });

    const googlePool = mockAgent.get('http://maps.google.com');
    googlePool.intercept({ path: '/mapfiles/kml/pal2/icon18.png' }).reply(200, pal2);
    googlePool.intercept({ path: '/mapfiles/kml/pal3/icon18.png' }).reply(200, pal3);

    const mockPool = mockAgent.get('http://localhost:5001');
    const asset = JSON.stringify({ id: 'ba58a298-a3fe-46b4-a29a-9dd33fbb2139', artifacts: [] });
    const icons: string[] = [];

    mockPool.intercept({ path: /iconset\/.*\/icon/, method: 'POST', query: { regen: 'false' } }).reply((req) => {
        const body = JSON.parse(req.body as string) as { name: string };
        icons.push(body.name.replace(/\.png$/, ''));
        return { statusCode: 200, data: '{}' };
    }).times(2);
    mockPool.intercept({ path: /iconset\/.*\/regen/, method: 'POST' }).reply(200, {});
    mockPool.intercept({ path: /iconset$/, method: 'POST' }).reply(200, {});
    mockPool.intercept({ path: /profile\/asset/, method: 'POST' }).reply(200, asset);
    mockPool.intercept({ path: /profile\/asset\//, method: 'PATCH' }).reply(200, asset).persist();

    let geojson = '';

    Sinon.stub(S3Client.prototype, 'send').callsFake((command) => {
        if (command instanceof GetObjectCommand) {
            return Promise.resolve({ Body: Readable.from([KML]) });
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
            name: 'icons.kml',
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

    const features = geojson.trim().split('\n').map(line => JSON.parse(line) as { properties: { name: string; icon: string } });

    assert.equal(new Set(icons).size, 2, 'Each icon is uploaded under its own name');
    assert.deepEqual(features.map(feat => feat.properties.icon.split(':')[1]), icons);
    assert.equal(icons[0], 'icon18');
});

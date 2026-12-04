import test from 'node:test';
import assert from 'node:assert';
import Worker from '../src/worker.js';
import fs from 'node:fs';
import Sinon from 'sinon';
import { S3Client, GetObjectCommand } from '@aws-sdk/client-s3';
import { MockAgent, setGlobalDispatcher, getGlobalDispatcher } from 'undici';

type PutFeature = {
    id: string;
    path: string;
    properties: { type: string; how?: string; callsign: string; archived: boolean };
    geometry: { type: string; coordinates: unknown[] };
};

async function importGPX(t: test.TestContext, fixture: string): Promise<{
    features: PutFeature[];
    results: Array<{ name: string; type: string; type_id: string }>;
    error?: Error;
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

    const features: PutFeature[] = [];
    const results: Array<{ name: string; type: string; type_id: string }> = [];

    const mockPool = mockAgent.get('http://localhost:5001');

    mockPool.intercept({
        path: '/api/profile/feature?broadcast=true',
        method: 'PUT',
    }).reply((req) => {
        const body = JSON.parse(req.body as string) as PutFeature;
        features.push(body);
        return { statusCode: 200, data: JSON.stringify(body) };
    }).persist();

    mockPool.intercept({
        path: /import\/.*\/result/,
        method: 'POST',
    }).reply((req) => {
        results.push(JSON.parse(req.body as string) as { name: string; type: string; type_id: string });
        return { statusCode: 200, data: '{}' };
    }).persist();

    Sinon.stub(S3Client.prototype, 'send').callsFake((command) => {
        assert.ok(command instanceof GetObjectCommand, 'GPX imports only read the source from S3');
        assert.deepEqual(command.input, {
            Bucket: 'test-bucket',
            Key: `import/ba58a298-a3fe-46b4-a29a-9dd33fbb2139.GPX`,
        });

        return Promise.resolve({
            Body: fs.createReadStream(new URL(`./fixtures/togeojson/${fixture}`, import.meta.url)),
        });
    });

    const worker = new Worker({
        api: 'http://localhost:5001',
        secret: 'coe-wildland-fire',
        bucket: 'test-bucket',
        job: {
            id: 'ba58a298-a3fe-46b4-a29a-9dd33fbb2139',
            created: new Date().toISOString(),
            updated: new Date().toISOString(),
            status: 'Pending',
            error: null,
            result: {},
            name: 'Trip.GPX',
            username: 'admin@example.com',
            source: 'Upload',
            source_id: null,
            config: {},
        },
    });

    const error = await new Promise<Error | undefined>((resolve) => {
        worker.on('error', (err: Error) => resolve(err));
        worker.on('success', () => resolve(undefined));
        void worker.process();
    });

    return { features, results, error };
}

test('Worker GPX Import: Route', async (t) => {
    const { features, results, error } = await importGPX(t, 'trek.gpx');

    assert.ifError(error);
    assert.equal(features.length, 1);
    assert.equal(features[0].properties.type, 'b-m-r');
    assert.equal(features[0].properties.how, 'm-g');
    assert.equal(features[0].properties.callsign, 'Trip');
    assert.equal(features[0].properties.archived, true);
    assert.equal(features[0].path, '/Trip/');
    assert.equal(features[0].geometry.type, 'LineString');

    assert.deepEqual(results, [{ name: 'Trip', type: 'Feature', type_id: features[0].id }]);
});

test('Worker GPX Import: Multiple Tracks', async (t) => {
    const { features, results, error } = await importGPX(t, 'multitrackgpx.gpx');

    assert.ifError(error);
    assert.ok(features.length >= 3);
    for (const feature of features) {
        assert.equal(feature.properties.type, 'b-m-r');
        assert.equal(feature.geometry.type, 'LineString');
    }
    assert.equal(new Set(features.map(f => f.id)).size, features.length);
    assert.equal(results.length, features.length);
});

test('Worker GPX Import: Waypoints', async (t) => {
    const { features, error } = await importGPX(t, 'wpt.gpx');

    assert.ifError(error);
    assert.equal(features.length, 40);
    for (const feature of features) {
        assert.equal(feature.properties.type, 'u-d-p');
        assert.equal(feature.geometry.type, 'Point');
    }
});

test('Worker GPX Import: No Features', async (t) => {
    const { features, error } = await importGPX(t, 'empty_trk.gpx');

    assert.equal(features.length, 0);
    assert.match(String(error), /No Tracks, Routes or Waypoints/);
});

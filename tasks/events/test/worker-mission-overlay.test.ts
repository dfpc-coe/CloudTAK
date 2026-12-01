import test from 'node:test';
import assert from 'node:assert';
import Worker from '../src/worker.js';
import DataTransform from '../src/transform.js';
import fs from 'node:fs';
import Sinon from 'sinon';
import { S3Client, GetObjectCommand, UploadPartCommand, CompleteMultipartUploadCommand } from '@aws-sdk/client-s3';
import { MockAgent, setGlobalDispatcher, getGlobalDispatcher } from 'undici';

const MISSION = 'b24bd2c3-2d2d-4a4b-9d3b-9a3c1f1f0e11';

for (const scenario of [
    { name: 'subscribed', source: 'Mission', config: { mission: MISSION }, overlays: [{ id: 42, mode: 'mission', mode_id: MISSION }], created: true },
    { name: 'not subscribed', source: 'Mission', config: { mission: MISSION }, overlays: [], created: false },
    { name: 'no mission in config', source: 'Mission', config: {}, overlays: null, created: false },
    { name: 'upload source', source: 'Upload', config: { mission: MISSION }, overlays: null, created: false },
]) {
    test(`Worker Mission Overlay: ${scenario.name}`, async (t) => {
        let id = '';
        const overlays: Array<Record<string, unknown>> = [];

        const mockAgent = new MockAgent();
        const originalDispatcher = getGlobalDispatcher();
        mockAgent.disableNetConnect();
        setGlobalDispatcher(mockAgent);
        const mockPool = mockAgent.get('http://localhost:5001');

        t.after(() => {
            Sinon.restore();
            setGlobalDispatcher(originalDispatcher);
            void mockAgent.close();
        });

        mockPool.intercept({ path: /api\/import\/.*\/result/, method: 'POST' }).reply(200, {}).persist();

        mockPool.intercept({ path: '/api/profile/asset', method: 'POST' }).reply((req) => {
            id = (JSON.parse(req.body as string) as { id: string }).id;

            return { statusCode: 200, data: JSON.stringify({ id, name: 'import.tif', iconset: null, artifacts: [] }) };
        });

        Sinon.stub(DataTransform.prototype, 'run').callsFake(function (this: DataTransform) {
            this.asset.artifacts = [{ ext: '.pmtiles', size: 1 }];
            return Promise.resolve();
        });

        if (scenario.overlays) {
            mockPool.intercept({
                path: `/api/profile/overlay?mode=mission&mode_id=${MISSION}`,
                method: 'GET',
            }).reply(200, { total: scenario.overlays.length, removed: [], items: scenario.overlays });
        }

        if (scenario.created) {
            mockPool.intercept({ path: /api\/profile\/asset\/[0-9a-f-]{36}\.pmtiles\/tile$/, method: 'GET' }).reply(() => ({
                statusCode: 200,
                data: JSON.stringify({ tiles: [`http://localhost:5001/tiles/profile/admin@example.com/${id}/{z}/{x}/{y}.png`] }),
            }));

            mockPool.intercept({ path: '/api/profile/overlay', method: 'POST' }).reply((req) => {
                overlays.push(JSON.parse(req.body as string) as Record<string, unknown>);

                return { statusCode: 200, data: JSON.stringify({ id: 43 }) };
            });
        }

        Sinon.stub(S3Client.prototype, 'send').callsFake((command) => {
            if (command instanceof UploadPartCommand) return Promise.resolve({ ETag: '"123"' });
            if (command instanceof CompleteMultipartUploadCommand) return Promise.resolve({ Location: '...' });

            if (command instanceof GetObjectCommand) {
                return Promise.resolve({
                    Body: fs.createReadStream(new URL('./fixtures/transform-raster/bogata.tif', import.meta.url)),
                });
            }

            return Promise.resolve({ ETag: '"123"', UploadId: '123' });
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
                results: [],
                name: 'import.tif',
                username: 'admin@example.com',
                source: scenario.source,
                config: scenario.config,
                source_id: 'hash',
            },
        });

        let failure: unknown;
        worker.on('error', (err) => { failure = err; });

        await worker.process();

        assert.ifError(failure);

        if (scenario.created) {
            assert.deepEqual(overlays, [{
                url: `/api/profile/asset/${id}.pmtiles/tile`,
                name: 'import.tif',
                mode: 'profile',
                mode_id: 'import.tif',
                iconset: null,
                type: 'raster',
                parent: 42,
            }]);
        } else {
            assert.deepEqual(overlays, []);
        }

        mockAgent.assertNoPendingInterceptors();
    });
}

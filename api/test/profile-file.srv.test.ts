import test from 'node:test';
import assert from 'node:assert';
import Flight from './flight.js';
import type { IncomingMessage, ServerResponse } from 'node:http';
import Sinon from 'sinon';
import { Readable } from 'node:stream';
import { ProfileFileChannel } from '../common/schema.js';
import {
    S3Client,
    HeadObjectCommand,
    GetObjectCommand,
    ListObjectsV2Command,
    DeleteObjectsCommand,
} from '@aws-sdk/client-s3';

const flight = new Flight();

flight.init({ takserver: true });
flight.takeoff();
flight.user();

test('GET: api/profile/asset', async () => {
    try {
        const res = await flight.fetch('/api/profile/asset', {
            method: 'GET',
            auth: {
                bearer: flight.token.admin,
            },
        }, true);

        assert.deepEqual(res.body, {
            total: 0,
            tiles: {
                url: `${flight.base}/tiles/profile/admin@example.com/`,
            },
            items: [],
        });
    } catch (err) {
        assert.ifError(err);
    }
});

test('POST: api/profile/asset', async () => {
    try {
        Sinon.stub(S3Client.prototype, 'send').callsFake((command) => {
            assert.ok(command instanceof HeadObjectCommand);

            assert.deepEqual(command.input, {
                Bucket: 'fake-asset-bucket',
                Key: 'profile/admin@example.com/9e286ca6-1932-4365-804b-7dd4830f01d7.zip',
            });

            return Promise.resolve({
                ContentLength: 123,
            });
        });

        const res = await flight.fetch('/api/profile/asset', {
            method: 'POST',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                id: '9e286ca6-1932-4365-804b-7dd4830f01d7',
                name: 'example.zip',
                path: '/',
                artifacts: [],
            },
        }, true);

        assert.ok(res.body.created, 'has created');
        res.body.created = '2025-09-12T00:12:46.016Z';
        assert.ok(res.body.updated, 'has updated');
        res.body.updated = '2025-09-12T00:12:46.016Z';

        assert.deepEqual(res.body, {
            id: '9e286ca6-1932-4365-804b-7dd4830f01d7',
            created: '2025-09-12T00:12:46.016Z',
            updated: '2025-09-12T00:12:46.016Z',
            username: 'admin@example.com',
            parent: null,
            path: '/',
            name: 'example.zip',
            iconset: null,
            size: 123,
            channels: [],
            artifacts: [],
        });
    } catch (err) {
        assert.ifError(err);
    } finally {
        Sinon.restore();
    }
});

test('POST: api/profile/asset supports parent linkage', async () => {
    try {
        Sinon.stub(S3Client.prototype, 'send').callsFake((command) => {
            if (command instanceof HeadObjectCommand) {
                return Promise.resolve({
                    ContentLength: 123,
                });
            } else if (command instanceof ListObjectsV2Command) {
                return Promise.resolve({
                    Contents: [],
                });
            } else if (command instanceof DeleteObjectsCommand) {
                return Promise.resolve({});
            }

            throw new Error(`Unknown S3 Command: ${command.constructor.name}`);
        });

        const parent = await flight.fetch('/api/profile/asset', {
            method: 'POST',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                id: '11111111-1111-4111-8111-111111111111',
                name: 'parent.zip',
                path: '/',
                artifacts: [],
            },
        }, true);
        assert.equal(parent.body.parent, null);

        const res = await flight.fetch('/api/profile/asset', {
            method: 'POST',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                id: '22222222-2222-4222-8222-222222222222',
                name: 'child.zip',
                path: '/',
                parent: parent.body.id,
                artifacts: [],
            },
        }, true);

        assert.equal(res.body.parent, parent.body.id);

        const detached = await flight.fetch(`/api/profile/asset/${res.body.id}`, {
            method: 'PATCH',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                parent: null,
            },
        }, true);
        assert.equal(detached.body.parent, null);

        const cyclic = await flight.fetch(`/api/profile/asset/${parent.body.id}`, {
            method: 'PATCH',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                parent: parent.body.id,
            },
        }, false);
        assert.equal(cyclic.status, 400);

        for (const id of [parent.body.id, res.body.id]) {
            await flight.fetch(`/api/profile/asset/${id}`, {
                method: 'DELETE',
                auth: {
                    bearer: flight.token.admin,
                },
            }, true);
        }
    } catch (err) {
        assert.ifError(err);
    } finally {
        Sinon.restore();
    }
});

test('PATCH: api/profile/asset/9e286ca6-1932-4365-804b-7dd4830f01d7', async () => {
    try {
        Sinon.stub(S3Client.prototype, 'send').callsFake((command) => {
            assert.ok(command instanceof HeadObjectCommand);

            assert.deepEqual(command.input, {
                Bucket: 'fake-asset-bucket',
                Key: 'profile/admin@example.com/9e286ca6-1932-4365-804b-7dd4830f01d7.zip',
            });

            return Promise.resolve({
                ContentLength: 123,
            });
        });

        const res = await flight.fetch('/api/profile/asset/9e286ca6-1932-4365-804b-7dd4830f01d7', {
            method: 'PATCH',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                channels: [42, 7],
            },
        }, true);

        assert.ok(res.body.created, 'has created');
        res.body.created = '2025-09-12T00:12:46.016Z';
        assert.ok(res.body.updated, 'has updated');
        res.body.updated = '2025-09-12T00:12:46.016Z';

        assert.deepEqual(res.body, {
            id: '9e286ca6-1932-4365-804b-7dd4830f01d7',
            created: '2025-09-12T00:12:46.016Z',
            updated: '2025-09-12T00:12:46.016Z',
            username: 'admin@example.com',
            parent: null,
            path: '/',
            name: 'example.zip',
            iconset: null,
            size: 123,
            channels: [7, 42],
            artifacts: [],
        });
    } catch (err) {
        assert.ifError(err);
    } finally {
        Sinon.restore();
    }
});

test('DELETE: api/profile/asset/9e286ca6-1932-4365-804b-7dd4830f01d7 cascades channel rows', async () => {
    try {
        const deletedPrefixes = new Set<string>();
        Sinon.stub(S3Client.prototype, 'send').callsFake((command) => {
            if (command instanceof HeadObjectCommand) {
                return Promise.resolve({
                    ContentLength: 123,
                });
            } else if (command instanceof ListObjectsV2Command) {
                deletedPrefixes.add(String(command.input.Prefix));
                return Promise.resolve({
                    Contents: [],
                });
            } else if (command instanceof DeleteObjectsCommand) {
                return Promise.resolve({});
            }

            throw new Error(`Unknown S3 Command: ${command.constructor.name}`);
        });

        const child = await flight.fetch('/api/profile/asset', {
            method: 'POST',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                id: '33333333-3333-4333-8333-333333333333',
                name: 'child.pmtiles',
                parent: '9e286ca6-1932-4365-804b-7dd4830f01d7',
                path: '/',
                artifacts: [],
            },
        }, true);
        assert.equal(child.body.parent, '9e286ca6-1932-4365-804b-7dd4830f01d7');

        const res = await flight.fetch('/api/profile/asset/9e286ca6-1932-4365-804b-7dd4830f01d7', {
            method: 'DELETE',
            auth: {
                bearer: flight.token.admin,
            },
        }, true);

        assert.deepEqual(res.body, {
            status: 200,
            message: 'Asset Deleted',
        });
        assert.deepEqual(deletedPrefixes, new Set([
            'profile/admin@example.com/9e286ca6-1932-4365-804b-7dd4830f01d7',
            'profile/admin@example.com/33333333-3333-4333-8333-333333333333',
        ]));

        const rows = await flight.config?.pg.select().from(ProfileFileChannel);
        assert.deepEqual(rows, []);
    } catch (err) {
        assert.ifError(err);
    } finally {
        Sinon.restore();
    }
});

test('GET: api/profile/asset includes channel shared files', async () => {
    try {
        flight.tak.mockMarti.unshift(async (request, response) => {
            if (request.method === 'GET' && request.url === '/Marti/api/groups/all?useCache=true') {
                response.setHeader('Content-Type', 'application/json');
                response.write(JSON.stringify({
                    version: '3',
                    type: 'com.bbn.marti.remote.groups.Group',
                    data: [{
                        name: 'Shared Ops',
                        direction: 'OUT',
                        active: true,
                        bitpos: 42,
                    }],
                }));
                response.end();
                return true;
            }

            return false;
        });

        await flight.config?.models.Profile.generate({
            username: 'shared@example.com',
            disabled: false,
            system_admin: false,
            auth: {
                cert: 'shared-cert',
                key: 'shared-key',
            },
        });

        await flight.config?.models.ProfileFile.generate({
            id: '1db1f443-23e2-44b1-b879-fab2db95ce66',
            username: 'shared@example.com',
            path: '/Shared',
            name: 'shared.zip',
            iconset: null,
            size: 456,
            artifacts: [],
        });

        await flight.config?.pg.insert(ProfileFileChannel).values({
            file: '1db1f443-23e2-44b1-b879-fab2db95ce66',
            channel: 42n,
        });

        const res = await flight.fetch('/api/profile/asset', {
            method: 'GET',
            auth: {
                bearer: flight.token.admin,
            },
        }, true);

        assert.equal(res.body.total, 1);
        assert.equal(res.body.tiles.url, `${flight.base}/tiles/profile/admin@example.com/`);

        const shared = res.body.items.find((item: { id: string }) => item.id === '1db1f443-23e2-44b1-b879-fab2db95ce66');
        assert.ok(shared);
        assert.equal(shared.username, 'shared@example.com');
        assert.deepEqual(shared.channels, [42]);
    } catch (err) {
        assert.ifError(err);
    }
});

test('GET: api/profile/asset/:asset.:ext - channel shared file is downloadable', async () => {
    try {
        Sinon.stub(S3Client.prototype, 'send').callsFake((command) => {
            assert.ok(command instanceof GetObjectCommand);

            assert.deepEqual(command.input, {
                Bucket: 'fake-asset-bucket',
                Key: 'profile/shared@example.com/1db1f443-23e2-44b1-b879-fab2db95ce66.zip',
            });

            return Promise.resolve({
                Body: Readable.from(['shared-body']),
                ContentLength: 11,
                ContentType: 'application/zip',
            });
        });

        const res = await flight.fetch('/api/profile/asset/1db1f443-23e2-44b1-b879-fab2db95ce66.zip', {
            method: 'GET',
            auth: {
                bearer: flight.token.admin,
            },
        }, {
            json: false,
        });

        assert.equal(res.status, 200);
        assert.equal(res.headers.get('content-length'), '11');
        assert.equal(res.headers.get('content-type'), 'application/zip');
        assert.equal(res.body, 'shared-body');
    } catch (err) {
        assert.ifError(err);
    } finally {
        Sinon.restore();
    }
});

test('GET: api/profile/asset/:asset.:ext - unshared file from another user is forbidden', async () => {
    try {
        await flight.config?.models.Profile.generate({
            username: 'private@example.com',
            disabled: false,
            system_admin: false,
            auth: {
                cert: 'private-cert',
                key: 'private-key',
            },
        });

        await flight.config?.models.ProfileFile.generate({
            id: '7c1c2a3e-5d6f-4a7b-8c9d-0e1f2a3b4c5d',
            username: 'private@example.com',
            path: '/',
            name: 'private.zip',
            iconset: null,
            size: 12,
            artifacts: [],
        });

        const s3 = Sinon.stub(S3Client.prototype, 'send');

        const res = await flight.fetch('/api/profile/asset/7c1c2a3e-5d6f-4a7b-8c9d-0e1f2a3b4c5d.zip', {
            method: 'GET',
            auth: {
                bearer: flight.token.admin,
            },
        }, false);

        assert.equal(res.status, 403);
        assert.equal(res.body.message, 'You do not have permission to view this asset');
        assert.equal(s3.callCount, 0);
    } catch (err) {
        assert.ifError(err);
    } finally {
        Sinon.restore();
    }
});

/** Report one channel to every certificate, active, with the given directions */
function memberOf(directions: string[], bitpos = 7, name = 'SAR') {
    return async (request: IncomingMessage, response: ServerResponse): Promise<boolean> => {
        if (request.method !== 'GET' || request.url !== '/Marti/api/groups/all?useCache=true') return false;

        response.setHeader('Content-Type', 'application/json');
        response.write(JSON.stringify({
            version: '3',
            type: 'com.bbn.marti.remote.groups.Group',
            data: directions.map(direction => ({ name, direction, created: '2026-01-01', type: 'SYSTEM', bitpos, active: true })),
        }));
        response.end();
        return true;
    };
}

test('PATCH: api/profile/asset/:asset - sharing takes a Channel the user can send to', async () => {
    const readOnly = memberOf(['OUT'], 9, 'Read Only');
    const both = memberOf(['IN', 'OUT'], 9, 'Read Write');

    try {
        await flight.config?.models.ProfileFile.generate({
            id: '5f0c2a52-6f0b-4d6d-9d0e-3a1b8b1f7c11',
            username: 'admin@example.com',
            path: '/',
            name: 'channel-check.zip',
            iconset: null,
            size: 1,
            artifacts: [],
        });

        flight.tak.mockMarti.unshift(readOnly);
        await flight.refreshChannels('admin@example.com');

        const refused = await flight.fetch('/api/profile/asset/5f0c2a52-6f0b-4d6d-9d0e-3a1b8b1f7c11', {
            method: 'PATCH',
            auth: { bearer: flight.token.admin },
            body: { channels: [9] },
        }, false);
        assert.equal(refused.status, 400);
        assert.equal(refused.body.message, 'channels contains Channels that do not exist or that you are not able to send to: 9');

        flight.tak.mockMarti.splice(flight.tak.mockMarti.indexOf(readOnly), 1, both);
        await flight.refreshChannels('admin@example.com');

        const shared = await flight.fetch('/api/profile/asset/5f0c2a52-6f0b-4d6d-9d0e-3a1b8b1f7c11', {
            method: 'PATCH',
            auth: { bearer: flight.token.admin },
            body: { channels: [9] },
        }, true);
        assert.deepEqual(shared.body.channels, [9]);
    } catch (err) {
        assert.ifError(err);
    } finally {
        for (const mock of [readOnly, both]) {
            const index = flight.tak.mockMarti.indexOf(mock);
            if (index !== -1) flight.tak.mockMarti.splice(index, 1);
        }
        await flight.refreshChannels('admin@example.com');
    }
});

flight.landing();

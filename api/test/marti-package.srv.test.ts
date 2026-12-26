import test from 'node:test';
import assert from 'node:assert';
import { Busboy } from '@fastify/busboy';
import os from 'node:os';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import Flight from './flight.js';
import { DataPackage } from '@tak-ps/node-cot';
import FileCommands from '@tak-ps/node-tak/lib/api/files';
import Sinon from 'sinon';
import stream2buffer from '../stateless/lib/stream.js';
import S3 from '../common/aws/s3.js';
import { Readable } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';

const flight = new Flight();

flight.init({ takserver: true });
flight.takeoff();
flight.user();

test('GET: api/marti/package - empty', async () => {
    try {
        flight.tak.mockMarti.unshift(async (request: IncomingMessage, response: ServerResponse) => {
            if (!request.method || !request.url) {
                return false;
            } else if (request.method === 'GET' && request.url === '/Marti/sync/search?tool=public') {
                response.setHeader('Content-Type', 'application/json');
                response.write(JSON.stringify({
                    resultCount: 0,
                    results: [],
                }));
                response.end();

                return true;
            } else {
                return false;
            }
        });

        const res = await flight.fetch('/api/marti/package', {
            method: 'GET',
            auth: {
                bearer: flight.token.admin,
            },
        }, true);

        assert.deepEqual(res.body, {
            total: 0,
            items: [],
        });
    } catch (err) {
        assert.ifError(err);
    }

    flight.tak.reset();
});

test('GET api/marti/package/:uid - includes channels from the newest duplicate-hash metadata row', async () => {
    try {
        flight.tak.mockMarti.unshift(async (request: IncomingMessage, response: ServerResponse) => {
            if (!request.method || !request.url) {
                return false;
            } else if (request.method === 'GET' && request.url.includes('/Marti/sync/search?uid=visible-pkg-uid')) {
                response.setHeader('Content-Type', 'application/json');
                response.write(JSON.stringify({
                    resultCount: 2,
                    results: [{
                        UID: 'visible-pkg-uid',
                        SubmissionDateTime: '2024-01-01T00:00:00.000Z',
                        Keywords: ['older'],
                        Tool: 'public',
                        Size: 123,
                        MIMEType: 'application/zip',
                        EXPIRATION: '-1',
                        SubmissionUser: 'pkgowner@example.com',
                        PrimaryKey: 'older-primary',
                        Hash: 'older-hash',
                        CreatorUid: 'pkgowner',
                        Name: 'Visible Package',
                    }, {
                        UID: 'visible-pkg-uid',
                        SubmissionDateTime: '2025-01-01T00:00:00.000Z',
                        Keywords: ['latest'],
                        Tool: 'public',
                        Size: 456,
                        MIMEType: 'application/zip',
                        EXPIRATION: '-1',
                        SubmissionUser: 'someone-else@example.com',
                        PrimaryKey: 'latest-primary',
                        Hash: 'latest-hash',
                        CreatorUid: 'pkgowner',
                        Name: 'Visible Package',
                    }],
                }));
                response.end();

                return true;
            } else if (request.method === 'GET' && request.url.includes('/Marti/api/files/metadata')) {
                response.setHeader('Content-Type', 'application/json');
                response.write(JSON.stringify({
                    data: [{
                        Name: 'Visible Package',
                        Hash: 'latest-hash',
                        Time: '2024-01-01T00:00:00.000Z',
                        Groups: 'Blue',
                    }, {
                        Name: 'Visible Package',
                        Hash: 'latest-hash',
                        Time: '2025-01-01T00:00:00.000Z',
                        Groups: 'Blue, Red',
                    }],
                }));
                response.end();

                return true;
            } else {
                return false;
            }
        });

        const res = await flight.fetch('/api/marti/package/visible-pkg-uid', {
            method: 'GET',
            auth: {
                bearer: flight.token.admin,
            },
        }, true);

        assert.equal(res.status, 200);
        assert.equal(res.body.hash, 'latest-hash');
        assert.deepEqual(res.body.channels, ['Blue', 'Red']);
    } catch (err) {
        assert.ifError(err);
    }

    flight.tak.reset();
});

test('POST api/marti/package - Upload Data Package', async () => {
    const outputPath = path.resolve(os.tmpdir(), randomUUID() + '.zip');

    try {
        flight.tak.mockMarti.unshift(async (request: IncomingMessage, response: ServerResponse) => {
            if (!request.method || !request.url) {
                return false;
            } else if (request.method === 'POST' && request.url.includes('/Marti/sync/missionupload')) {
                await new Promise((resolve, reject) => {
                    const contentType = request.headers['content-type'];
                    if (!contentType) {
                        reject(new Error('Missing Content-Type Header'));
                        return;
                    }

                    const bb = new Busboy({
                        headers: {
                            'content-type': contentType,
                        },
                        limits: {
                            files: 1,
                        },
                    });

                    bb.on('file', (fieldname, file) => {
                        const writeStream = fs.createWriteStream(outputPath);

                        file.pipe(writeStream);

                        writeStream.on('finish', () => {
                            resolve(true);
                        });

                        writeStream.on('error', (err) => {
                            reject(err);
                        });
                    });

                    bb.on('error', (err) => {
                        reject(err);
                    });

                    request.pipe(bb);
                });

                const dp = await DataPackage.parse(outputPath);

                assert.equal(dp.settings.name, 'SingleFeaturePackage');
                assert.equal(dp.contents.length, 1);
                assert.ok(dp.contents[0]._attributes.zipEntry.endsWith('.cot'));

                await dp.destroy();

                response.setHeader('Content-Type', 'application/json');
                response.write(JSON.stringify({
                    UID: 'test',
                    SubmissionDateTime: new Date().toISOString(),
                    Keywords: ['test'],
                    MIMEType: 'application/zip',
                    SubmissionUser: 'testuser',
                    PrimaryKey: '123',
                    Hash: 'abc123',
                    CreatorUid: 'creator123',
                    Name: 'Test Package',
                }));
                response.end();

                return true;
            } else if (request.method === 'GET' && request.url.includes('/Marti/sync/search')) {
                response.setHeader('Content-Type', 'application/json');
                response.write(JSON.stringify({
                    resultCount: 1,
                    results: [{
                        UID: 'test',
                        SubmissionDateTime: new Date().toISOString(),
                        Keywords: ['test'],
                        Tool: 'public',
                        Size: 123,
                        MIMEType: 'application/zip',
                        EXPIRATION: -1,
                        SubmissionUser: 'testuser',
                        PrimaryKey: '123',
                        Hash: 'abc123',
                        CreatorUid: 'creator123',
                        Name: 'Test Package',
                    }],
                }));
                response.end();

                return true;
            } else {
                return false;
            }
        });

        const body = new FormData();
        const file = await fsp.readFile(new URL('./data/SingleFeaturePackage.zip', import.meta.url));

        body.append('file', new Blob([new Uint8Array(file)], {
            type: 'application/zip',
        }), 'SingleFeaturePackage.zip');

        await flight.fetch('/api/marti/package', {
            method: 'POST',
            auth: {
                bearer: flight.token.admin,
            },
            body,
        }, true);
    } catch (err) {
        assert.ifError(err);
    }

    flight.tak.reset();
});

test('POST api/marti/package - Upload KML', async () => {
    const outputPath = path.resolve(os.tmpdir(), randomUUID() + '.zip');

    try {
        flight.tak.mockMarti.push(async (request: IncomingMessage, response: ServerResponse) => {
            if (!request.method || !request.url) {
                return false;
            } else if (request.method === 'POST' && request.url.includes('/Marti/sync/missionupload')) {
                await new Promise((resolve, reject) => {
                    const contentType = request.headers['content-type'];
                    if (!contentType) {
                        reject(new Error('Missing Content-Type Header'));
                        return;
                    }

                    const bb = new Busboy({
                        headers: {
                            'content-type': contentType,
                        },
                        limits: {
                            files: 1,
                        },
                    });

                    bb.on('file', (fieldname, file) => {
                        const writeStream = fs.createWriteStream(outputPath);

                        file.pipe(writeStream);

                        writeStream.on('finish', () => {
                            resolve(true);
                        });

                        writeStream.on('error', (err) => {
                            reject(err);
                        });
                    });

                    bb.on('error', (err) => {
                        reject(err);
                    });

                    request.pipe(bb);
                });

                const dp = await DataPackage.parse(outputPath);

                assert.equal(dp.contents.length, 1);
                assert.ok(dp.contents[0]._attributes.zipEntry.endsWith('.kml'));

                const kmlContent = (await dp.getFileBuffer(dp.contents[0]._attributes.zipEntry)).toString();
                const originalKml = await fsp.readFile(new URL('./data/point.kml', import.meta.url), 'utf8');
                assert.equal(kmlContent, originalKml);

                await dp.destroy();

                response.setHeader('Content-Type', 'application/json');
                response.write(JSON.stringify({
                    UID: 'test',
                    SubmissionDateTime: new Date().toISOString(),
                    Keywords: ['test'],
                    MIMEType: 'application/zip',
                    SubmissionUser: 'testuser',
                    PrimaryKey: '123',
                    Hash: 'abc123',
                    CreatorUid: 'creator123',
                    Name: 'Test Package',
                }));
                response.end();

                return true;
            } else if (request.method === 'GET' && request.url.includes('/Marti/sync/search')) {
                response.setHeader('Content-Type', 'application/json');
                response.write(JSON.stringify({
                    resultCount: 1,
                    results: [{
                        UID: 'test',
                        SubmissionDateTime: new Date().toISOString(),
                        Keywords: ['test'],
                        Tool: 'public',
                        Size: 123,
                        MIMEType: 'application/zip',
                        EXPIRATION: -1,
                        SubmissionUser: 'testuser',
                        PrimaryKey: '123',
                        Hash: 'abc123',
                        CreatorUid: 'creator123',
                        Name: 'Test Package',
                    }],
                }));
                response.end();

                return true;
            } else {
                return false;
            }
        });

        const body = new FormData();
        const file = await fsp.readFile(new URL('./data/point.kml', import.meta.url));

        body.append('file', new Blob([new Uint8Array(file)], {
            type: 'application/vnd.google-earth.kml+xml',
        }), 'point.kml');

        await flight.fetch('/api/marti/package', {
            method: 'POST',
            auth: {
                bearer: flight.token.admin,
            },
            body,
        }, true);
    } catch (err) {
        assert.ifError(err);
    }

    flight.tak.reset();
});

test('PUT api/marti/package - private package upload uses application/zip for finalized data package content', async () => {
    const outputPath = path.resolve(os.tmpdir(), randomUUID() + '.zip');
    let uploadHit = false;

    try {
        flight.tak.mockMarti.unshift(async (request: IncomingMessage, response: ServerResponse) => {
            if (!request.method || !request.url) {
                return false;
            }

            const url = new URL(request.url, 'http://takserver');

            if (request.method === 'POST' && url.pathname === '/Marti/sync/upload') {
                uploadHit = true;

                assert.equal(request.headers['content-type'], 'application/zip');

                await fsp.writeFile(outputPath, await stream2buffer(request));

                const dp = await DataPackage.parse(outputPath);

                assert.equal(dp.contents.length, 1);
                assert.ok(dp.contents[0]._attributes.zipEntry.endsWith('.cot'));

                await dp.destroy();

                response.setHeader('Content-Type', 'text/plain');
                response.write(JSON.stringify({
                    UID: 'private-upload',
                    SubmissionDateTime: new Date().toISOString(),
                    Keywords: [],
                    MIMEType: 'application/zip',
                    SubmissionUser: 'admin@example.com',
                    PrimaryKey: 'private-primary',
                    Hash: 'private-hash',
                    CreatorUid: 'admin',
                    Name: 'private-hash',
                }));
                response.end();

                return true;
            }

            return false;
        });

        const res = await flight.fetch('/api/marti/package', {
            method: 'PUT',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                public: false,
                keywords: [],
                destinations: [],
                assets: [],
                basemaps: [],
                features: [{
                    id: 'feature-1',
                    type: 'Feature',
                    properties: {},
                    geometry: {
                        type: 'Point',
                        coordinates: [-77.0365, 38.8977],
                    },
                }],
            },
        }, true);

        assert.equal(res.status, 200);
        assert.equal(uploadHit, true);
        assert.equal(res.body.Hash, 'private-hash');
    } catch (err) {
        assert.ifError(err);
    }

    flight.tak.reset();
});

test('PUT api/marti/package - mission destination attaches files by hash before uploading a CoT-only package as the subscription uid', async () => {
    const guid = 'b32576c2-f7f1-4657-823f-3ed5ced37d23';
    const packagePath = path.resolve(os.tmpdir(), randomUUID() + '.zip');
    const missionPackagePath = path.resolve(os.tmpdir(), randomUUID() + '.zip');

    let missionUploadUrl: URL | undefined;
    let attachmentUploadUrl: URL | undefined;
    let attachedHashes: string[] | undefined;
    const order: string[] = [];

    try {
        flight.tak.mockMarti.unshift(async (request: IncomingMessage, response: ServerResponse) => {
            if (!request.method || !request.url) return false;

            if (request.method === 'PUT' && request.url.includes(`/Marti/api/missions/guid/${guid}/subscription`)) {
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
                            permissions: ['MISSION_WRITE', 'MISSION_READ'],
                        },
                    },
                }));
                response.end();
                return true;
            }

            return false;
        });

        const overlay = await flight.fetch('/api/profile/overlay', {
            method: 'POST',
            auth: { bearer: flight.token.admin },
            body: {
                name: 'Package Mission',
                mode: 'mission',
                mode_id: guid,
                url: `https://tak.example.com/Marti/api/missions/guid/${guid}`,
            },
        }, false);

        assert.equal(overlay.status, 200, `POST overlay failed: ${JSON.stringify(overlay.body)}`);

        flight.tak.reset();

        Sinon.stub(S3, 'list').resolves([{
            Key: 'attachment/att-hash/photo.jpg',
            Size: 9,
            LastModified: new Date(),
            ETag: '"abc"',
        }]);
        Sinon.stub(S3, 'get').callsFake(async () => Readable.from([Buffer.from('jpg-bytes')]));

        flight.tak.mockMarti.unshift(async (request: IncomingMessage, response: ServerResponse) => {
            if (!request.method || !request.url) return false;

            const url = new URL(request.url, 'http://takserver');

            if (request.method === 'POST' && url.pathname === '/Marti/sync/upload') {
                const body = await stream2buffer(request);

                if (url.searchParams.get('name') === 'photo.jpg') {
                    // Raw attachment upload - stored under its own sha256 so the hash in the CoT's attachment_list resolves
                    attachmentUploadUrl = url;
                    order.push('attachment-upload');
                    assert.equal(body.toString(), 'jpg-bytes');

                    response.setHeader('Content-Type', 'text/plain');
                    response.write(JSON.stringify({
                        UID: 'att-uid',
                        SubmissionDateTime: new Date().toISOString(),
                        Keywords: [],
                        MIMEType: 'image/jpeg',
                        SubmissionUser: 'admin@example.com',
                        PrimaryKey: 'att-primary',
                        Hash: 'att-tak-hash',
                        CreatorUid: 'admin',
                        Name: 'photo.jpg',
                    }));
                    response.end();
                    return true;
                }

                // Private share package still carries the CoT and its attachment
                await fsp.writeFile(packagePath, body);
                const dp = await DataPackage.parse(packagePath);
                const entries = dp.contents.map(c => c._attributes.zipEntry);
                assert.equal(entries.length, 2);
                assert.ok(entries.some(e => e.endsWith('.cot')));
                assert.ok(entries.some(e => e.endsWith('/photo.jpg')));
                await dp.destroy();

                response.setHeader('Content-Type', 'text/plain');
                response.write(JSON.stringify({
                    UID: 'mission-upload',
                    SubmissionDateTime: new Date().toISOString(),
                    Keywords: [],
                    MIMEType: 'application/zip',
                    SubmissionUser: 'admin@example.com',
                    PrimaryKey: 'mission-primary',
                    Hash: 'mission-hash',
                    CreatorUid: 'admin',
                    Name: 'mission-hash',
                }));
                response.end();
                return true;
            } else if (request.method === 'GET' && url.pathname === `/Marti/api/missions/guid/${guid}`) {
                response.setHeader('Content-Type', 'application/json');
                response.write(JSON.stringify({
                    version: '3',
                    type: 'com.bbn.marti.sync.model.Mission',
                    data: [{
                        name: 'Package Mission',
                        guid,
                        description: '',
                        chatRoom: '',
                        baseLayer: '',
                        bbox: '',
                        path: '',
                        classification: '',
                        tool: 'public',
                        keywords: [],
                        creatorUid: 'ANDROID-CloudTAK-admin@example.com',
                        createTime: '2024-01-01T00:00:00Z',
                        externalData: [],
                        feeds: [],
                        mapLayers: [],
                        inviteOnly: false,
                        expiration: -1,
                        uids: [{ data: 'feature-mission-1', timestamp: '2024-01-01T00:00:00Z' }],
                        contents: [],
                        passwordProtected: false,
                    }],
                }));
                response.end();
                return true;
            } else if (request.method === 'PUT' && url.pathname === '/Marti/api/missions/Package%20Mission/contents/missionpackage') {
                missionUploadUrl = url;
                order.push('mission-package');

                // TAK Server ignores the manifest, so the mission package must not carry the attachment
                await fsp.writeFile(missionPackagePath, await stream2buffer(request));
                const dp = await DataPackage.parse(missionPackagePath);
                assert.equal(dp.contents.length, 1);
                assert.ok(dp.contents[0]._attributes.zipEntry.endsWith('.cot'));
                await dp.destroy();

                response.setHeader('Content-Type', 'application/json');
                response.write(JSON.stringify({
                    version: '3',
                    type: 'MissionChange',
                    data: [],
                }));
                response.end();
                return true;
            } else if (request.method === 'PUT' && url.pathname === `/Marti/api/missions/guid/${guid}/contents`) {
                const body = JSON.parse(String(await stream2buffer(request)));
                attachedHashes = body.hashes;
                order.push('attach-contents');

                response.setHeader('Content-Type', 'application/json');
                response.write(JSON.stringify({
                    version: '3',
                    type: 'Mission',
                    data: [],
                }));
                response.end();
                return true;
            }

            return false;
        });

        const res = await flight.fetch('/api/marti/package', {
            method: 'PUT',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                public: false,
                keywords: [],
                destinations: [{ mission: guid }],
                assets: [],
                basemaps: [],
                features: [{
                    id: 'feature-mission-1',
                    type: 'Feature',
                    properties: {
                        attachments: ['att-hash'],
                    },
                    geometry: {
                        type: 'Point',
                        coordinates: [-77.0365, 38.8977],
                    },
                }],
            },
        }, true);

        assert.equal(res.status, 200);
        assert.ok(missionUploadUrl, 'Mission package upload was not called');
        assert.equal(missionUploadUrl.searchParams.get('creatorUid'), 'ANDROID-CloudTAK-admin@example.com');
        assert.ok(attachmentUploadUrl, 'Attachment was not uploaded to TAK Server');
        assert.equal(attachmentUploadUrl.searchParams.get('uid'), null);
        assert.deepEqual(attachedHashes, ['att-tak-hash']);
        // The file must be in the Mission before the CoT so clients can resolve the attachment_list hash on import
        assert.deepEqual(order, ['attachment-upload', 'attach-contents', 'mission-package']);
    } catch (err) {
        assert.ifError(err);
    }

    Sinon.restore();
    flight.tak.reset();
    await fsp.rm(packagePath, { force: true });
    await fsp.rm(missionPackagePath, { force: true });
});

flight.user({ username: 'pkgowner', admin: false });
flight.user({ username: 'pkgviewer', admin: false });

test('PATCH api/marti/package/:uid - Owner with overlapping active channel can update latest package metadata', async () => {
    let searchCount = 0;
    let groupsHandlerHit = false;
    let uploadHit = false;

    try {
        flight.tak.mockMarti.unshift(async (request: IncomingMessage, response: ServerResponse) => {
            if (!request.method || !request.url) {
                return false;
            } else if (request.method === 'GET' && request.url.includes('/Marti/sync/search?uid=patch-pkg-uid')) {
                searchCount++;

                response.setHeader('Content-Type', 'application/json');
                response.write(JSON.stringify({
                    resultCount: 2,
                    results: [{
                        UID: 'patch-pkg-uid',
                        SubmissionDateTime: '2024-01-01T00:00:00.000Z',
                        Keywords: ['older'],
                        Tool: 'public',
                        Size: 123,
                        MIMEType: 'application/zip',
                        EXPIRATION: '-1',
                        SubmissionUser: 'someone-else@example.com',
                        PrimaryKey: 'older-primary',
                        Hash: 'older-hash',
                        CreatorUid: 'pkgowner',
                        Name: 'Patch Package',
                    }, {
                        UID: 'patch-pkg-uid',
                        SubmissionDateTime: '2025-01-01T00:00:00.000Z',
                        Keywords: searchCount > 1 ? ['updated'] : ['latest'],
                        Tool: 'public',
                        Size: 456,
                        MIMEType: 'application/zip',
                        EXPIRATION: searchCount > 1 ? '1234567890' : '-1',
                        SubmissionUser: 'pkgowner@example.com',
                        PrimaryKey: 'latest-primary',
                        Hash: 'latest-hash',
                        CreatorUid: 'pkgowner',
                        Name: 'Patch Package',
                    }],
                }));
                response.end();

                return true;
            } else if (request.method === 'GET' && request.url === '/Marti/sync/content?hash=latest-hash') {
                response.writeHead(200, {
                    'Content-Type': 'application/zip',
                });
                response.end(Buffer.from('zip-payload'));

                return true;
            } else if (request.method === 'GET' && request.url === '/Marti/api/groups/all?useCache=true') {
                groupsHandlerHit = true;
                response.setHeader('Content-Type', 'application/json');
                response.write(JSON.stringify({
                    version: '3',
                    type: 'com.bbn.marti.remote.groups.Group',
                    data: [{
                        name: 'Blue',
                        direction: 'IN',
                        created: new Date().toISOString(),
                        type: 'SYSTEM',
                        bitpos: 1,
                        active: true,
                    }, {
                        name: 'Red',
                        direction: 'IN',
                        created: new Date().toISOString(),
                        type: 'SYSTEM',
                        bitpos: 2,
                        active: false,
                    }],
                }));
                response.end();

                return true;
            } else if (request.method === 'GET' && request.url.includes('/Marti/api/files/metadata')) {
                response.setHeader('Content-Type', 'application/json');
                response.write(JSON.stringify({
                    data: [{
                        Name: 'Patch Package',
                        Hash: 'latest-hash',
                        Time: '2024-01-01T00:00:00.000Z',
                        Groups: 'Blue',
                    }, {
                        Name: 'Patch Package',
                        Hash: 'latest-hash',
                        Time: searchCount > 1 ? '2025-01-01T00:00:00.000Z' : '2024-01-01T00:00:00.000Z',
                        Groups: searchCount > 1 ? 'Blue, Red' : 'Blue',
                    }],
                }));
                response.end();

                return true;
            } else if (request.method === 'POST' && request.url === '/Marti/sync/missionupload?filename=Patch+Package&creatorUid=pkgowner&hash=latest-hash&mimetype=application%2Fzip&keyword=missionpackage&keyword=updated&Groups=Blue&Groups=Red') {
                uploadHit = true;
                response.writeHead(200);
                response.end('http://takserver/Marti/sync/content?hash=latest-hash');

                return true;
            } else if (request.method === 'PUT' && request.url === '/Marti/api/sync/metadata/latest-hash/keywords') {
                const body = await stream2buffer(request);

                assert.deepEqual(JSON.parse(body.toString()), ['updated']);

                response.writeHead(200);
                response.end();

                return true;
            } else if (request.method === 'PUT' && request.url === '/Marti/api/sync/metadata/latest-hash/expiration?expiration=1234567890') {
                response.writeHead(200);
                response.end();

                return true;
            } else {
                return false;
            }
        });

        const res = await flight.fetch('/api/marti/package/patch-pkg-uid', {
            method: 'PATCH',
            auth: {
                bearer: flight.token.pkgowner,
            },
            body: {
                channels: ['Blue', 'Red'],
                keywords: ['updated'],
                expiration: 1234567890,
            },
        }, true);

        assert.equal(res.status, 200);
        assert.equal(res.body.hash, 'latest-hash');
        assert.deepEqual(res.body.keywords, ['updated']);
        assert.equal(res.body.expiration, 1234567890);
        assert.deepEqual(res.body.channels, ['Blue', 'Red']);
        assert.equal(res.body.items[1].Hash, 'latest-hash');
        assert.equal(groupsHandlerHit, true);
        assert.equal(uploadHit, true);

        const refused = await flight.fetch('/api/marti/package/patch-pkg-uid', {
            method: 'PATCH',
            auth: {
                bearer: flight.token.pkgowner,
            },
            body: {
                channels: ['Blue', 'Green'],
            },
        }, false);

        assert.equal(refused.status, 400);
        assert.equal(refused.body.message, 'channels contains Channels that do not exist or that you are not able to send to: Green');

        const empty = await flight.fetch('/api/marti/package/patch-pkg-uid', {
            method: 'PATCH',
            auth: {
                bearer: flight.token.pkgowner,
            },
            body: {
                channels: [],
            },
        }, false);

        assert.equal(empty.status, 400);
    } catch (err) {
        assert.ifError(err);
    } finally {
        flight.stateful?.conns.delete('pkgowner@example.com');
    }

    flight.tak.reset();
});

test('PATCH api/marti/package/:uid - closes downloaded content when channel upload fails', async () => {
    const content = {
        destroyed: false,
        readableEnded: false,
        resume() {},
        destroy() {
            this.destroyed = true;
            return this;
        },
    };

    const resumeSpy = Sinon.spy(content, 'resume');
    const destroySpy = Sinon.spy(content, 'destroy');
    const uploadError = new Error('mission upload exploded');

    try {
        Sinon.stub(FileCommands.prototype, 'download').resolves(content as never);
        Sinon.stub(FileCommands.prototype, 'uploadPackage').rejects(uploadError);

        flight.tak.mockMarti.unshift(async (request: IncomingMessage, response: ServerResponse) => {
            if (!request.method || !request.url) {
                return false;
            } else if (request.method === 'GET' && request.url.includes('/Marti/sync/search?uid=failed-upload-pkg-uid')) {
                response.setHeader('Content-Type', 'application/json');
                response.write(JSON.stringify({
                    resultCount: 1,
                    results: [{
                        UID: 'failed-upload-pkg-uid',
                        SubmissionDateTime: '2025-01-01T00:00:00.000Z',
                        Keywords: ['latest'],
                        Tool: 'public',
                        Size: 456,
                        MIMEType: 'application/zip',
                        EXPIRATION: '-1',
                        SubmissionUser: 'pkgowner@example.com',
                        PrimaryKey: 'failed-primary',
                        Hash: 'failed-hash',
                        CreatorUid: 'pkgowner',
                        Name: 'Failed Upload Package',
                    }],
                }));
                response.end();

                return true;
            } else {
                return false;
            }
        });

        const res = await flight.fetch('/api/marti/package/failed-upload-pkg-uid', {
            method: 'PATCH',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                channels: ['Blue'],
            },
        }, false);

        assert.equal(res.status, 500);
        assert.equal(destroySpy.called || resumeSpy.called, true);
    } catch (err) {
        assert.ifError(err);
    } finally {
        Sinon.restore();
    }

    flight.tak.reset();
});

test('PATCH api/marti/package/:uid - User without overlapping active channel cannot update', async () => {
    let attemptedUpdate = false;

    try {
        flight.tak.mockMarti.unshift(async (request: IncomingMessage, response: ServerResponse) => {
            if (!request.method || !request.url) {
                return false;
            } else if (request.method === 'GET' && request.url.includes('/Marti/sync/search?uid=forbidden-pkg-uid')) {
                response.setHeader('Content-Type', 'application/json');
                response.write(JSON.stringify({
                    resultCount: 1,
                    results: [{
                        UID: 'forbidden-pkg-uid',
                        SubmissionDateTime: '2025-01-01T00:00:00.000Z',
                        Keywords: ['latest'],
                        Tool: 'public',
                        Size: 456,
                        MIMEType: 'application/zip',
                        EXPIRATION: '-1',
                        SubmissionUser: 'pkgviewer@example.com',
                        PrimaryKey: 'forbidden-primary',
                        Hash: 'forbidden-hash',
                        CreatorUid: 'pkgowner',
                        Name: 'Forbidden Package',
                    }],
                }));
                response.end();

                return true;
            } else if (request.method === 'GET' && request.url === '/Marti/api/groups/all?useCache=true') {
                response.setHeader('Content-Type', 'application/json');
                response.write(JSON.stringify({
                    version: '3',
                    type: 'com.bbn.marti.remote.groups.Group',
                    data: [{
                        name: 'Blue',
                        direction: 'IN',
                        created: new Date().toISOString(),
                        type: 'SYSTEM',
                        bitpos: 1,
                        active: true,
                    }, {
                        name: 'Red',
                        direction: 'IN',
                        created: new Date().toISOString(),
                        type: 'SYSTEM',
                        bitpos: 2,
                        active: false,
                    }],
                }));
                response.end();

                return true;
            } else if (request.method === 'GET' && request.url.includes('/Marti/api/files/metadata')) {
                response.setHeader('Content-Type', 'application/json');
                response.write(JSON.stringify({
                    data: [{
                        Name: 'Forbidden Package',
                        Hash: 'forbidden-hash',
                        Groups: 'Red',
                    }],
                }));
                response.end();

                return true;
            } else if (request.method === 'PUT' && request.url.includes('/Marti/api/sync/metadata/forbidden-hash/')) {
                attemptedUpdate = true;

                response.writeHead(200);
                response.end();

                return true;
            } else {
                return false;
            }
        });

        const res = await flight.fetch('/api/marti/package/forbidden-pkg-uid', {
            method: 'PATCH',
            auth: {
                bearer: flight.token.pkgviewer,
            },
            body: {
                keywords: ['updated'],
            },
        }, false);

        assert.equal(res.status, 403);
        assert.equal(res.body.message, 'Insufficient Access to update Package');
        assert.equal(attemptedUpdate, false);
    } catch (err) {
        assert.ifError(err);
    } finally {
        flight.stateful?.conns.delete('pkgviewer@example.com');
    }

    flight.tak.reset();
});

test('PATCH api/marti/package/:uid - Non-owner with overlapping active channel cannot update', async () => {
    let attemptedUpdate = false;

    try {
        flight.tak.mockMarti.unshift(async (request: IncomingMessage, response: ServerResponse) => {
            if (!request.method || !request.url) {
                return false;
            } else if (request.method === 'GET' && request.url.includes('/Marti/sync/search?uid=nonowner-pkg-uid')) {
                response.setHeader('Content-Type', 'application/json');
                response.write(JSON.stringify({
                    resultCount: 1,
                    results: [{
                        UID: 'nonowner-pkg-uid',
                        SubmissionDateTime: '2025-01-01T00:00:00.000Z',
                        Keywords: ['latest'],
                        Tool: 'public',
                        Size: 456,
                        MIMEType: 'application/zip',
                        EXPIRATION: '-1',
                        SubmissionUser: 'pkgowner@example.com',
                        PrimaryKey: 'nonowner-primary',
                        Hash: 'nonowner-hash',
                        CreatorUid: 'pkgowner',
                        Name: 'Non Owner Package',
                    }],
                }));
                response.end();

                return true;
            } else if (request.method === 'GET' && request.url === '/Marti/api/groups/all?useCache=true') {
                response.setHeader('Content-Type', 'application/json');
                response.write(JSON.stringify({
                    version: '3',
                    type: 'com.bbn.marti.remote.groups.Group',
                    data: [{
                        name: 'Blue',
                        direction: 'IN',
                        created: new Date().toISOString(),
                        type: 'SYSTEM',
                        bitpos: 1,
                        active: true,
                    }, {
                        name: 'Red',
                        direction: 'IN',
                        created: new Date().toISOString(),
                        type: 'SYSTEM',
                        bitpos: 2,
                        active: false,
                    }],
                }));
                response.end();

                return true;
            } else if (request.method === 'GET' && request.url.includes('/Marti/api/files/metadata')) {
                response.setHeader('Content-Type', 'application/json');
                response.write(JSON.stringify({
                    data: [{
                        Name: 'Non Owner Package',
                        Hash: 'nonowner-hash',
                        Groups: 'Blue',
                    }],
                }));
                response.end();

                return true;
            } else if (request.method === 'PUT' && request.url.includes('/Marti/api/sync/metadata/nonowner-hash/')) {
                attemptedUpdate = true;

                response.writeHead(200);
                response.end();

                return true;
            } else {
                return false;
            }
        });

        const res = await flight.fetch('/api/marti/package/nonowner-pkg-uid', {
            method: 'PATCH',
            auth: {
                bearer: flight.token.pkgviewer,
            },
            body: {
                keywords: ['updated'],
            },
        }, false);

        assert.equal(res.status, 403);
        assert.equal(res.body.message, 'Insufficient Access to update Package');
        assert.equal(attemptedUpdate, false);
    } catch (err) {
        assert.ifError(err);
    } finally {
        flight.stateful?.conns.delete('pkgviewer@example.com');
    }

    flight.tak.reset();
});

test('PATCH api/marti/package/:uid - Admin can update any package', async () => {
    let searchCount = 0;

    try {
        flight.tak.mockMarti.push(async (request: IncomingMessage, response: ServerResponse) => {
            if (!request.method || !request.url) {
                return false;
            } else if (request.method === 'GET' && request.url.includes('/Marti/sync/search?uid=admin-pkg-uid')) {
                searchCount++;

                response.setHeader('Content-Type', 'application/json');
                response.write(JSON.stringify({
                    resultCount: 1,
                    results: [{
                        UID: 'admin-pkg-uid',
                        SubmissionDateTime: '2025-01-01T00:00:00.000Z',
                        Keywords: searchCount > 1 ? ['missionpackage', 'admin-updated'] : ['missionpackage', 'latest'],
                        Tool: 'public',
                        Size: 456,
                        MIMEType: 'application/zip',
                        EXPIRATION: '-1',
                        SubmissionUser: 'someone-else@example.com',
                        PrimaryKey: 'admin-primary',
                        Hash: 'admin-hash',
                        CreatorUid: 'someone-else',
                        Name: 'Admin Package',
                    }],
                }));
                response.end();

                return true;
            } else if (request.method === 'PUT' && request.url === '/Marti/api/sync/metadata/admin-hash/keywords') {
                const body = await stream2buffer(request);

                assert.deepEqual(JSON.parse(body.toString()), ['missionpackage', 'admin-updated']);

                response.writeHead(200);
                response.end();

                return true;
            } else if (request.method === 'GET' && request.url.includes('/Marti/api/files/metadata')) {
                response.setHeader('Content-Type', 'application/json');
                response.write(JSON.stringify({
                    data: [{
                        Name: 'Admin Package',
                        Hash: 'admin-hash',
                        Groups: 'Blue',
                    }],
                }));
                response.end();

                return true;
            } else {
                return false;
            }
        });

        const res = await flight.fetch('/api/marti/package/admin-pkg-uid', {
            method: 'PATCH',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                keywords: ['admin-updated'],
            },
        }, true);

        assert.equal(res.status, 200);
        assert.equal(res.body.hash, 'admin-hash');
        assert.deepEqual(res.body.keywords, ['missionpackage', 'admin-updated']);
        assert.deepEqual(res.body.channels, ['Blue']);
    } catch (err) {
        assert.ifError(err);
    }

    flight.tak.reset();
});

test('DELETE api/marti/package/:uid - Owner can delete own package', async () => {
    try {
        flight.tak.mockMarti.push(async (request: IncomingMessage, response: ServerResponse) => {
            if (!request.method || !request.url) {
                return false;
            } else if (request.method === 'GET' && request.url.includes('/Marti/sync/search')) {
                response.setHeader('Content-Type', 'application/json');
                response.write(JSON.stringify({
                    resultCount: 1,
                    results: [{
                        UID: 'owner-pkg-uid',
                        SubmissionDateTime: new Date().toISOString(),
                        Keywords: ['test'],
                        Tool: 'public',
                        Size: 123,
                        MIMEType: 'application/zip',
                        EXPIRATION: -1,
                        SubmissionUser: 'pkgowner@example.com',
                        PrimaryKey: '456',
                        Hash: 'owner-hash-123',
                        CreatorUid: 'pkgowner',
                        Name: 'Owner Package',
                    }],
                }));
                response.end();

                return true;
            } else if (request.method === 'DELETE' && request.url.includes('/Marti/api/files/owner-hash-123')) {
                response.writeHead(200);
                response.end();

                return true;
            } else {
                return false;
            }
        });

        const res = await flight.fetch('/api/marti/package/owner-pkg-uid?hash=owner-hash-123', {
            method: 'DELETE',
            auth: {
                bearer: flight.token.pkgowner,
            },
        }, true);

        assert.equal(res.status, 200);
        assert.deepEqual(res.body, {
            status: 200,
            message: 'Package Deleted',
        });
    } catch (err) {
        assert.ifError(err);
    }

    flight.tak.reset();
});

test('DELETE api/marti/package/:uid - Non-owner non-admin cannot delete', async () => {
    try {
        flight.tak.mockMarti.push(async (request: IncomingMessage, response: ServerResponse) => {
            if (!request.method || !request.url) {
                return false;
            } else if (request.method === 'GET' && request.url.includes('/Marti/sync/search')) {
                response.setHeader('Content-Type', 'application/json');
                response.write(JSON.stringify({
                    resultCount: 1,
                    results: [{
                        UID: 'other-pkg-uid',
                        SubmissionDateTime: new Date().toISOString(),
                        Keywords: ['test'],
                        Tool: 'public',
                        Size: 123,
                        MIMEType: 'application/zip',
                        EXPIRATION: -1,
                        SubmissionUser: 'someone-else@example.com',
                        PrimaryKey: '789',
                        Hash: 'other-hash-456',
                        CreatorUid: 'someone-else',
                        Name: 'Other Package',
                    }],
                }));
                response.end();

                return true;
            } else {
                return false;
            }
        });

        const res = await flight.fetch('/api/marti/package/other-pkg-uid?hash=other-hash-456', {
            method: 'DELETE',
            auth: {
                bearer: flight.token.pkgowner,
            },
        }, false);

        assert.equal(res.status, 403);
        assert.equal(res.body.message, 'Insufficient Access to delete Package');
    } catch (err) {
        assert.ifError(err);
    }

    flight.tak.reset();
});

test('DELETE api/marti/package/:uid - Admin can delete any package', async () => {
    try {
        flight.tak.mockMarti.push(async (request: IncomingMessage, response: ServerResponse) => {
            if (!request.method || !request.url) {
                return false;
            } else if (request.method === 'GET' && request.url.includes('/Marti/sync/search')) {
                response.setHeader('Content-Type', 'application/json');
                response.write(JSON.stringify({
                    resultCount: 1,
                    results: [{
                        UID: 'any-pkg-uid',
                        SubmissionDateTime: new Date().toISOString(),
                        Keywords: ['test'],
                        Tool: 'public',
                        Size: 123,
                        MIMEType: 'application/zip',
                        EXPIRATION: -1,
                        SubmissionUser: 'someone-else@example.com',
                        PrimaryKey: '999',
                        Hash: 'any-hash-789',
                        CreatorUid: 'someone-else',
                        Name: 'Any Package',
                    }],
                }));
                response.end();

                return true;
            } else if (request.method === 'DELETE' && request.url.includes('/Marti/api/files/any-hash-789')) {
                response.writeHead(200);
                response.end();

                return true;
            } else {
                return false;
            }
        });

        const res = await flight.fetch('/api/marti/package/any-pkg-uid?hash=any-hash-789', {
            method: 'DELETE',
            auth: {
                bearer: flight.token.admin,
            },
        }, true);

        assert.equal(res.status, 200);
        assert.deepEqual(res.body, {
            status: 200,
            message: 'Package Deleted',
        });
    } catch (err) {
        assert.ifError(err);
    }

    flight.tak.reset();
});

flight.landing();

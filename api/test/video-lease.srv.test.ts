import test from 'node:test';
import assert from 'node:assert';
import { eq } from 'drizzle-orm';
import { ProfileVideo } from '../common/schema.js';
import Flight from './flight.js';
import { MockAgent, setGlobalDispatcher, getGlobalDispatcher } from 'undici';

const flight = new Flight();

flight.init({ takserver: true });
flight.takeoff();
flight.user();
flight.user({ admin: false });

test('GET: api/video/lease - MediaServer Query', async () => {
    try {
        const res = await flight.fetch('/api/video/lease?impersonate=true&ephemeral=all', {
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
});

let agent: MockAgent;
let originalDispatcher: ReturnType<typeof getGlobalDispatcher>;
let leaseId: number;
let leasePath: string;

test('Mock Media Server Start', async () => {
    originalDispatcher = getGlobalDispatcher();
    agent = new MockAgent();
    agent.disableNetConnect();
    agent.enableNetConnect(new URL(flight.base).host);
    setGlobalDispatcher(agent);

    const mediaClient = agent.get('http://media-server:9997');
    mediaClient.intercept({
        path: '/path',
        method: 'POST',
    }).reply(200, {});

    mediaClient.intercept({
        path: '/v3/config/global/get',
        method: 'GET',
    }).reply(200, {
        api: true,
        apiAddress: ':9997',
        metrics: true,
        metricsAddress: ':9998',
        pprof: false,
        pprofAddress: '',
        playback: false,
        playbackAddress: '',
        rtsp: true,
        rtspAddress: ':8554',
        rtspsAddress: '',
        rtspAuthMethods: [],
        rtmp: true,
        rtmpAddress: ':1935',
        rtmpsAddress: '',
        hls: true,
        hlsAddress: ':8888',
        webrtc: true,
        webrtcAddress: ':8889',
        srt: true,
        srtAddress: ':8890',
    }).persist();

    mediaClient.intercept({
        path: '/path',
        method: 'GET',
    }).reply(200, {
        pageCount: 0,
        itemCount: 0,
        items: [],
    }).persist();

    try {
        await flight.config!.models.Setting.generate({
            key: 'media::url',
            value: 'http://media-server',
        });
    } catch (err) {
        assert.ifError(err);
    }
});

test('POST: api/video/lease - Create Lease', async () => {
    try {
        const res = await flight.fetch('/api/video/lease', {
            method: 'POST',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                name: 'Test Lease',
                duration: 3600,
            },
        }, true);

        assert.equal(res.status, 200, 'Status 200');
        assert.ok(res.body.id, 'Lease ID returned');
        assert.equal(res.body.name, 'Test Lease', 'Name matches');
        leaseId = res.body.id;
        leasePath = res.body.path;
    } catch (err) {
        assert.ifError(err);
    }
});

test('GET: api/video/lease - Active reported from MediaServer', async () => {
    try {
        const res = await flight.fetch('/api/video/lease?impersonate=true&ephemeral=all', {
            method: 'GET',
            auth: {
                bearer: flight.token.admin,
            },
        }, true);

        assert.equal(res.status, 200, 'Status 200');
        assert.equal(res.body.total, 1);
        assert.equal(res.body.items[0].id, leaseId);
        assert.equal(res.body.items[0].active, false, 'Path not reported ready by MediaServer');
    } catch (err) {
        assert.ifError(err);
    }
});

test('GET: api/video/lease/:lease - Get Lease', async () => {
    try {
        const res = await flight.fetch(`/api/video/lease/${leaseId}`, {
            method: 'GET',
            auth: {
                bearer: flight.token.admin,
            },
        }, true);

        assert.equal(res.status, 200, 'Status 200');
        assert.equal(res.body.id, leaseId, 'Lease ID matches');
        assert.equal(res.body.name, 'Test Lease', 'Name matches');
    } catch (err) {
        assert.ifError(err);
    }
});

test('PATCH: api/video/lease/:lease - Update Lease', async () => {
    flight.tak.mockMarti.push(async (request, response) => {
        if (request.method === 'DELETE' && request.url && request.url.startsWith('/Marti/api/video/')) {
            response.setHeader('Content-Type', 'application/json');
            response.write(JSON.stringify({}));
            response.end();
            return true;
        } else if (request.method === 'POST' && request.url && request.url.startsWith('/Marti/api/video')) {
            response.setHeader('Content-Type', 'application/json');
            response.write(JSON.stringify({}));
            response.end();
            return true;
        } else if (request.method === 'GET' && request.url && request.url.startsWith('/Marti/api/video/')) {
            response.setHeader('Content-Type', 'application/json');
            response.write(JSON.stringify({}));
            response.end();
            return true;
        }
        return false;
    });

    const mediaClient = agent.get('http://media-server:9997');

    mediaClient.intercept({
        path: `/path/${leasePath}`,
        method: 'GET',
    }).reply(200, {
        name: leasePath,
        confName: leasePath,
        source: null,
        ready: true,
        readyTime: null,
        tracks: [],
        bytesReceived: 0,
        bytesSent: 0,
        readers: [],
    });

    mediaClient.intercept({
        path: `/path/${leasePath}`,
        method: 'PATCH',
    }).reply(200, {});

    flight.tak.martiRequests.length = 0;

    try {
        const res = await flight.fetch(`/api/video/lease/${leaseId}`, {
            method: 'PATCH',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                name: 'Updated Lease Name',
                recording: false,
                publish: false,
            },
        }, true);

        assert.equal(res.status, 200, 'Status 200');
        assert.equal(res.body.id, leaseId, 'Lease ID matches');
        assert.equal(res.body.name, 'Updated Lease Name', 'Name updated');

        assert.ok(
            flight.tak.martiRequests.includes(`DELETE /Marti/api/video/${leasePath}`),
            'Existing TAK Server video connection removed',
        );
        assert.ok(
            !flight.tak.martiRequests.some(r => r.startsWith('POST /Marti/api/video')),
            'Unpublished lease is not pushed to TAK Server',
        );
    } catch (err) {
        assert.ifError(err);
    }
});

test('PATCH: api/video/lease/:lease - Publish pushes to TAK Server', async () => {
    const mediaClient = agent.get('http://media-server:9997');

    mediaClient.intercept({
        path: `/path/${leasePath}`,
        method: 'GET',
    }).reply(200, {
        name: leasePath,
        confName: leasePath,
        source: null,
        ready: true,
        readyTime: null,
        tracks: [],
        bytesReceived: 0,
        bytesSent: 0,
        readers: [],
    });

    mediaClient.intercept({
        path: `/path/${leasePath}`,
        method: 'PATCH',
    }).reply(200, {});

    let pushed: { videoConnections: Array<{ feeds: Array<{ url: string }> }> } | undefined;
    flight.tak.mockMarti.unshift(async (request, response) => {
        if (request.method === 'POST' && request.url && request.url.startsWith('/Marti/api/video')) {
            let body = '';
            for await (const chunk of request) body += chunk;
            pushed = JSON.parse(body);

            response.setHeader('Content-Type', 'application/json');
            response.write(JSON.stringify({}));
            response.end();
            return true;
        }
        return false;
    });

    flight.tak.martiRequests.length = 0;

    try {
        const res = await flight.fetch(`/api/video/lease/${leaseId}`, {
            method: 'PATCH',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                publish: true,
                channel_bitpos: 7,
            },
        }, true);

        assert.equal(res.status, 200, 'Status 200');
        assert.equal(res.body.publish, true, 'Publish enabled');
        assert.equal(res.body.channel_bitpos, 7, 'Channel set');
        assert.equal(res.body.channel, 'Channel 7', 'Channel name stored');

        assert.ok(
            flight.tak.martiRequests.includes(`DELETE /Marti/api/video/${leasePath}`),
            'Existing TAK Server video connection removed',
        );
        assert.ok(
            flight.tak.martiRequests.includes('POST /Marti/api/video?group=Channel+7'),
            'Published lease pushed to TAK Server in the lease channel',
        );
        assert.equal(
            pushed?.videoConnections[0].feeds[0].url,
            `srt://media-server:8890/%3Fstreamid=read:${leasePath}`,
            'SRT feed pushed to TAK Server',
        );
    } catch (err) {
        assert.ifError(err);
    }
});

test('POST: api/video/lease - Channel outside of membership is rejected', async () => {
    try {
        const res = await flight.fetch('/api/video/lease', {
            method: 'POST',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                name: 'Not A Member',
                duration: 3600,
                share: true,
                channel_bitpos: 5,
            },
        }, false);

        assert.equal(res.status, 400);
        assert.equal(res.body.message, 'Channel 5 does not exist or you are not a member of it');
    } catch (err) {
        assert.ifError(err);
    }
});

test('PATCH: api/video/lease/:lease - Channel outside of membership is rejected', async () => {
    try {
        const res = await flight.fetch(`/api/video/lease/${leaseId}`, {
            method: 'PATCH',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                channel_bitpos: 5,
            },
        }, false);

        assert.equal(res.status, 400);
        assert.equal(res.body.message, 'Channel 5 does not exist or you are not a member of it');

        assert.equal((await flight.config!.models.VideoLease.from(leaseId)).channel_bitpos, 7);
    } catch (err) {
        assert.ifError(err);
    }
});

test('PATCH: api/video/lease/:lease - Channel by name', async () => {
    const mediaClient = agent.get('http://media-server:9997');

    mediaClient.intercept({
        path: `/path/${leasePath}`,
        method: 'GET',
    }).reply(200, {
        name: leasePath,
        confName: leasePath,
        source: null,
        ready: true,
        readyTime: null,
        tracks: [],
        bytesReceived: 0,
        bytesSent: 0,
        readers: [],
    }).times(2);

    mediaClient.intercept({
        path: `/path/${leasePath}`,
        method: 'PATCH',
    }).reply(200, {}).times(2);

    try {
        const named = await flight.fetch(`/api/video/lease/${leaseId}`, {
            method: 'PATCH',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                channel: 'Channel 9',
            },
        }, true);

        assert.equal(named.status, 200);
        assert.equal(named.body.channel, 'Channel 9');
        assert.equal(named.body.channel_bitpos, 9);

        const unknown = await flight.fetch(`/api/video/lease/${leaseId}`, {
            method: 'PATCH',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                channel: 'Channel 5',
            },
        }, false);

        assert.equal(unknown.status, 400);
        assert.equal(unknown.body.message, 'Channel Channel 5 does not exist or you are not a member of it');

        const both = await flight.fetch(`/api/video/lease/${leaseId}`, {
            method: 'PATCH',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                channel: 'Channel 9',
                channel_bitpos: 7,
            },
        }, true);

        assert.equal(both.status, 200);
        assert.equal(both.body.channel, 'Channel 7');
        assert.equal(both.body.channel_bitpos, 7);
    } catch (err) {
        assert.ifError(err);
    }
});

test('GET: api/video/lease - Visible through an inactive member Channel', async () => {
    try {
        const res = await flight.fetch('/api/video/lease?expired=all', {
            method: 'GET',
            auth: {
                bearer: flight.token.user,
            },
        }, true);

        assert.equal(res.status, 200, 'Status 200');
        assert.equal(res.body.total, 1);
        assert.equal(res.body.items[0].id, leaseId);
        assert.equal(res.body.items[0].channel_bitpos, 7);
    } catch (err) {
        assert.ifError(err);
    }
});

test('GET: api/video/lease - Hidden outside of member Channels', async () => {
    await flight.config!.models.VideoLease.commit(leaseId, { channel_bitpos: 5 });

    try {
        const res = await flight.fetch('/api/video/lease?expired=all', {
            method: 'GET',
            auth: {
                bearer: flight.token.user,
            },
        }, true);

        assert.equal(res.status, 200, 'Status 200');
        assert.equal(res.body.total, 0);
    } catch (err) {
        assert.ifError(err);
    } finally {
        await flight.config!.models.VideoLease.commit(leaseId, { channel_bitpos: 7 });
    }
});

test('GET: api/video/active - SRT feed resolves to hosted lease', async () => {
    const mediaClient = agent.get('http://media-server:9997');

    mediaClient.intercept({
        path: `/path/${leasePath}`,
        method: 'GET',
    }).reply(200, {
        name: leasePath,
        confName: leasePath,
        source: null,
        ready: true,
        readyTime: null,
        tracks: [],
        bytesReceived: 0,
        bytesSent: 0,
        readers: [],
    });

    try {
        const url = `srt://media-server:8890/%3Fstreamid=read:${leasePath}`;
        const res = await flight.fetch(`/api/video/active?url=${encodeURIComponent(url)}`, {
            method: 'GET',
            auth: {
                bearer: flight.token.admin,
            },
        }, true);

        assert.equal(res.status, 200, 'Status 200');
        assert.equal(res.body.leasable, false, 'Stream is already hosted');
        assert.equal(res.body.metadata.name, 'Updated Lease Name');
        assert.equal(res.body.metadata.active, true);
        assert.ok(res.body.metadata.protocols.webrtc, 'WebRTC playback available');
        assert.ok(res.body.metadata.protocols.hls, 'HLS playback available');
    } catch (err) {
        assert.ifError(err);
    }
});

test('DELETE: api/video/lease/:lease - lease saved as a Profile Video', async () => {
    if (!flight.config) throw new Error('Flight config not initialized');

    // A user has saved this lease as a Profile Video (non-nullable FK)
    await flight.config.models.ProfileVideo.generate({
        lease: leaseId,
        username: 'admin@example.com',
    });

    flight.tak.mockMarti.push(async (request, response) => {
        if (request.method === 'DELETE' && request.url && request.url.startsWith('/Marti/api/video/')) {
            response.setHeader('Content-Type', 'application/json');
            response.write(JSON.stringify({}));
            response.end();
            return true;
        }
        return false;
    });

    const mediaClient = agent.get('http://media-server:9997');

    mediaClient.intercept({
        path: `/path/${leasePath}`,
        method: 'DELETE',
    }).reply(200, {});

    try {
        const res = await flight.fetch(`/api/video/lease/${leaseId}`, {
            method: 'DELETE',
            auth: {
                bearer: flight.token.admin,
            },
        }, true);

        assert.equal(res.status, 200, 'Status 200');
        assert.equal(res.body.message, 'Video Lease Deleted');

        // The saved Profile Video should be removed along with the lease
        const videos = await flight.config.pg
            .select().from(ProfileVideo).where(eq(ProfileVideo.lease, leaseId));
        assert.equal(videos.length, 0);
    } catch (err) {
        assert.ifError(err);
    }
});

test('Mock Media Server Stop', async () => {
    setGlobalDispatcher(originalDispatcher);
    await agent.close();
});

flight.landing();

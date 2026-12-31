import test from 'node:test';
import { createHmac } from 'node:crypto';
import assert from 'node:assert';
import jwt from 'jsonwebtoken';
import { eq } from 'drizzle-orm';
import { ProfileVideo } from '../common/schema.js';
import Flight from './flight.js';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { MockAgent, setGlobalDispatcher, getGlobalDispatcher } from 'undici';

const flight = new Flight();

flight.init({ takserver: true });
flight.takeoff();
flight.user();
flight.user({ username: 'user', admin: false });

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

test('PATCH: api/video/lease/:lease - proxy must be a supported stream URL', async () => {
    try {
        for (const proxy of ['file:///etc/passwd', 'gopher://169.254.169.254/', 'not a url', 'HTTP://example.com/live.m3u8', 'Rtsp://example.com/live', ' https://example.com/live.m3u8']) {
            const res = await flight.fetch(`/api/video/lease/${leaseId}`, {
                method: 'PATCH',
                auth: {
                    bearer: flight.token.admin,
                },
                body: { proxy },
            }, false);

            assert.equal(res.status, 400, `${proxy} rejected`);
        }

        const lease = await flight.config!.models.VideoLease.from(leaseId);
        assert.equal(lease.proxy, null, 'Rejected proxy is not stored');
    } catch (err) {
        assert.ifError(err);
    }
});

test('POST: api/video/lease - rejected proxy does not create a lease', async () => {
    try {
        const before = await flight.config!.models.VideoLease.count();

        const res = await flight.fetch('/api/video/lease', {
            method: 'POST',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                name: 'Internal Source',
                duration: 3600,
                proxy: 'file:///etc/passwd',
            },
        }, false);

        assert.equal(res.status, 400, 'Status 400');
        assert.equal(res.body.message, 'Unsupported Video Stream Protocol: file:');
        assert.equal(await flight.config!.models.VideoLease.count(), before, 'No lease created');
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
                channel: 'Test Channel',
            },
        }, true);

        assert.equal(res.status, 200, 'Status 200');
        assert.equal(res.body.publish, true, 'Publish enabled');
        assert.equal(res.body.channel, 'Test Channel', 'Channel set');

        assert.ok(
            flight.tak.martiRequests.includes(`DELETE /Marti/api/video/${leasePath}`),
            'Existing TAK Server video connection removed',
        );
        assert.ok(
            flight.tak.martiRequests.includes('POST /Marti/api/video?group=Test+Channel'),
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

test('GET: api/video/active - lease source is not returned', async () => {
    if (!flight.config) throw new Error('Flight config not initialized');

    await flight.config.models.VideoLease.commit(leaseId, {
        proxy: 'rtsp://camuser:campass@10.1.2.3:554/live',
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

    try {
        const url = `srt://media-server:8890/%3Fstreamid=read:${leasePath}`;
        const res = await flight.fetch(`/api/video/active?url=${encodeURIComponent(url)}`, {
            method: 'GET',
            auth: {
                bearer: flight.token.user,
            },
        }, true);

        assert.equal(res.status, 200, 'Status 200');
        assert.equal(res.body.metadata.source_hls, false);
        assert.equal(res.body.metadata.proxy, undefined);
        assert.ok(!JSON.stringify(res.body).includes('campass'), 'Source credentials not returned');
        assert.ok(!JSON.stringify(res.body).includes('10.1.2.3'), 'Source address not returned');
    } catch (err) {
        assert.ifError(err);
    } finally {
        await flight.config.models.VideoLease.commit(leaseId, { proxy: null });
    }
});

test('GET: api/video/active - expired lease', async () => {
    if (!flight.config) throw new Error('Flight config not initialized');

    const { expiration } = await flight.config.models.VideoLease.from(leaseId);

    await flight.config.models.VideoLease.commit(leaseId, {
        expiration: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
    });

    try {
        const url = `rtsp://media-server:8554/${leasePath}`;
        const res = await flight.fetch(`/api/video/active?url=${encodeURIComponent(url)}`, {
            method: 'GET',
            auth: {
                bearer: flight.token.admin,
            },
        }, false);

        assert.equal(res.status, 400, 'Status 400');
        assert.equal(res.body.message, 'The Video Lease "Updated Lease Name" has expired - ask admin@example.com to renew it');
    } catch (err) {
        assert.ifError(err);
    } finally {
        await flight.config.models.VideoLease.commit(leaseId, { expiration });
    }
});

test('GET: api/video/active - lease not loaded by the Media Server', async () => {
    const mediaClient = agent.get('http://media-server:9997');

    mediaClient.intercept({
        path: `/path/${leasePath}`,
        method: 'GET',
    }).reply(404, {
        status: 'error',
        error: 'path not found',
    });

    try {
        const url = `rtsp://media-server:8554/${leasePath}`;
        const res = await flight.fetch(`/api/video/active?url=${encodeURIComponent(url)}`, {
            method: 'GET',
            auth: {
                bearer: flight.token.admin,
            },
        }, false);

        assert.equal(res.status, 404, 'Status 404');
        assert.equal(res.body.message, 'The Media Server has not loaded the Video Lease "Updated Lease Name" yet - try again in a few seconds');
    } catch (err) {
        assert.ifError(err);
    }
});

test('GET: api/video/active - lease does not exist', async () => {
    try {
        const url = 'rtsp://media-server:8554/00000000-0000-4000-8000-000000000000';
        const res = await flight.fetch(`/api/video/active?url=${encodeURIComponent(url)}`, {
            method: 'GET',
            auth: {
                bearer: flight.token.admin,
            },
        }, false);

        assert.equal(res.status, 404, 'Status 404');
        assert.equal(res.body.message, 'No Video Lease exists for this stream - it may have been deleted');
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

test('Video Lease channels take a channel the user can send to', async () => {
    const readOnly = memberOf(['OUT']);
    const both = memberOf(['IN', 'OUT']);

    try {
        flight.tak.mockMarti.unshift(readOnly);
        await flight.refreshChannels('user@example.com');

        for (const channel of ['SAR', 'Nope']) {
            const res = await flight.fetch('/api/video/lease', {
                method: 'POST',
                auth: { bearer: flight.token.user },
                body: { name: 'Not Shareable', duration: 3600, share: true, channel },
            }, false);

            assert.equal(res.status, 400);
            assert.equal(res.body.message, `channels contains Channels that do not exist or that you are not able to send to: ${channel}`);
        }

        const mediaClient = agent.get('http://media-server:9997');
        mediaClient.intercept({ path: '/path', method: 'POST' }).reply(200, {});

        // A lease shared with the channel by another user
        const shared = await flight.fetch('/api/video/lease', {
            method: 'POST',
            auth: { bearer: flight.token.admin },
            body: { name: 'Shared Lease', duration: 3600, share: true, channel: 'SAR' },
        }, true);

        const read = await flight.fetch(`/api/video/lease/${shared.body.id}`, {
            method: 'GET',
            auth: { bearer: flight.token.user },
        }, true);
        assert.equal(read.body.id, shared.body.id);

        const refused = await flight.fetch(`/api/video/lease/${shared.body.id}`, {
            method: 'PATCH',
            auth: { bearer: flight.token.user },
            body: { name: 'Renamed by a read-only member', duration: 3600, channel: 'SAR' },
        }, false);
        assert.equal(refused.status, 403);
        assert.equal(refused.body.message, 'You have read-only access to the channel this lease is assigned to');

        flight.tak.mockMarti.splice(flight.tak.mockMarti.indexOf(readOnly), 1, both);
        await flight.refreshChannels('user@example.com');

        mediaClient.intercept({ path: `/path/${shared.body.path}`, method: 'GET' }).reply(200, {
            name: shared.body.path,
            confName: shared.body.path,
            source: null,
            ready: true,
            readyTime: null,
            tracks: [],
            bytesReceived: 0,
            bytesSent: 0,
            readers: [],
        });
        mediaClient.intercept({ path: `/path/${shared.body.path}`, method: 'PATCH' }).reply(200, {});

        const renamed = await flight.fetch(`/api/video/lease/${shared.body.id}`, {
            method: 'PATCH',
            auth: { bearer: flight.token.user },
            body: { name: 'Renamed by a member', duration: 3600, channel: 'SAR' },
        }, true);
        assert.equal(renamed.body.name, 'Renamed by a member');

        const moved = await flight.fetch(`/api/video/lease/${shared.body.id}`, {
            method: 'PATCH',
            auth: { bearer: flight.token.user },
            body: { duration: 3600, channel: 'Nope' },
        }, false);
        assert.equal(moved.status, 400);
    } catch (err) {
        assert.ifError(err);
    } finally {
        for (const mock of [readOnly, both]) {
            const index = flight.tak.mockMarti.indexOf(mock);
            if (index !== -1) flight.tak.mockMarti.splice(index, 1);
        }
    }
});

test('GET: api/video/lease - lists the leases of other users only when shared', async () => {
    const both = memberOf(['IN', 'OUT']);

    try {
        flight.tak.mockMarti.unshift(both);
        await flight.refreshChannels('user@example.com');

        const mediaClient = agent.get('http://media-server:9997');
        mediaClient.intercept({ path: '/path', method: 'POST' }).reply(200, {}).times(2);
        mediaClient.intercept({ path: '/paths/list?page=0&itemsPerPage=1000', method: 'GET' }).reply(200, {
            pageCount: 1,
            itemCount: 0,
            items: [],
        });

        const unshared = await flight.fetch('/api/video/lease', {
            method: 'POST',
            auth: { bearer: flight.token.admin },
            body: { name: 'List Unshared', duration: 3600, secure: true, share: false, channel: 'SAR' },
        }, true);
        assert.ok(unshared.body.stream_pass);

        const shared = await flight.fetch('/api/video/lease', {
            method: 'POST',
            auth: { bearer: flight.token.admin },
            body: { name: 'List Shared', duration: 3600, secure: true, share: true, channel: 'SAR' },
        }, true);

        const refused = await flight.fetch(`/api/video/lease/${unshared.body.id}`, {
            method: 'GET',
            auth: { bearer: flight.token.user },
        }, false);
        assert.equal(refused.status, 400);

        const list = await flight.fetch('/api/video/lease?expired=all&ephemeral=all&filter=List', {
            method: 'GET',
            auth: { bearer: flight.token.user },
        }, true);

        assert.deepEqual(list.body.items.map((lease: { id: number }) => lease.id), [shared.body.id]);
    } catch (err) {
        assert.ifError(err);
    } finally {
        const index = flight.tak.mockMarti.indexOf(both);
        if (index !== -1) flight.tak.mockMarti.splice(index, 1);
    }
});

test('Video Lease publish credentials are withheld from receive-only channel members', async () => {
    const readOnly = memberOf(['OUT']);
    const both = memberOf(['IN', 'OUT']);

    try {
        flight.tak.mockMarti.unshift(readOnly);
        await flight.refreshChannels('user@example.com');

        const mediaClient = agent.get('http://media-server:9997');
        mediaClient.intercept({ path: '/path', method: 'POST' }).reply(200, {});
        mediaClient.intercept({ path: '/paths/list?page=0&itemsPerPage=1000', method: 'GET' }).reply(200, {
            pageCount: 1,
            itemCount: 0,
            items: [],
        }).times(2);

        const shared = await flight.fetch('/api/video/lease', {
            method: 'POST',
            auth: { bearer: flight.token.admin },
            body: { name: 'Secure Shared', duration: 3600, secure: true, share: true, channel: 'SAR' },
        }, true);
        assert.ok(shared.body.stream_pass);
        assert.match(shared.body.stream_pass, /^[0-9a-f]{24}$/);
        assert.match(shared.body.read_pass, /^[0-9a-f]{24}$/);
        assert.notEqual(shared.body.stream_pass, shared.body.read_pass);

        const read = await flight.fetch(`/api/video/lease/${shared.body.id}`, {
            method: 'GET',
            auth: { bearer: flight.token.user },
        }, true);
        assert.ok(!read.body.stream_user);
        assert.ok(!read.body.stream_pass);
        assert.equal(read.body.read_pass, shared.body.read_pass);

        const list = await flight.fetch('/api/video/lease?expired=all&ephemeral=all&filter=Secure', {
            method: 'GET',
            auth: { bearer: flight.token.user },
        }, true);
        assert.equal(list.body.items.length, 1);
        assert.ok(!list.body.items[0].stream_pass);
        assert.equal(list.body.items[0].read_pass, shared.body.read_pass);

        await flight.config!.models.VideoLease.commit(shared.body.id, { proxy: 'rtsp://camuser:campass@10.1.2.3:554/live' });

        const source = await flight.fetch(`/api/video/lease/${shared.body.id}`, {
            method: 'GET',
            auth: { bearer: flight.token.user },
        }, true);
        assert.equal(source.body.proxy, 'rtsp:');

        const sourceList = await flight.fetch('/api/video/lease?expired=all&ephemeral=all&filter=Secure', {
            method: 'GET',
            auth: { bearer: flight.token.user },
        }, true);
        assert.equal(sourceList.body.items[0].proxy, 'rtsp:');

        flight.tak.mockMarti.splice(flight.tak.mockMarti.indexOf(readOnly), 1, both);
        await flight.refreshChannels('user@example.com');

        const writer = await flight.fetch(`/api/video/lease/${shared.body.id}`, {
            method: 'GET',
            auth: { bearer: flight.token.user },
        }, true);
        assert.equal(writer.body.stream_pass, shared.body.stream_pass);
        assert.equal(writer.body.proxy, 'rtsp://camuser:campass@10.1.2.3:554/live');

        const writerList = await flight.fetch('/api/video/lease?expired=all&ephemeral=all&filter=Secure', {
            method: 'GET',
            auth: { bearer: flight.token.user },
        }, true);
        assert.equal(writerList.body.items[0].stream_pass, shared.body.stream_pass);
    } catch (err) {
        assert.ifError(err);
    } finally {
        for (const mock of [readOnly, both]) {
            const index = flight.tak.mockMarti.indexOf(mock);
            if (index !== -1) flight.tak.mockMarti.splice(index, 1);
        }
    }
});

test('GET: api/video/proxy - Media Server', async () => {
    try {
        const media = 'etl.' + jwt.sign({ access: 'lease', id: 'any', internal: true }, 'coe-wildland-fire');

        const empty = await flight.fetch('/api/video/proxy', {
            method: 'GET',
            auth: { bearer: media },
        }, true);
        assert.deepEqual(empty.body, { allow: ['media-server'] });

        await flight.config!.models.Setting.generate({
            key: 'media::proxy::allow',
            value: JSON.stringify(['camera.internal', 'http://10.0.0.5:554']),
        });

        const res = await flight.fetch('/api/video/proxy', {
            method: 'GET',
            auth: { bearer: media },
        }, true);
        assert.deepEqual(res.body, { allow: ['media-server', 'camera.internal', 'http://10.0.0.5:554'] });

        const admin = await flight.fetch('/api/video/proxy', {
            method: 'GET',
            auth: { bearer: flight.token.admin },
        }, true);
        assert.deepEqual(admin.body, res.body);
    } catch (err) {
        assert.ifError(err);
    }
});

test('GET: api/video/proxy - Refused', async () => {
    try {
        const user = await flight.fetch('/api/video/proxy', {
            method: 'GET',
            auth: { bearer: flight.token.user },
        }, false);
        assert.equal(user.status, 401);

        const layer = await flight.fetch('/api/video/proxy', {
            method: 'GET',
            auth: { bearer: 'etl.' + jwt.sign({ access: 'layer', id: 1, internal: true }, 'coe-wildland-fire') },
        }, false);
        assert.notEqual(layer.status, 200);

        const anon = await flight.fetch('/api/video/proxy', { method: 'GET' }, false);
        assert.notEqual(anon.status, 200);
    } catch (err) {
        assert.ifError(err);
    }
});

test('POST: api/video/lease/:lease/share - time limited link to a secure lease', async () => {
    if (!flight.config) throw new Error('Flight config not initialized');

    const auth = async (path: string, query: string, body: Record<string, unknown> = {}) => {
        return await flight.fetch('/api/video/auth', {
            method: 'POST',
            body: { user: '', password: '', ip: '127.0.0.1', action: 'read', path, protocol: 'webrtc', id: null, query, ...body },
        }, false);
    };

    try {
        const mediaClient = agent.get('http://media-server:9997');
        mediaClient.intercept({ path: '/path', method: 'POST' }).reply(200, {}).times(3);
        mediaClient.intercept({ path: '/paths/list?page=0&itemsPerPage=1000', method: 'GET' }).reply(200, {
            pageCount: 1,
            itemCount: 0,
            items: [],
        }).times(6);

        const unsecured = await flight.fetch('/api/video/lease', {
            method: 'POST',
            auth: { bearer: flight.token.admin },
            body: { name: 'Open Link', duration: 3600 },
        }, true);

        const open = await flight.fetch(`/api/video/lease/${unsecured.body.id}/share`, {
            method: 'POST',
            auth: { bearer: flight.token.admin },
            body: { duration: 3600 },
        }, false);
        assert.equal(open.status, 400);
        assert.equal(open.body.message, 'Only a secure lease can be shared by link');

        const lease = await flight.fetch('/api/video/lease', {
            method: 'POST',
            auth: { bearer: flight.token.admin },
            body: { name: 'Secure Link', duration: 3600, secure: true },
        }, true);

        for (const duration of [undefined, 0, 60 * 60 * 24 * 7 + 1]) {
            const res = await flight.fetch(`/api/video/lease/${lease.body.id}/share`, {
                method: 'POST',
                auth: { bearer: flight.token.admin },
                body: { duration },
            }, false);
            assert.equal(res.status, 400, `duration ${duration} is refused`);
        }

        const before = Date.now();
        const shared = await flight.fetch(`/api/video/lease/${lease.body.id}/share`, {
            method: 'POST',
            auth: { bearer: flight.token.admin },
            body: { duration: 3600 },
        }, true);

        const url = new URL(shared.body.url);
        const token = url.searchParams.get('share')!;
        assert.equal(`${url.origin}${url.pathname}`, `http://media-server:8889/${lease.body.path}`);
        assert.equal(url.username, '');
        assert.ok(!shared.body.url.includes(lease.body.read_pass));
        assert.ok(Math.abs(new Date(shared.body.expiration).getTime() - (before + 3600 * 1000)) < 5000);
        assert.equal((jwt.decode(token) as { exp: number; iat: number }).exp - (jwt.decode(token) as { iat: number }).iat, 3600);

        // Users without access to the lease must hold its read credentials
        for (const body of [{}, { username: lease.body.read_user, password: 'wrong' }, { username: lease.body.read_user }]) {
            const res = await flight.fetch(`/api/video/lease/${lease.body.path}/share`, {
                method: 'POST',
                auth: { bearer: flight.token.user },
                body: { duration: 60, ...body },
            }, false);
            assert.equal(res.status, 400);
        }

        const missing = await flight.fetch('/api/video/lease/00000000-0000-4000-8000-000000000000/share', {
            method: 'POST',
            auth: { bearer: flight.token.user },
            body: { duration: 60, username: lease.body.read_user, password: lease.body.read_pass },
        }, false);
        assert.equal(missing.status, 400);
        assert.equal(missing.body.message, 'Invalid Access credentials');

        const mixed = await flight.fetch(`/api/video/lease/${lease.body.path}/share`, {
            method: 'POST',
            auth: { bearer: flight.token.user },
            body: { duration: 60, username: `${lease.body.read_user}:${lease.body.read_pass.slice(0, 4)}`, password: lease.body.read_pass.slice(4) },
        }, false);
        assert.equal(mixed.status, 400);

        const viewer = await flight.fetch(`/api/video/lease/${lease.body.path}/share`, {
            method: 'POST',
            auth: { bearer: flight.token.user },
            body: { duration: 60, username: lease.body.read_user, password: lease.body.read_pass },
        }, true);
        assert.ok(new URL(viewer.body.url).searchParams.get('share'));

        assert.equal((await auth(lease.body.path, `share=${token}`)).status, 200);
        assert.equal((await auth(lease.body.path, `controls=false&share=${token}`)).status, 200);

        assert.equal((await auth(lease.body.path, '')).status, 401);
        assert.equal((await auth(lease.body.path, `share=${token}x`)).status, 401);
        assert.equal((await auth(lease.body.path, `share=${token}`, { action: 'publish' })).status, 401);
        assert.equal((await auth(lease.body.path, `share=${token}`, { action: 'playback' })).status, 401);
        assert.equal((await auth(lease.body.path, `share=${token}`, { protocol: 'hls' })).status, 401);

        const key = createHmac('sha256', flight.config.SigningSecret).update('video-share').digest('hex');
        const claims = jwt.verify(token, key) as { path: string; read: string };

        const expired = jwt.sign({ path: claims.path, read: claims.read, exp: Math.floor(Date.now() / 1000) - 10 }, key);
        assert.equal((await auth(lease.body.path, `share=${expired}`)).status, 401);

        const unlimited = jwt.sign({ path: claims.path, read: claims.read }, key);
        assert.equal((await auth(lease.body.path, `share=${unlimited}`)).status, 401);

        const underived = jwt.sign({ path: claims.path, read: claims.read }, flight.config.SigningSecret, { expiresIn: 60 });
        assert.equal((await auth(lease.body.path, `share=${underived}`)).status, 401);

        const other = await flight.fetch('/api/video/lease', {
            method: 'POST',
            auth: { bearer: flight.token.admin },
            body: { name: 'Other Secure', duration: 3600, secure: true },
        }, true);
        assert.equal((await auth(other.body.path, `share=${token}`)).status, 401);

        for (const bearer of [token, `etl.${token}`]) {
            const api = await flight.fetch('/api/video/lease', { method: 'GET', auth: { bearer } }, false);
            assert.ok([401, 403].includes(api.status), 'A share link token is not an API token');
        }

        // Rotating the read credentials revokes outstanding links
        await flight.config.models.VideoLease.commit(lease.body.id, { read_pass: 'rotated' });
        assert.equal((await auth(lease.body.path, `share=${token}`)).status, 401);

        await flight.config.models.VideoLease.commit(lease.body.id, { proxy: 'https://example.com/index.m3u8' });
        const hls = await flight.fetch(`/api/video/lease/${lease.body.id}/share`, {
            method: 'POST',
            auth: { bearer: flight.token.admin },
            body: { duration: 3600 },
        }, false);
        assert.equal(hls.status, 400);
    } catch (err) {
        assert.ifError(err);
    }
});

test('Mock Media Server Stop', async () => {
    setGlobalDispatcher(originalDispatcher);
    await agent.close();
});

flight.landing();

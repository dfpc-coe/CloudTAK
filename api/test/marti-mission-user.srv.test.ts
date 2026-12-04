process.env.SigningSecret = 'coe-wildland-fire';
import test from 'node:test';
import assert from 'node:assert';
import Flight from './flight.js';
import type { IncomingMessage, ServerResponse } from 'node:http';

const flight = new Flight();

flight.init({ takserver: true });
flight.takeoff();
flight.user();

const GUID = '9ba05e1d-970f-49e1-a153-7216fecf5279';

type Captured = { method: string; url: string };

function mockRole(captured: Captured[], status = 200): void {
    flight.tak.mockMarti.push(async (request: IncomingMessage, response: ServerResponse) => {
        if (!request.method || !request.url) return false;
        if (!request.url.startsWith(`/Marti/api/missions/guid/${GUID}/role`)) return false;

        captured.push({ method: request.method, url: request.url });

        response.statusCode = status;
        response.end();
        return true;
    });
}

type Subscriber = { clientUid: string; username: string; role: string };

function mockSubscribers(subscribers: Subscriber[]): void {
    flight.tak.mockMarti.push(async (request: IncomingMessage, response: ServerResponse) => {
        if (request.method !== 'GET') return false;
        if (request.url !== `/Marti/api/missions/guid/${GUID}/subscriptions/roles`) return false;

        response.setHeader('Content-Type', 'application/json');
        response.write(JSON.stringify({
            version: '3',
            type: 'MissionSubscription',
            data: subscribers.map((sub) => ({
                clientUid: sub.clientUid,
                username: sub.username,
                createTime: '2026-01-01T00:00:00.000Z',
                role: { type: sub.role, permissions: [] },
            })),
            nodeId: 'mock',
        }));
        response.end();
        return true;
    });
}

test('DELETE: api/marti/missions/:guid/user - Remove via role-less PUT role', async () => {
    const captured: Captured[] = [];
    mockRole(captured);
    mockSubscribers([]);

    try {
        const res = await flight.fetch(`/api/marti/missions/${GUID}/user?uid=ANDROID-123`, {
            method: 'DELETE',
            auth: {
                bearer: flight.token.admin,
            },
        }, true);

        assert.deepEqual(res.body, { status: 200, message: 'User(s) Removed' });
        assert.equal(captured.length, 1);
        assert.equal(captured[0].method, 'PUT');
        assert.equal(captured[0].url, `/Marti/api/missions/guid/${GUID}/role?clientUid=ANDROID-123`);
    } catch (err) {
        assert.ifError(err);
    } finally {
        flight.tak.reset();
    }
});

test('DELETE: api/marti/missions/:guid/user - Multiple UIDs', async () => {
    const captured: Captured[] = [];
    mockRole(captured);
    mockSubscribers([]);

    try {
        const res = await flight.fetch(`/api/marti/missions/${GUID}/user?uid=ANDROID-123&uid=ANDROID-456`, {
            method: 'DELETE',
            auth: {
                bearer: flight.token.admin,
            },
        }, true);

        assert.deepEqual(res.body, { status: 200, message: 'User(s) Removed' });
        assert.deepEqual(captured.map(c => c.url), [
            `/Marti/api/missions/guid/${GUID}/role?clientUid=ANDROID-123`,
            `/Marti/api/missions/guid/${GUID}/role?clientUid=ANDROID-456`,
        ]);
    } catch (err) {
        assert.ifError(err);
    } finally {
        flight.tak.reset();
    }
});

test('DELETE: api/marti/missions/:guid/user - TAK Server Forbidden', async () => {
    const captured: Captured[] = [];
    mockRole(captured, 403);
    mockSubscribers([]);

    try {
        const res = await flight.fetch(`/api/marti/missions/${GUID}/user?uid=ANDROID-123`, {
            method: 'DELETE',
            auth: {
                bearer: flight.token.admin,
            },
        }, false);

        assert.notEqual(res.status, 200);
        assert.equal(captured.length, 1);
    } catch (err) {
        assert.ifError(err);
    } finally {
        flight.tak.reset();
    }
});

test('DELETE: api/marti/missions/:guid/user - Refuses to remove the last owner', async () => {
    const captured: Captured[] = [];
    mockRole(captured);
    mockSubscribers([
        { clientUid: 'ANDROID-123', username: 'owner', role: 'MISSION_OWNER' },
        { clientUid: 'ANDROID-456', username: 'other', role: 'MISSION_SUBSCRIBER' },
    ]);

    try {
        const res = await flight.fetch(`/api/marti/missions/${GUID}/user?uid=ANDROID-123`, {
            method: 'DELETE',
            auth: {
                bearer: flight.token.admin,
            },
        }, false);

        assert.equal(res.status, 409);
        assert.deepEqual(res.body, { status: 409, message: 'A Data Sync must keep at least one owner', messages: [] });
        assert.equal(captured.length, 0);
    } catch (err) {
        assert.ifError(err);
    } finally {
        flight.tak.reset();
    }
});

test('DELETE: api/marti/missions/:guid/user - Removes one client of an owner with several', async () => {
    const captured: Captured[] = [];
    mockRole(captured);
    mockSubscribers([
        { clientUid: 'ANDROID-123', username: 'owner', role: 'MISSION_OWNER' },
        { clientUid: 'ANDROID-456', username: 'owner', role: 'MISSION_OWNER' },
    ]);

    try {
        await flight.fetch(`/api/marti/missions/${GUID}/user?uid=ANDROID-123`, {
            method: 'DELETE',
            auth: {
                bearer: flight.token.admin,
            },
        }, true);

        assert.equal(captured.length, 1);

        const res = await flight.fetch(`/api/marti/missions/${GUID}/user?uid=ANDROID-123&uid=ANDROID-456`, {
            method: 'DELETE',
            auth: {
                bearer: flight.token.admin,
            },
        }, false);

        assert.equal(res.status, 409);
        assert.equal(captured.length, 1);
    } catch (err) {
        assert.ifError(err);
    } finally {
        flight.tak.reset();
    }
});

test('PUT: api/marti/missions/:guid/role - Refuses to demote the last owner', async () => {
    const captured: Captured[] = [];
    mockRole(captured);
    mockSubscribers([
        { clientUid: 'ANDROID-123', username: 'owner', role: 'MISSION_OWNER' },
        { clientUid: 'ANDROID-456', username: 'owner', role: 'MISSION_OWNER' },
        { clientUid: 'ANDROID-789', username: 'other', role: 'MISSION_SUBSCRIBER' },
    ]);

    try {
        const res = await flight.fetch(`/api/marti/missions/${GUID}/role`, {
            method: 'PUT',
            auth: {
                bearer: flight.token.admin,
            },
            body: { clientUid: 'ANDROID-123', username: 'owner', role: 'MISSION_SUBSCRIBER' },
        }, false);

        assert.equal(res.status, 409);
        assert.equal(captured.length, 0);
    } catch (err) {
        assert.ifError(err);
    } finally {
        flight.tak.reset();
    }
});

test('PUT: api/marti/missions/:guid/role - Demotes a single client without a username', async () => {
    const captured: Captured[] = [];
    mockRole(captured);
    mockSubscribers([
        { clientUid: 'ANDROID-123', username: 'owner', role: 'MISSION_OWNER' },
        { clientUid: 'ANDROID-456', username: 'owner', role: 'MISSION_OWNER' },
    ]);

    try {
        const res = await flight.fetch(`/api/marti/missions/${GUID}/role`, {
            method: 'PUT',
            auth: {
                bearer: flight.token.admin,
            },
            body: { clientUid: 'ANDROID-123', role: 'MISSION_SUBSCRIBER' },
        }, true);

        assert.deepEqual(res.body, { status: 200, message: 'Role Updated' });
        assert.deepEqual(captured.map(c => c.url), [
            `/Marti/api/missions/guid/${GUID}/role?clientUid=ANDROID-123&role=MISSION_SUBSCRIBER`,
        ]);
    } catch (err) {
        assert.ifError(err);
    } finally {
        flight.tak.reset();
    }
});

test('PUT: api/marti/missions/:guid/role - Promotes without loading subscribers', async () => {
    const captured: Captured[] = [];
    mockRole(captured);

    try {
        const res = await flight.fetch(`/api/marti/missions/${GUID}/role`, {
            method: 'PUT',
            auth: {
                bearer: flight.token.admin,
            },
            body: { clientUid: 'ANDROID-789', username: 'other', role: 'MISSION_OWNER' },
        }, true);

        assert.deepEqual(res.body, { status: 200, message: 'Role Updated' });
        assert.equal(captured.length, 1);
    } catch (err) {
        assert.ifError(err);
    } finally {
        flight.tak.reset();
    }
});

flight.landing();

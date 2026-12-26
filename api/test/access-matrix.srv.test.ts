import test from 'node:test';
import assert from 'node:assert';
import { Readable } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';
import jwt from 'jsonwebtoken';
import Sinon from 'sinon';
import { MockAgent, setGlobalDispatcher, getGlobalDispatcher } from 'undici';
import Flight from './flight.js';
import S3 from '../common/aws/s3.js';
import { ProfilePaging_Type } from '../common/enums.js';

/**
 * Every route that acts on a resource owned by a user is requested as its
 * owner, another user, an Agency Admin and a System Admin
 */

const flight = new Flight();

flight.init({ takserver: true });
flight.takeoff();
flight.user();
flight.user({ username: 'owner', admin: false });
flight.user({ username: 'other', admin: false });
flight.user({ username: 'agency', admin: false });

const ROLES = ['owner', 'other', 'agency', 'admin'] as const;
type Role = typeof ROLES[number];

type Ctx = Record<string, string | number>;

type Request = {
    method: string;
    url: string;
    body?: object | FormData;
    json?: boolean;
};

type Row = {
    name: string;
    setup: () => Promise<Ctx>;
    request: (ctx: Ctx, role: Role) => Request | Promise<Request>;
    expect: Record<Role, number>;
};

/** The owner and System Admins */
const owned = (denied: number): Record<Role, number> => ({ owner: 200, other: denied, agency: denied, admin: 200 });
/** The owner alone */
const personal = (denied: number): Record<Role, number> => ({ owner: 200, other: denied, agency: denied, admin: denied });
/** System Admins alone - the owner role is an ordinary user here */
const adminOnly = (denied: number): Record<Role, number> => ({ owner: denied, other: denied, agency: denied, admin: 200 });
const everyone: Record<Role, number> = { owner: 200, other: 200, agency: 200, admin: 200 };

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

const EVENT = {
    name: 'Structure Fire',
    type: '10031000001213000000',
    geometry: { type: 'Point', coordinates: [-105.2705, 40.015] },
    channels: [7],
};

let agent: MockAgent;
let dispatcher: ReturnType<typeof getGlobalDispatcher>;
let sequence = 0;

async function call(role: string, req: Request) {
    return await flight.fetch(req.url, {
        method: req.method,
        auth: { bearer: flight.token[role] },
        body: req.body,
    }, { verify: false, json: req.json !== false });
}

/** A request that sets up a resource has to succeed */
async function create(role: string, req: Request) {
    const res = await call(role, req);
    assert.equal(res.status, 200, `${req.method} ${req.url} as ${role}: ${JSON.stringify(res.body)}`);
    return res.body;
}

function form(content: string, type: string, name: string): FormData {
    const body = new FormData();
    body.append('file', new Blob([content], { type }), name);
    return body;
}

function matrix(rows: Array<Row>) {
    for (const row of rows) {
        test(row.name, async () => {
            for (const role of ROLES) {
                const ctx = await row.setup();
                const res = await call(role, await row.request(ctx, role));

                assert.equal(
                    res.status,
                    row.expect[role],
                    `${role}: ${typeof res.body === 'string' ? res.body : JSON.stringify(res.body)}`,
                );
            }
        });
    }
}

test('Setup: Agency Admin', async () => {
    await flight.config!.models.Profile.commit('agency@example.com', {
        agency_admin: [7],
    });

    flight.token.agency = jwt.sign({ access: 'agency', email: 'agency@example.com' }, 'coe-wildland-fire');
});

test('Setup: TAK Server', () => {
    flight.tak.mockMarti.unshift(async (request: IncomingMessage, response: ServerResponse): Promise<boolean> => {
        if (request.method === 'GET' && request.url === '/Marti/api/groups/all?useCache=true') {
            response.setHeader('Content-Type', 'application/json');
            response.write(JSON.stringify({
                version: '3',
                type: 'com.bbn.marti.remote.groups.Group',
                data: ['IN', 'OUT'].map(direction => ({ name: 'SAR', direction, created: '2026-01-01', type: 'SYSTEM', bitpos: 7, active: true, description: '' })),
            }));
            response.end();
            return true;
        } else if (request.method === 'DELETE' && request.url && request.url.startsWith('/Marti/api/video/')) {
            response.setHeader('Content-Type', 'application/json');
            response.write(JSON.stringify({}));
            response.end();
            return true;
        } else if (request.method === 'POST' && request.url && request.url.startsWith('/Marti/sync/upload')) {
            request.resume();
            response.setHeader('Content-Type', 'text/plain');
            response.write(JSON.stringify({
                UID: 'upload',
                SubmissionDateTime: new Date().toISOString(),
                Keywords: [],
                MIMEType: 'application/zip',
                SubmissionUser: 'owner@example.com',
                PrimaryKey: 'primary',
                Hash: 'hash',
                CreatorUid: 'owner',
                Name: 'hash',
            }));
            response.end();
            return true;
        }

        return false;
    });
});

test('Setup: S3', () => {
    const store = new Map<string, Buffer>();

    Sinon.stub(S3, 'put').callsFake(async (key, body) => {
        const chunks: Buffer[] = [];
        if (typeof body === 'string') {
            chunks.push(Buffer.from(body));
        } else {
            for await (const chunk of body) chunks.push(Buffer.from(chunk));
        }
        store.set(key, Buffer.concat(chunks));
    });
    Sinon.stub(S3, 'get').callsFake(async (key) => {
        return Readable.from([store.get(key) || Buffer.from('import')]);
    });
    Sinon.stub(S3, 'getObject').callsFake(async (key) => {
        return { body: Readable.from([store.get(key) || Buffer.from('asset')]) };
    });
    Sinon.stub(S3, 'del').callsFake(async (key) => {
        store.delete(key);
    });
});

test('Setup: Media Server', async () => {
    dispatcher = getGlobalDispatcher();
    agent = new MockAgent();
    agent.disableNetConnect();
    agent.enableNetConnect(new URL(flight.base).host);
    setGlobalDispatcher(agent);

    const media = agent.get('http://media-server:9997');

    media.intercept({ path: '/path', method: 'POST' }).reply(200, {}).persist();
    media.intercept({ path: /^\/path\/.+/, method: 'PATCH' }).reply(200, {}).persist();
    media.intercept({ path: /^\/path\/.+/, method: 'DELETE' }).reply(200, {}).persist();
    media.intercept({ path: /^\/path\/.+/, method: 'GET' }).reply(200, {
        name: 'lease',
        confName: 'lease',
        source: null,
        ready: false,
        readyTime: null,
        tracks: [],
        bytesReceived: 0,
        bytesSent: 0,
        readers: [],
    }).persist();
    media.intercept({ path: '/path', method: 'GET' }).reply(200, {
        pageCount: 0,
        itemCount: 0,
        items: [],
    }).persist();
    media.intercept({ path: '/v3/config/global/get', method: 'GET' }).reply(200, {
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

    await flight.config!.models.Setting.generate({
        key: 'media::url',
        value: 'http://media-server',
    });
});

const basemap = (scope: string) => ({
    name: `Basemap ${++sequence}`,
    scope,
    url: 'https://test.com/test/{z}/{x}/{y}',
    protocol: 'zxy',
});

const privateBasemap = async (): Promise<Ctx> => {
    return { id: (await create('owner', { method: 'POST', url: '/api/basemap', body: basemap('user') })).id };
};

const serverBasemap = async (): Promise<Ctx> => {
    return { id: (await create('admin', { method: 'POST', url: '/api/basemap', body: basemap('server') })).id };
};

matrix([{
    name: 'Basemap: GET private',
    setup: privateBasemap,
    request: ctx => ({ method: 'GET', url: `/api/basemap/${ctx.id}` }),
    expect: owned(400),
}, {
    name: 'Basemap: PATCH private',
    setup: privateBasemap,
    request: ctx => ({ method: 'PATCH', url: `/api/basemap/${ctx.id}`, body: { name: 'Changed' } }),
    expect: owned(400),
}, {
    name: 'Basemap: PATCH private - take ownership',
    setup: privateBasemap,
    request: ctx => ({ method: 'PATCH', url: `/api/basemap/${ctx.id}`, body: { scope: 'user' } }),
    expect: owned(400),
}, {
    name: 'Basemap: PATCH - nest under private',
    setup: privateBasemap,
    request: async (ctx, role) => {
        const child = await create(role, { method: 'POST', url: '/api/basemap', body: basemap('user') });
        return { method: 'PATCH', url: `/api/basemap/${child.id}`, body: { parent: ctx.id } };
    },
    expect: owned(400),
}, {
    name: 'Basemap: POST - nest under private',
    setup: privateBasemap,
    request: ctx => ({ method: 'POST', url: '/api/basemap', body: { ...basemap('user'), parent: ctx.id } }),
    expect: owned(400),
}, {
    name: 'Basemap: DELETE private',
    setup: privateBasemap,
    request: ctx => ({ method: 'DELETE', url: `/api/basemap/${ctx.id}` }),
    expect: owned(400),
}, {
    name: 'Basemap: GET server',
    setup: serverBasemap,
    request: ctx => ({ method: 'GET', url: `/api/basemap/${ctx.id}` }),
    expect: everyone,
}, {
    name: 'Basemap: PATCH server',
    setup: serverBasemap,
    request: ctx => ({ method: 'PATCH', url: `/api/basemap/${ctx.id}`, body: { name: 'Changed' } }),
    expect: adminOnly(400),
}, {
    name: 'Basemap: DELETE server',
    setup: serverBasemap,
    request: ctx => ({ method: 'DELETE', url: `/api/basemap/${ctx.id}` }),
    expect: adminOnly(400),
}, {
    name: 'Basemap: POST server',
    setup: async () => ({}),
    request: () => ({ method: 'POST', url: '/api/basemap', body: basemap('server') }),
    expect: adminOnly(400),
}]);

const iconset = (scope: string) => ({
    uid: `aaaaaaaa-0000-4000-8000-${String(++sequence).padStart(12, '0')}`,
    version: 1,
    name: `Iconset ${sequence}`,
    scope,
});

const privateIconset = async (): Promise<Ctx> => {
    return { uid: (await create('owner', { method: 'POST', url: '/api/iconset', body: iconset('user') })).uid };
};

const privateIcon = async (): Promise<Ctx> => {
    const ctx = await privateIconset();
    const icon = await create('owner', { method: 'POST', url: `/api/iconset/${ctx.uid}/icon`, body: { name: 'camera.png', data: PNG } });
    return { ...ctx, icon: icon.id };
};

const serverIconset = async (): Promise<Ctx> => {
    return { uid: (await create('admin', { method: 'POST', url: '/api/iconset', body: iconset('server') })).uid };
};

matrix([{
    name: 'Iconset: GET private',
    setup: privateIconset,
    request: ctx => ({ method: 'GET', url: `/api/iconset/${ctx.uid}` }),
    expect: owned(400),
}, {
    name: 'Iconset: PATCH private',
    setup: privateIconset,
    request: ctx => ({ method: 'PATCH', url: `/api/iconset/${ctx.uid}`, body: { default_group: 'changed' } }),
    expect: owned(400),
}, {
    name: 'Iconset: POST regen private',
    setup: privateIconset,
    request: ctx => ({ method: 'POST', url: `/api/iconset/${ctx.uid}/regen` }),
    expect: owned(400),
}, {
    name: 'Iconset: POST icon private',
    setup: privateIconset,
    request: ctx => ({ method: 'POST', url: `/api/iconset/${ctx.uid}/icon`, body: { name: 'camera.png', data: PNG } }),
    expect: owned(400),
}, {
    name: 'Iconset: GET icon private',
    setup: privateIcon,
    request: ctx => ({ method: 'GET', url: `/api/iconset/${ctx.uid}/icon/camera` }),
    expect: owned(400),
}, {
    name: 'Iconset: PATCH icon private',
    setup: privateIcon,
    request: ctx => ({ method: 'PATCH', url: `/api/iconset/${ctx.uid}/icon/${ctx.icon}`, body: { name: 'renamed.png' } }),
    expect: owned(400),
}, {
    name: 'Iconset: DELETE icon private',
    setup: privateIcon,
    request: ctx => ({ method: 'DELETE', url: `/api/iconset/${ctx.uid}/icon/${ctx.icon}` }),
    expect: owned(400),
}, {
    name: 'Iconset: DELETE private',
    setup: privateIconset,
    request: ctx => ({ method: 'DELETE', url: `/api/iconset/${ctx.uid}` }),
    expect: owned(400),
}, {
    name: 'Iconset: GET server',
    setup: serverIconset,
    request: ctx => ({ method: 'GET', url: `/api/iconset/${ctx.uid}` }),
    expect: everyone,
}, {
    name: 'Iconset: PATCH server',
    setup: serverIconset,
    request: ctx => ({ method: 'PATCH', url: `/api/iconset/${ctx.uid}`, body: { default_group: 'changed' } }),
    expect: adminOnly(400),
}, {
    name: 'Iconset: DELETE server',
    setup: serverIconset,
    request: ctx => ({ method: 'DELETE', url: `/api/iconset/${ctx.uid}` }),
    expect: adminOnly(400),
}, {
    name: 'Iconset: POST server',
    setup: async () => ({}),
    request: () => ({ method: 'POST', url: '/api/iconset', body: iconset('server') }),
    expect: adminOnly(400),
}]);

const emptyImport = async (): Promise<Ctx> => {
    return { id: (await create('owner', { method: 'POST', url: '/api/import', body: { name: 'test.zip' } })).id };
};

const failedImport = async (): Promise<Ctx> => {
    const ctx = await emptyImport();
    await create('owner', { method: 'PATCH', url: `/api/import/${ctx.id}`, body: { status: 'Fail', error: 'Failed' } });
    return ctx;
};

matrix([{
    name: 'Import: GET',
    setup: emptyImport,
    request: ctx => ({ method: 'GET', url: `/api/import/${ctx.id}` }),
    expect: owned(400),
}, {
    name: 'Import: GET raw',
    setup: emptyImport,
    request: ctx => ({ method: 'GET', url: `/api/import/${ctx.id}/raw`, json: false }),
    expect: owned(403),
}, {
    name: 'Import: PUT upload',
    setup: emptyImport,
    request: ctx => ({ method: 'PUT', url: `/api/import/${ctx.id}`, body: form('content', 'application/zip', 'test.zip') }),
    expect: personal(400),
}, {
    name: 'Import: POST result',
    setup: emptyImport,
    request: ctx => ({ method: 'POST', url: `/api/import/${ctx.id}/result`, body: { name: 'Result', type: 'Asset', type_id: 'result' } }),
    expect: owned(400),
}, {
    name: 'Import: PATCH',
    setup: emptyImport,
    request: ctx => ({ method: 'PATCH', url: `/api/import/${ctx.id}`, body: { status: 'Fail', error: 'Failed' } }),
    expect: personal(400),
}, {
    name: 'Import: POST retry',
    setup: failedImport,
    request: ctx => ({ method: 'POST', url: `/api/import/${ctx.id}/retry` }),
    expect: owned(400),
}, {
    name: 'Import: DELETE',
    setup: emptyImport,
    request: ctx => ({ method: 'DELETE', url: `/api/import/${ctx.id}` }),
    expect: owned(400),
}]);

const session = async (): Promise<Ctx> => {
    const created = await flight.config!.models.ProfileSession.generate({
        username: 'owner@example.com',
        ip: '127.0.0.1',
        device_type: 'desktop',
        browser: 'Test',
        os: 'Test',
        user_agent: 'Test',
    });

    return { id: created.id };
};

matrix([{
    name: 'Session: GET list',
    setup: session,
    request: () => ({ method: 'GET', url: '/api/user/owner@example.com/session' }),
    expect: owned(403),
}, {
    name: 'Session: DELETE',
    setup: session,
    request: ctx => ({ method: 'DELETE', url: `/api/user/owner@example.com/session/${ctx.id}` }),
    expect: owned(403),
}]);

const lease = async (): Promise<Ctx> => {
    return { id: (await create('owner', { method: 'POST', url: '/api/video/lease', body: { name: 'Lease', duration: 3600 } })).id };
};

matrix([{
    name: 'Video Lease: GET unshared',
    setup: lease,
    request: ctx => ({ method: 'GET', url: `/api/video/lease/${ctx.id}` }),
    expect: owned(400),
}, {
    name: 'Video Lease: GET metadata unshared',
    setup: lease,
    request: ctx => ({ method: 'GET', url: `/api/video/lease/${ctx.id}/metadata` }),
    expect: owned(400),
}, {
    name: 'Video Lease: PATCH unshared',
    setup: lease,
    request: ctx => ({ method: 'PATCH', url: `/api/video/lease/${ctx.id}`, body: { name: 'Changed', duration: 3600 } }),
    expect: owned(400),
}, {
    name: 'Video Lease: DELETE unshared',
    setup: lease,
    request: ctx => ({ method: 'DELETE', url: `/api/video/lease/${ctx.id}` }),
    expect: owned(400),
}, {
    name: 'Video Lease: POST permanent',
    setup: async () => ({}),
    request: () => ({ method: 'POST', url: '/api/video/lease', body: { name: 'Lease', duration: 3600, permanent: true } }),
    expect: adminOnly(400),
}]);

const event = async (): Promise<Ctx> => {
    return { entity: (await create('owner', { method: 'POST', url: '/api/core/event', body: EVENT })).id };
};

/** An entry written by the owner on an Event of another user that everyone can edit */
const entry = async (): Promise<Ctx> => {
    const entity = (await create('other', { method: 'POST', url: '/api/core/event', body: EVENT })).id;
    const created = await create('owner', { method: 'POST', url: `/api/core/entity/${entity}/timeline`, body: { body: 'Comment' } });
    return { entity, id: created.id };
};

/** A Blob uploaded by the owner to an Event created by the System Admin that everyone can edit */
const blob = async (): Promise<Ctx> => {
    const entity = (await create('admin', { method: 'POST', url: '/api/core/event', body: EVENT })).id;
    const created = await create('owner', { method: 'POST', url: `/api/core/entity/${entity}/blob`, body: form('fake-png', 'image/png', 'scene.png') });
    return { entity, id: created.id };
};

matrix([{
    name: 'Event: GET shared with a channel',
    setup: event,
    request: ctx => ({ method: 'GET', url: `/api/core/event/${ctx.entity}` }),
    expect: everyone,
}, {
    name: 'Timeline: PATCH entry',
    setup: entry,
    request: ctx => ({ method: 'PATCH', url: `/api/core/entity/${ctx.entity}/timeline/${ctx.id}`, body: { body: 'Changed' } }),
    expect: owned(403),
}, {
    name: 'Timeline: DELETE entry',
    setup: entry,
    request: ctx => ({ method: 'DELETE', url: `/api/core/entity/${ctx.entity}/timeline/${ctx.id}` }),
    expect: owned(403),
}, {
    name: 'Blob: PATCH',
    setup: blob,
    request: ctx => ({ method: 'PATCH', url: `/api/core/entity/${ctx.entity}/blob/${ctx.id}`, body: { remarks: 'Changed' } }),
    expect: owned(403),
}, {
    name: 'Blob: DELETE',
    setup: blob,
    request: ctx => ({ method: 'DELETE', url: `/api/core/entity/${ctx.entity}/blob/${ctx.id}` }),
    expect: owned(403),
}]);

const token = async (): Promise<Ctx> => {
    return { id: (await create('owner', { method: 'POST', url: '/api/profile/token', body: { name: 'Token' } })).id };
};

const interest = async (): Promise<Ctx> => {
    return { id: (await create('owner', { method: 'POST', url: '/api/profile/interest', body: { name: 'Interest', bounds: [-1, -1, 1, 1] } })).id };
};

const paging = async (): Promise<Ctx> => {
    const created = await flight.config!.models.ProfilePaging.generate({
        username: 'owner@example.com',
        type: ProfilePaging_Type.EMAIL,
        value: `owner-${++sequence}@example.com`,
        seed: 'seed',
        verified: true,
        enabled: false,
    });

    return { id: created.id };
};

const asset = async (): Promise<Ctx> => {
    const created = await flight.config!.models.ProfileFile.generate({
        username: 'owner@example.com',
        name: 'test.zip',
        size: 5,
    });

    return { id: created.id };
};

const passkey = async (): Promise<Ctx> => {
    const created = await flight.config!.models.ProfilePasskey.generate({
        username: 'owner@example.com',
        credential_id: `credential-${++sequence}`,
        public_key: 'key',
    });

    return { id: created.id };
};

const dataPackage = (body: object): Request => ({
    method: 'PUT',
    url: '/api/marti/package',
    body: { public: false, keywords: [], destinations: [], assets: [], basemaps: [], features: [], ...body },
});

const overlayOf = (id: string | number): Request => ({
    method: 'POST',
    url: '/api/profile/overlay',
    body: {
        name: `Overlay ${++sequence}`,
        mode: 'overlay',
        mode_id: String(id),
        type: 'raster',
        url: `/api/basemap/${id}/tiles`,
    },
});

const overlay = async (): Promise<Ctx> => {
    const base = await serverBasemap();

    return { id: (await create('owner', overlayOf(base.id))).id };
};

matrix([{
    name: 'Profile Token: PATCH',
    setup: token,
    request: ctx => ({ method: 'PATCH', url: `/api/profile/token/${ctx.id}`, body: { name: 'Changed' } }),
    expect: personal(403),
}, {
    name: 'Profile Token: DELETE',
    setup: token,
    request: ctx => ({ method: 'DELETE', url: `/api/profile/token/${ctx.id}` }),
    expect: personal(403),
}, {
    name: 'Profile Interest: PATCH',
    setup: interest,
    request: ctx => ({ method: 'PATCH', url: `/api/profile/interest/${ctx.id}`, body: { name: 'Changed' } }),
    expect: personal(400),
}, {
    name: 'Profile Interest: DELETE',
    setup: interest,
    request: ctx => ({ method: 'DELETE', url: `/api/profile/interest/${ctx.id}` }),
    expect: personal(400),
}, {
    name: 'Profile Paging: GET',
    setup: paging,
    request: ctx => ({ method: 'GET', url: `/api/profile/paging/${ctx.id}` }),
    expect: personal(403),
}, {
    name: 'Profile Paging: PATCH',
    setup: paging,
    request: ctx => ({ method: 'PATCH', url: `/api/profile/paging/${ctx.id}`, body: { enabled: true } }),
    expect: personal(403),
}, {
    name: 'Profile Paging: DELETE',
    setup: paging,
    request: ctx => ({ method: 'DELETE', url: `/api/profile/paging/${ctx.id}` }),
    expect: personal(403),
}, {
    name: 'Profile Asset: GET raw unshared',
    setup: asset,
    request: ctx => ({ method: 'GET', url: `/api/profile/asset/${ctx.id}.zip`, json: false }),
    expect: personal(403),
}, {
    name: 'Profile Asset: PATCH',
    setup: asset,
    request: ctx => ({ method: 'PATCH', url: `/api/profile/asset/${ctx.id}`, body: { name: 'renamed.zip' } }),
    expect: personal(403),
}, {
    name: 'Profile Asset: DELETE',
    setup: asset,
    request: ctx => ({ method: 'DELETE', url: `/api/profile/asset/${ctx.id}` }),
    expect: personal(403),
}, {
    name: 'Passkey: DELETE',
    setup: passkey,
    request: ctx => ({ method: 'DELETE', url: `/api/login/passkey/${ctx.id}` }),
    expect: personal(403),
}, {
    name: 'Data Package: PUT with a private Basemap',
    setup: privateBasemap,
    request: ctx => dataPackage({ basemaps: [ctx.id] }),
    expect: owned(400),
}, {
    name: 'Data Package: PUT with a Profile Asset',
    setup: asset,
    request: ctx => dataPackage({ assets: [{ type: 'profile', id: ctx.id }] }),
    expect: personal(400),
}, {
    name: 'Profile Overlay: GET',
    setup: overlay,
    request: ctx => ({ method: 'GET', url: `/api/profile/overlay/${ctx.id}` }),
    expect: personal(403),
}, {
    name: 'Profile Overlay: PATCH',
    setup: overlay,
    request: ctx => ({ method: 'PATCH', url: `/api/profile/overlay/${ctx.id}`, body: { opacity: 0.5 } }),
    expect: personal(403),
}, {
    name: 'Profile Overlay: DELETE',
    setup: overlay,
    request: ctx => ({ method: 'DELETE', url: `/api/profile/overlay?id=${ctx.id}` }),
    expect: personal(403),
}, {
    name: 'Profile Overlay: POST of a private Basemap',
    setup: privateBasemap,
    request: ctx => overlayOf(ctx.id),
    expect: owned(400),
}, {
    name: 'Profile Overlay: PATCH to a private Basemap',
    setup: privateBasemap,
    request: async (ctx, role) => {
        const base = await serverBasemap();
        const created = await create(role, overlayOf(base.id));
        return { method: 'PATCH', url: `/api/profile/overlay/${created.id}`, body: { mode_id: String(ctx.id) } };
    },
    expect: owned(400),
}]);

test('Profile Overlay: a Basemap that is no longer readable is pruned', async () => {
    const base = await serverBasemap();
    const created = await create('other', overlayOf(base.id));

    await create('admin', { method: 'PATCH', url: `/api/basemap/${base.id}`, body: { scope: 'user' } });

    const single = await call('other', { method: 'GET', url: `/api/profile/overlay/${created.id}` });
    assert.equal(single.status, 400, JSON.stringify(single.body));
    assert.equal(single.body.message, 'You don\'t have permission to access this resource');

    const list = await call('other', { method: 'GET', url: '/api/profile/overlay?limit=100' });
    assert.equal(list.status, 200);
    assert.ok(list.body.removed.some((o: { id: number }) => o.id === created.id), 'overlay is removed');
    assert.ok(!list.body.items.some((o: { id: number }) => o.id === created.id), 'overlay is not listed');
});

test('Teardown: Media Server & S3', async () => {
    Sinon.restore();
    setGlobalDispatcher(dispatcher);
    await agent.close();
});

flight.landing();

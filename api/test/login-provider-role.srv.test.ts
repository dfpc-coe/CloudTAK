import test from 'node:test';
import assert from 'node:assert';
import { createHash, createSign, generateKeyPairSync } from 'node:crypto';
import Sinon from 'sinon';
import Flight from './flight.js';
import CoTAKUser from '../stateless/lib/user/cotak.js';

const flight = new Flight();

flight.init({ takserver: true });
flight.takeoff();
flight.user();
flight.server('admin@example.com', 'password123');

const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const credential = Buffer.from('provider-role-passkey').toString('base64url');

let refresh: string;
let stubs: Sinon.SinonStub[] = [];
let provider: Sinon.SinonStub;

function cosePublicKey(): string {
    const jwk = publicKey.export({ format: 'jwk' });

    return Buffer.concat([
        Buffer.from('a5010203262001215820', 'hex'),
        Buffer.from(jwk.x!, 'base64url'),
        Buffer.from('225820', 'hex'),
        Buffer.from(jwk.y!, 'base64url'),
    ]).toString('base64url');
}

async function passkeyLogin() {
    const options = await flight.fetch('/api/login/passkey/authenticate/options', {
        method: 'POST',
        body: {},
    }, true);

    const url = new URL(flight.config!.API_URL);

    const clientDataJSON = Buffer.from(JSON.stringify({
        type: 'webauthn.get',
        challenge: options.body.challenge,
        origin: url.origin,
    }));

    const authenticatorData = Buffer.concat([
        createHash('sha256').update(url.hostname).digest(),
        Buffer.from([0x01]),
        Buffer.from([0, 0, 0, 0]),
    ]);

    const signature = createSign('SHA256')
        .update(Buffer.concat([authenticatorData, createHash('sha256').update(clientDataJSON).digest()]))
        .sign(privateKey);

    return await flight.fetch('/api/login/passkey/authenticate', {
        method: 'POST',
        body: {
            credential: {
                id: credential,
                rawId: credential,
                type: 'public-key',
                clientExtensionResults: {},
                response: {
                    clientDataJSON: clientDataJSON.toString('base64url'),
                    authenticatorData: authenticatorData.toString('base64url'),
                    signature: signature.toString('base64url'),
                },
            },
        },
    }, false);
}

test('POST: api/login - admin session and passkey', async () => {
    const res = await flight.fetch('/api/login', {
        method: 'POST',
        body: { username: 'admin@example.com', password: 'password123' },
    }, true);

    assert.equal(res.body.access, 'admin');
    refresh = res.body.refresh;

    await flight.config!.models.ProfilePasskey.generate({
        username: 'admin@example.com',
        credential_id: credential,
        public_key: cosePublicKey(),
        counter: 0,
        transports: [],
        name: 'Test',
        created: new Date().toISOString(),
    });

    const passkey = await passkeyLogin();
    assert.equal(passkey.status, 200);
    assert.equal(passkey.body.access, 'admin');
});

test('User Provider removes the System Administrator role', async () => {
    const cotak = flight.config!.user.get('cotak') as CoTAKUser;

    provider = Sinon.stub(cotak, 'login').resolves({
        id: 1,
        name: 'Admin',
        phone: '',
        system_admin: false,
        agency_admin: [],
    });

    stubs = [provider, Sinon.stub(cotak, 'configured').get(() => true)];
});

test('POST: api/login/refresh - role is read from the User Provider', async () => {
    try {
        const res = await flight.fetch('/api/login/refresh', {
            method: 'POST',
            body: { refresh },
        }, true);

        assert.equal(res.body.access, 'user');
        assert.equal(provider.callCount, 1);

        const user = await flight.fetch('/api/user', {
            method: 'GET',
            auth: { bearer: res.body.token },
        }, false);

        assert.equal(user.status, 401);

        refresh = res.body.refresh;
    } catch (err) {
        assert.ifError(err);
    }
});

test('POST: api/login/passkey/authenticate - role is read from the User Provider', async () => {
    try {
        await flight.config!.models.Profile.commit('admin@example.com', { system_admin: true });

        const res = await passkeyLogin();

        assert.equal(res.status, 200);
        assert.equal(res.body.access, 'user');
        assert.equal(provider.callCount, 2);
    } catch (err) {
        assert.ifError(err);
    }
});

test('POST: api/login/refresh - stored role is kept when the User Provider cannot be reached', async () => {
    try {
        await flight.config!.models.Profile.commit('admin@example.com', { system_admin: true });
        provider.rejects(new Error('Provider Unavailable'));

        const res = await flight.fetch('/api/login/refresh', {
            method: 'POST',
            body: { refresh },
        }, true);

        assert.equal(res.body.access, 'admin');
    } catch (err) {
        assert.ifError(err);
    } finally {
        stubs.forEach((stub) => stub.restore());
    }
});

flight.landing();

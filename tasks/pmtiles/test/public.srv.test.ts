import test from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import http from 'http';
import type { AddressInfo } from 'net';

process.env.SigningSecret = 'test-secret';
process.env.ASSET_BUCKET = 'test-bucket';

let server: http.Server;

function getAddress(): string {
    const addr = server.address() as AddressInfo;
    return `http://localhost:${addr.port}`;
}

test('Setup', async () => {
    const mod = await import('../index.js');

    server = http.createServer(mod.app);
    await new Promise<void>((resolve) => {
        server.listen(0, () => resolve());
    });
});

test('GET /tiles/public/:name accepts a user session token', async () => {
    const token = jwt.sign({ email: 'user@example.com', access: 'user' }, 'test-secret');
    const res = await fetch(`${getAddress()}/tiles/public/map?token=${token}`);
    assert.ok(![400, 401, 403].includes(res.status), `returns ${res.status}`);
});

test('GET /tiles/public/:name rejects signed tokens that are not a user session', async () => {
    const tokens = {
        oidc: jwt.sign({ t: 'oidc', n: 'nonce', c: 'challenge' }, 'test-secret'),
        sharing: jwt.sign({ id: 42, access: 'basemap', internal: true, t: 1 }, 'test-secret'),
        file: jwt.sign({ email: 'user@example.com', access: 'profile', file: 'user@example.com/map' }, 'test-secret'),
    };

    for (const [name, token] of Object.entries(tokens)) {
        const res = await fetch(`${getAddress()}/tiles/public/map?token=${token}`);
        assert.ok([400, 401].includes(res.status), `${name} token returns ${res.status}`);
    }
});

test('GET /tiles/public/:name rejects resource tokens', async () => {
    const token = 'etl.' + jwt.sign({ id: 42, access: 'basemap', internal: true, t: 1 }, 'test-secret');
    const res = await fetch(`${getAddress()}/tiles/public/map?token=${token}`);
    assert.equal(res.status, 403);
});

test('Teardown', async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => {
        server.close(() => resolve());
    });

    process.exit(0);
});

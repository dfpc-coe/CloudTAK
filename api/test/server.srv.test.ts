import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import http from 'node:http';
import Flight from './flight.js';

const flight = new Flight();

flight.init({ takserver: true });
flight.takeoff();
flight.user();
flight.user({ admin: false });

test('GET: api/server - Configured - Admin', async () => {
    try {
        const res = await flight.fetch('/api/server', {
            method: 'GET',
            auth: {
                bearer: flight.token.admin,
            },
        }, true);

        assert.equal(res.body.status, 'configured');
        assert.equal(res.body.auth, true);
        assert.ok(res.body.certificate);
        assert.ok(res.body.certificate.subject);
        assert.ok(res.body.certificate.validFrom);
        assert.ok(res.body.certificate.validTo);
        assert.equal(typeof res.body.certificate.channels, 'boolean');
        assert.ok(res.body.url);
        assert.ok(res.body.api);
    } catch (err) {
        assert.ifError(err);
    }
});

test('GET: api/server - Configured - Non-admin User', async () => {
    try {
        const res = await flight.fetch('/api/server', {
            method: 'GET',
            auth: {
                bearer: flight.token.user,
            },
        }, true);

        assert.equal(res.body.status, 'configured');
        assert.equal(res.body.auth, true);
        assert.equal(res.body.certificate, undefined);
        assert.ok(res.body.url);
        assert.ok(res.body.api);
    } catch (err) {
        assert.ifError(err);
    }
});

test('GET: api/server - Configured - No Auth', async () => {
    try {
        const res = await flight.fetch('/api/server', {
            method: 'GET',
        }, false);

        assert.equal(res.status, 401);
    } catch (err) {
        assert.ifError(err);
    }
});

test('PATCH: api/server - Configured - Non-admin User', async () => {
    try {
        const res = await flight.fetch('/api/server', {
            method: 'PATCH',
            auth: {
                bearer: flight.token.user,
            },
            body: {
                name: 'Updated Server',
                url: `ssl://localhost:${flight.tak.ports.streaming}`,
                api: `https://localhost:${flight.tak.ports.marti}`,
                webtak: `http://localhost:${flight.tak.ports.webtak}`,
                auth: {
                    cert: String(fs.readFileSync(flight.tak.keys.cert)),
                    key: String(fs.readFileSync(flight.tak.keys.key)),
                },
            },
        }, false);

        assert.equal(res.status, 401);
    } catch (err) {
        assert.ifError(err);
    }
});

test('PATCH: api/server - Configured - Admin', async () => {
    try {
        const res = await flight.fetch('/api/server', {
            method: 'PATCH',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                name: 'Updated Server',
                url: `ssl://localhost:${flight.tak.ports.streaming}`,
                api: `https://localhost:${flight.tak.ports.marti}`,
                webtak: `http://localhost:${flight.tak.ports.webtak}`,
                auth: {
                    cert: String(fs.readFileSync(flight.tak.keys.cert)),
                    key: String(fs.readFileSync(flight.tak.keys.key)),
                },
            },
        }, true);

        assert.equal(res.body.status, 'configured');
        assert.equal(res.body.name, 'Updated Server');
        assert.equal(res.body.auth, true);
        assert.ok(res.body.certificate);
    } catch (err) {
        assert.ifError(err);
    }
});

test('Reset Server to Unconfigured', async () => {
    try {
        flight.config!.server = await flight.config!.models.Server.commit(1, {
            name: 'Default Server',
            url: '',
            api: '',
            webtak: '',
            auth: {},
        });
    } catch (err) {
        assert.ifError(err);
    }
});

test('GET: api/server - Unconfigured - Admin', async () => {
    try {
        const res = await flight.fetch('/api/server', {
            method: 'GET',
            auth: {
                bearer: flight.token.admin,
            },
        }, true);

        delete res.body.version;
        delete res.body.created;
        delete res.body.updated;

        assert.deepEqual(res.body, {
            id: 1,
            status: 'unconfigured',
            name: 'Default Server',
            connection_status: 'dead',
            connection: true,
            url: '',
            api: '',
            webtak: '',
            auth: false,
        });
    } catch (err) {
        assert.ifError(err);
    }
});

test('GET: api/server - Unconfigured - User', async () => {
    try {
        const res = await flight.fetch('/api/server', {
            method: 'GET',
            auth: {
                bearer: flight.token.user,
            },
        }, true);

        delete res.body.version;
        delete res.body.created;
        delete res.body.updated;

        assert.deepEqual(res.body, {
            id: 1,
            status: 'unconfigured',
            name: 'Default Server',
            connection_status: 'dead',
            connection: true,
            url: '',
            api: '',
            webtak: '',
            auth: false,
        });
    } catch (err) {
        assert.ifError(err);
    }
});

test('GET: api/server - Unconfigured - No Auth', async () => {
    try {
        const res = await flight.fetch('/api/server', {
            method: 'GET',
        }, true);

        delete res.body.version;
        delete res.body.created;
        delete res.body.updated;

        assert.deepEqual(res.body, {
            id: 1,
            status: 'unconfigured',
            name: 'Default Server',
            connection_status: 'dead',
            connection: true,
            url: '',
            api: '',
            webtak: '',
            auth: false,
        });
    } catch (err) {
        assert.ifError(err);
    }
});

test('PATCH: api/server - Unconfigured without username/password', async () => {
    try {
        const res = await flight.fetch('/api/server', {
            method: 'PATCH',
            auth: {
                bearer: flight.token.admin,
            },
            body: {
                name: 'Test Server',
                url: `ssl://localhost:${flight.tak.ports.streaming}`,
                api: `https://localhost:${flight.tak.ports.marti}`,
                webtak: `http://localhost:${flight.tak.ports.webtak}`,
                auth: {
                    cert: String(fs.readFileSync(flight.tak.keys.cert)),
                    key: String(fs.readFileSync(flight.tak.keys.key)),
                },
            },
        }, false);

        assert.equal(res.status, 400);
        assert.equal(res.body.message, 'Initial configuration must include valid TAK Username & Password to set System Administrator');
    } catch (err) {
        assert.ifError(err);
    }
});

test('PATCH: api/server - Unconfigured - No Auth', async () => {
    try {
        const res = await flight.fetch('/api/server', {
            method: 'PATCH',
            body: {
                name: 'Test Server',
                url: `ssl://localhost:${flight.tak.ports.streaming}`,
                api: `https://localhost:${flight.tak.ports.marti}`,
                webtak: `http://localhost:${flight.tak.ports.webtak}`,
                auth: {
                    cert: String(fs.readFileSync(flight.tak.keys.cert)),
                    key: String(fs.readFileSync(flight.tak.keys.key)),
                },
            },
        }, false);

        assert.equal(res.status, 400);
        assert.equal(res.body.message, 'Initial configuration must include valid TAK Username & Password to set System Administrator');
    } catch (err) {
        assert.ifError(err);
    }
});

test('PATCH: api/server - Configured by another API task - No Auth', async () => {
    try {
        await flight.config!.models.Server.commit(1, {
            auth: {
                cert: String(fs.readFileSync(flight.tak.keys.cert)),
                key: String(fs.readFileSync(flight.tak.keys.key)),
            },
        });

        assert.equal(flight.config!.server.auth.cert, undefined, 'This task still holds the unconfigured record');

        const res = await flight.fetch('/api/server', {
            method: 'PATCH',
            body: {
                name: 'Hijacked Server',
                url: `ssl://localhost:${flight.tak.ports.streaming}`,
                api: `https://localhost:${flight.tak.ports.marti}`,
                webtak: `http://localhost:${flight.tak.ports.webtak}`,
                username: 'attacker',
                password: 'attacker',
            },
        }, false);

        assert.equal(res.status, 401);
        assert.notEqual((await flight.config!.models.Server.from(1)).name, 'Hijacked Server');
    } catch (err) {
        assert.ifError(err);
    }
});

test('GET: api/server - Configured by another API task - No Auth', async () => {
    try {
        const res = await flight.fetch('/api/server', {
            method: 'GET',
        }, false);

        assert.equal(res.status, 401);
    } catch (err) {
        assert.ifError(err);
    }
});

test('PATCH: api/server - Configured while initial setup is in flight - No Auth', async () => {
    const slow = http.createServer((req, res) => {
        const chunks: Buffer[] = [];
        req.on('data', (chunk) => chunks.push(chunk));
        req.on('end', () => {
            setTimeout(() => {
                const forward = http.request({
                    host: 'localhost',
                    port: flight.tak.ports.webtak,
                    path: req.url,
                    method: req.method,
                    headers: req.headers,
                }, (upstream) => {
                    res.writeHead(upstream.statusCode || 500, upstream.headers);
                    upstream.pipe(res);
                });

                forward.end(Buffer.concat(chunks));
            }, 1000);
        });
    });

    try {
        flight.config!.server = await flight.config!.models.Server.commit(1, {
            auth: {},
        });

        await new Promise<void>((resolve) => slow.listen(0, resolve));
        const port = (slow.address() as { port: number }).port;

        const held = flight.fetch('/api/server', {
            method: 'PATCH',
            body: {
                name: 'Hijacked Server',
                url: `ssl://localhost:${flight.tak.ports.streaming}`,
                api: `https://localhost:${flight.tak.ports.marti}`,
                webtak: `http://localhost:${port}`,
                username: 'held@example.com',
                password: 'held',
                auth: {
                    cert: String(fs.readFileSync(flight.tak.keys.cert)),
                    key: String(fs.readFileSync(flight.tak.keys.key)),
                },
            },
        }, false);

        await new Promise((resolve) => setTimeout(resolve, 300));

        await flight.config!.models.Server.commit(1, {
            auth: {
                cert: String(fs.readFileSync(flight.tak.keys.cert)),
                key: String(fs.readFileSync(flight.tak.keys.key)),
            },
        });

        const res = await held;

        assert.equal(res.status, 401);
        assert.equal(res.body.message, 'Server has already been configured');
        assert.notEqual((await flight.config!.models.Server.from(1)).name, 'Hijacked Server');
        assert.equal(await flight.config!.models.Profile.optional('held@example.com'), undefined);
    } catch (err) {
        assert.ifError(err);
    } finally {
        slow.close();
    }
});

test('PATCH: api/server - Unconfigured - Username/Password without Admin Certificate', async () => {
    try {
        flight.config!.server = await flight.config!.models.Server.commit(1, {
            auth: {},
        });

        const res = await flight.fetch('/api/server', {
            method: 'PATCH',
            body: {
                name: 'Hijacked Server',
                url: `ssl://localhost:${flight.tak.ports.streaming}`,
                api: `https://localhost:${flight.tak.ports.marti}`,
                webtak: `http://localhost:${flight.tak.ports.webtak}`,
                username: 'nocert@example.com',
                password: 'nocert',
            },
        }, false);

        assert.equal(res.status, 400);
        assert.equal(res.body.message, 'Initial configuration must include the Admin Certificate & Key');
        assert.notEqual((await flight.config!.models.Server.from(1)).name, 'Hijacked Server');
        assert.equal(await flight.config!.models.Profile.optional('nocert@example.com'), undefined);
    } catch (err) {
        assert.ifError(err);
    }
});

test('PATCH: api/server - Unconfigured - Half of Admin Certificate', async () => {
    try {
        const res = await flight.fetch('/api/server', {
            method: 'PATCH',
            body: {
                name: 'Hijacked Server',
                url: `ssl://localhost:${flight.tak.ports.streaming}`,
                api: `https://localhost:${flight.tak.ports.marti}`,
                webtak: `http://localhost:${flight.tak.ports.webtak}`,
                username: 'halfcert@example.com',
                password: 'halfcert',
                auth: {
                    cert: String(fs.readFileSync(flight.tak.keys.cert)),
                    key: '',
                },
            },
        }, false);

        assert.equal(res.status, 400);
        assert.equal(res.body.message, 'Admin Certificate & Key must both be provided');
        assert.equal(await flight.config!.models.Profile.optional('halfcert@example.com'), undefined);
    } catch (err) {
        assert.ifError(err);
    }
});

test('PATCH: api/server - Half Configured - No Auth', async () => {
    try {
        flight.config!.server = await flight.config!.models.Server.commit(1, {
            auth: {
                cert: String(fs.readFileSync(flight.tak.keys.cert)),
                key: '',
            },
        });

        const res = await flight.fetch('/api/server', {
            method: 'PATCH',
            body: {
                name: 'Hijacked Server',
                url: 'ssl://attacker.example.com:8089',
                api: 'https://attacker.example.com:8443',
                webtak: 'https://attacker.example.com',
            },
        }, false);

        assert.equal(res.status, 401);
        assert.notEqual((await flight.config!.models.Server.from(1)).name, 'Hijacked Server');
    } catch (err) {
        assert.ifError(err);
    }
});

flight.landing();

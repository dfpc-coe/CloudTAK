import test from 'node:test';
import assert from 'node:assert';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import Sinon from 'sinon';
import Flight from './flight.js';
import CoTAKUser from '../stateless/lib/user/cotak.js';

const flight = new Flight();

flight.init({ takserver: true });
flight.takeoff();
flight.user();
flight.user({ username: 'user', admin: false });

test('PUT /api/ldap/user/:email - email cannot change the provider path', async () => {
    const paths: string[] = [];

    const provider = http.createServer((req, res) => {
        const { pathname } = new URL(req.url!, 'http://provider');
        paths.push(pathname);
        res.setHeader('Content-Type', 'application/json');

        if (pathname !== '/api/v1/server/users') {
            res.statusCode = 404;
            return res.end(JSON.stringify({ message: 'Not Found' }));
        }

        res.end(JSON.stringify({ data: [{ id: 1, email: 'private@example.com', phone: '555-0100' }] }));
    });

    await new Promise<void>((resolve) => provider.listen(0, '127.0.0.1', resolve));

    const cotak = flight.config!.user.get('cotak') as CoTAKUser;
    const url = cotak.provider.url;
    cotak.provider.url = `http://127.0.0.1:${(provider.address() as AddressInfo).port}`;

    const stubs = [
        Sinon.stub(cotak, 'configured').get(() => true),
        Sinon.stub(cotak, 'auth').resolves({ token: 'provider-token', expires: new Date(Date.now() + 60000) }),
    ];

    try {
        await flight.config!.models.Profile.commit('user@example.com', { id: 2 });

        for (const email of [
            '..%5C..%5C..%5C..%5Cv1%5Cserver%5Cusers',
            '..%2F..%2F..%2F..%2Fv1%2Fserver%2Fusers',
        ]) {
            const res = await flight.fetch(`/api/ldap/user/${email}`, {
                method: 'PUT',
                auth: { bearer: flight.token.user },
            }, false);

            assert.ok(!JSON.stringify(res.body).includes('private@example.com'), 'provider response is not returned');
        }

        for (const email of ['..', '.']) {
            await assert.rejects(cotak.fetchMachineUser(2, email), /Invalid path segment/);
        }

        assert.equal(paths.length, 2);
        for (const path of paths) {
            assert.ok(path.startsWith('/api/v1/proxy/machine-users/email/'), path);
        }
    } finally {
        stubs.forEach((stub) => stub.restore());
        cotak.provider.url = url;
        provider.close();
    }
});

flight.landing();

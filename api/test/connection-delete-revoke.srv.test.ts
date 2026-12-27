import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import { X509Certificate } from 'node:crypto';
import Sinon from 'sinon';
import Err from '@openaddresses/batch-error';
import Flight from './flight.js';
import S3 from '../common/aws/s3.js';
import CoTAKUser from '../stateless/lib/user/cotak.js';

const flight = new Flight();

flight.init({ takserver: true });
flight.takeoff();
flight.user();
flight.server('admin@example.com', 'password123');

const MACHINE = 'machine-user-1@example.com';

/** The certificate hashes TAK Server was asked to revoke */
const revoked: string[] = [];
let managed = true;

test('Stub the external provider and TAK Server', async () => {
    await flight.config!.models.Profile.commit('admin@example.com', { id: 1 });

    const cotak = flight.config!.user.get('cotak') as CoTAKUser;
    Sinon.stub(S3, 'del').resolves();
    Sinon.stub(cotak, 'configured').get(() => true);
    Sinon.stub(cotak, 'deleteMachineUser').resolves();
    Sinon.stub(cotak, 'fetchMachineUserChannels').callsFake(async () => {
        if (!managed) throw new Err(404, null, 'Connection is not managed by a Machine User');
        return { user: { id: 99, email: MACHINE, integrations: [] }, channels: [] };
    });

    // Like TAK Server: a certificate is found by its fingerprint with colons only, anything else is a 500
    flight.tak.mockMarti.unshift(async (request, response) => {
        const match = /^\/Marti\/api\/certadmin\/cert\/([^/?]+)$/.exec(request.url ?? '');
        if (request.method !== 'DELETE' || !match) return false;

        if (!/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(match[1])) {
            response.statusCode = 500;
            response.end('TAK Server resource unavailable or not allowed.');
            return true;
        }

        revoked.push(match[1]);
        response.setHeader('Content-Type', 'application/json');
        response.end(JSON.stringify({ version: '3', type: 'TakCert', data: {} }));
        return true;
    });
});

/** Connections are disabled so nothing connects to the mock TAK Server */
async function createAndDelete(name: string, commonName: string, file: string): Promise<string> {
    flight.clientCert(file, `/CN=${commonName}`);
    const cert = String(fs.readFileSync(`/tmp/cloudtak-test-${file}.cert`));

    const created = await flight.fetch('/api/connection', {
        method: 'POST',
        auth: { bearer: flight.token.admin },
        body: {
            name,
            description: 'revoke on delete',
            enabled: false,
            auth: { key: String(fs.readFileSync(`/tmp/cloudtak-test-${file}.key`)), cert, ca: [] },
        },
    }, true);

    const res = await flight.fetch(`/api/connection/${created.body.id}`, {
        method: 'DELETE',
        auth: { bearer: flight.token.admin },
    }, true);
    assert.equal(res.body.message, 'Connection Deleted');

    return new X509Certificate(cert).fingerprint256;
}

test('DELETE: api/connection/:id - revokes the certificate of the machine user', async () => {
    managed = true;
    revoked.length = 0;

    const fingerprint = await createAndDelete('Revoke Machine', MACHINE, 'revoke-machine');

    assert.deepEqual(revoked, [fingerprint]);
});

test('DELETE: api/connection/:id - leaves another certificate on a machine user Connection', async () => {
    managed = true;
    revoked.length = 0;

    await createAndDelete('Revoke Uploaded', 'Alice', 'alice');

    assert.deepEqual(revoked, []);
});

test('DELETE: api/connection/:id - leaves the certificate of a Connection without a machine user', async () => {
    managed = false;
    revoked.length = 0;

    await createAndDelete('Revoke Unmanaged', MACHINE, 'revoke-machine');

    assert.deepEqual(revoked, []);
    Sinon.restore();
});

flight.landing();

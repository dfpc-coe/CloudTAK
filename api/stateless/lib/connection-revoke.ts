import { X509Certificate } from 'crypto';
import Err from '@openaddresses/batch-error';
import { TAKAPI, APIAuthCertificate } from '@tak-ps/node-tak';
import type ConfigStateless from '../config.js';
import type { UserInterface } from './interface-user.js';

/**
 * Revoke the certificate of a Connection's machine user on the TAK Server, so it can no longer authenticate.
 *
 * Only a certificate issued to that machine user (its common name is the user's email) is revoked. A certificate
 * from a user login or an uploaded one belongs to somebody else, and may even be the admin certificate.
 *
 * Failures are logged: a Connection can always be deleted.
 */
export default async function revokeMachineUserCertificate(
    config: ConfigStateless,
    cotak: UserInterface,
    uid: number,
    connection: { id: number; auth: { cert?: string } },
): Promise<void> {
    if (!connection.auth.cert || !config.server.auth.cert || !config.server.auth.key) return;

    try {
        const { user } = await cotak.fetchMachineUserChannels(uid, connection.id);

        const x509 = new X509Certificate(connection.auth.cert);
        const cn = x509.subject.split('\n').find(line => line.startsWith('CN='))?.slice(3);
        if (cn?.toLowerCase() !== user.email.toLowerCase()) return;

        const api = await TAKAPI.init(
            new URL(String(config.server.api)),
            new APIAuthCertificate(config.server.auth.cert, config.server.auth.key),
        );

        // TAK Server looks certificates up by the SHA-256 fingerprint with colons, as Node formats it
        await api.Certificate.revoke(x509.fingerprint256);
    } catch (err) {
        // 404: the Connection is not managed by a Machine User
        if (err instanceof Err && err.status === 404) return;

        console.error(`Failed to revoke the certificate of connection ${connection.id}:`, err);
    }
}

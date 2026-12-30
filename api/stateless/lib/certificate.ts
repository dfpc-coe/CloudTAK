import { Static } from '@sinclair/typebox';
import { X509Certificate } from 'node:crypto';
import { ConnectionAuth } from '../../common/connection-config.js';
import { spawnSync } from 'child_process';
import { tmpdir } from 'node:os';
import { mkdtemp, readFile, writeFile, appendFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { CertificateResponse } from '../../common/types.js';

/**
 * TAK Server marks a client certificate as "channels enabled" by adding the
 * PKCS#9 Challenge Password OID to its Extended Key Usage extension
 */
export const CHANNELS_EKU_OID = '1.2.840.113549.1.9.7';

const PRIVATE = { encoding: 'utf8', mode: 0o600, flag: 'wx' } as const;
const PASSWORD_ENV = 'CLOUDTAK_P12_PASSWORD';

/**
 * Public metadata of an X509 certificate as returned by the Connection, Server & User APIs
 */
export function certificateMetadata(
    cert: string | X509Certificate,
): Static<typeof CertificateResponse> {
    const x509 = typeof cert === 'string' ? new X509Certificate(cert) : cert;

    return {
        subject: x509.subject,
        validFrom: x509.validFrom,
        validTo: x509.validTo,
        channels: (x509.keyUsage || []).includes(CHANNELS_EKU_OID),
    };
}

/**
 * Generates a PKCS#12 (PFX) file as a Buffer from PEM-encoded private key and certificate.
 * Relies on OpenSSL being available on the system.
 *
 * @param auth     - The connection authentication details containing key, cert, and optional CA certificates.
 * @param name     - The friendly name for the PKCS#12 entry.
 * @param password - Optional password to protect the PKCS#12 file. Defaults to an
 * @returns Buffer containing the PKCS#12 data.
 */
export async function generateClientP12(
    auth: Static<typeof ConnectionAuth>,
    name: string,
    password: string = '',
): Promise<Buffer> {
    const tmp = await mkdtemp(join(tmpdir(), 'cloudtak-p12-'));
    const keyPath = join(tmp, 'key.pem');
    const certPath = join(tmp, 'cert.pem');
    const p12Path = join(tmp, 'out.p12');

    try {
        await writeFile(keyPath, auth.key, PRIVATE);
        await writeFile(certPath, auth.cert, PRIVATE);

        const args = [
            'pkcs12',
            '-legacy',
            '-export',
            '-in', certPath,
            '-inkey', keyPath,
            '-out', p12Path,
            '-name', name,
        ];

        if (auth.ca && auth.ca.length) {
            const output = [];

            for (const cert of auth.ca) {
                try {
                    const x509 = new X509Certificate(Buffer.from(cert, 'base64'));
                    output.push(x509.toString());

                    await appendFile(certPath, '\n' + x509.toString() + '\n');
                } catch (err) {
                    console.error('Invalid CA certificate provided, skipping:', err);
                }
            }

            const caPath = join(tmp, 'ca.crt');
            await writeFile(caPath, output.join('\n'), PRIVATE);
            args.push('-CAfile', caPath);
        }

        args.push('-password', `env:${PASSWORD_ENV}`);

        const res = spawnSync('openssl', args, {
            stdio: 'inherit',
            env: { ...process.env, [PASSWORD_ENV]: password },
        });

        if (res.error) {
            throw new Error('OpenSSL command failed');
        }

        return Buffer.from(await readFile(p12Path));
    } finally {
        await rm(tmp, { recursive: true, force: true });
    }
}

/**
 * Generates a PKCS#12 (PFX) for only the truststore information
 * Relies on OpenSSL being available on the system.
 *
 * @param auth     - The connection authentication details containing key, cert, and optional CA certificates.
 * @param name     - The friendly name for the PKCS#12 entry.
 * @param password - Optional password to protect the PKCS#12 file. Defaults to an
 * @returns Buffer containing the PKCS#12 data.
 */
export async function generateTrustP12(
    auth: Static<typeof ConnectionAuth>,
    name: string,
    password: string = '',
): Promise<Buffer> {
    if (!auth.ca || !auth.ca.length) {
        throw new Error('No CA certificates provided for trust store generation');
    }

    const output = [];

    for (const cert of auth.ca) {
        try {
            const x509 = new X509Certificate(Buffer.from(cert, 'base64'));
            output.push(x509.toString());
        } catch (err) {
            console.error('Invalid CA certificate provided, skipping:', err);
        }
    }

    const tmp = await mkdtemp(join(tmpdir(), 'cloudtak-p12-'));
    const p12Path = join(tmp, 'out.p12');
    const caPath = join(tmp, 'ca.crt');

    try {
        await writeFile(caPath, output.join('\n'), PRIVATE);

        const args = [
            'pkcs12',
            '-legacy',
            '-export',
            '-nokeys',
            '-in', caPath,
            '-out', p12Path,
            '-name', name,
        ];

        args.push('-passout', `env:${PASSWORD_ENV}`);

        const res = spawnSync('openssl', args, {
            stdio: 'inherit',
            env: { ...process.env, [PASSWORD_ENV]: password },
        });

        if (res.error) {
            throw new Error('OpenSSL command failed');
        }

        return Buffer.from(await readFile(p12Path));
    } finally {
        await rm(tmp, { recursive: true, force: true });
    }
}

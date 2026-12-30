import CP from 'node:child_process';
import jwt from 'jsonwebtoken';
import type net from 'node:net';
import tls from 'node:tls';
import https from 'node:https';
import http from 'node:http';
import type CoT from '@tak-ps/node-cot';
import { CoTParser } from '@tak-ps/node-cot';
import { buffer } from 'node:stream/consumers';
import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import fs from 'node:fs';
import withFileLock from './lock.js';

/**
 * Mocking Framework for CloudTAK <=> TAK Server API Interactions
 */
export default class MockTAKServer {
    keys: {
        cert: string;
        key: string;
    };

    /** Ephemeral ports assigned by the OS once start() has resolved */
    ports: {
        streaming: number;
        marti: number;
        webtak: number;
    };

    streaming: ReturnType<typeof tls.createServer>;
    webtak: ReturnType<typeof http.createServer>;
    marti: ReturnType<typeof https.createServer>;

    /** All sockets across all three servers (streaming + HTTP) */
    sockets: Set<tls.TLSSocket | import('net').Socket>;

    /** Only the TLS sockets connected to the TAK streaming port */
    streamingSockets: Set<tls.TLSSocket>;

    /**
     * Writes queued for streaming connections whose TLS 1.3 handshake has
     * completed on the client but not yet on this server, keyed by client port
     */
    pendingStreaming: Map<number, Array<string>>;

    defaultMartiResponses: boolean;
    defaultWebtakResponses: boolean;

    /** Groups reported by the default Marti group list - inactive so only membership is granted */
    groups: Array<Record<string, unknown>>;

    mockMarti: Array<(request: IncomingMessage, response: ServerResponse) => Promise<boolean>>;
    mockWebtak: Array<(request: IncomingMessage, response: ServerResponse) => Promise<boolean>>;

    /** Log of all incoming Marti API requests for test assertions */
    martiRequests: Array<string>;

    /** Log of Marti requests that had no matching handler */
    unhandledMartiRequests: Array<string>;

    constructor(opts: {
        defaultMartiResponses?: boolean;
        defaultWebtakResponses?: boolean;
    } = {
        defaultMartiResponses: true,
        defaultWebtakResponses: true,
    }) {
        if (!opts) opts = {};
        if (opts.defaultMartiResponses === undefined) opts.defaultMartiResponses = true;
        if (opts.defaultWebtakResponses === undefined) opts.defaultWebtakResponses = true;

        this.defaultMartiResponses = opts.defaultMartiResponses;
        this.defaultWebtakResponses = opts.defaultWebtakResponses;

        this.keys = {
            cert: '/tmp/cloudtak-test-server.cert',
            key: '/tmp/cloudtak-test-server.key',
        };

        this.ports = {
            streaming: 0,
            marti: 0,
            webtak: 0,
        };

        this.groups = [1, 2, 3, 7, 9, 42].flatMap(bitpos => ['IN', 'OUT'].map(direction => ({
            name: `Channel ${bitpos}`, direction, created: '2026-01-01', type: 'SYSTEM', bitpos, active: false,
        })));

        this.mockMarti = [];
        this.mockWebtak = [];
        this.martiRequests = [];
        this.unhandledMartiRequests = [];

        this.sockets = new Set();
        this.streamingSockets = new Set();
        this.pendingStreaming = new Map();

        if (opts.defaultMartiResponses) {
            this.mockMartiDefaultResponses();
        }

        if (opts.defaultWebtakResponses) {
            this.mockWebtakDefaultResponses();
        }

        // Generating the CA is comparatively expensive so reuse an existing one,
        // regenerating weekly to stay well clear of certificate expiry
        const maxCAAgeMs = 7 * 24 * 60 * 60 * 1000;
        const stale = () => !fs.existsSync(this.keys.cert)
            || !fs.existsSync(this.keys.key)
            || (Date.now() - fs.statSync(this.keys.cert).mtimeMs) > maxCAAgeMs;

        // Parallel test workers share the CA - regenerate and read it under
        // a lock so every worker ends up trusting the same certificate
        const ca = withFileLock('certs', () => {
            if (stale()) {
                CP.execSync(`openssl req -x509 -newkey rsa:2048 -nodes -sha256 -days 365 -subj '/CN=localhost' -keyout ${this.keys.key} -out ${this.keys.cert} 2> /dev/null`);
            }

            return {
                cert: fs.readFileSync(this.keys.cert),
                key: fs.readFileSync(this.keys.key),
            };
        });

        this.streaming = tls.createServer({
            cert: ca.cert,
            key: ca.key,
            requestCert: true,
            rejectUnauthorized: true,
            ca: ca.cert,
        }, (socket) => {
            this.sockets.add(socket);
            this.streamingSockets.add(socket);
            socket.on('close', () => {
                this.sockets.delete(socket);
                this.streamingSockets.delete(socket);
            });

            const queued = socket.remotePort !== undefined ? this.pendingStreaming.get(socket.remotePort) : undefined;
            if (socket.remotePort !== undefined) this.pendingStreaming.delete(socket.remotePort);
            for (const xml of queued || []) {
                socket.write(xml);
            }
        });

        this.streaming.on('connection', (raw) => {
            if (raw.remotePort === undefined) return;
            const port = raw.remotePort;
            this.pendingStreaming.set(port, []);
            raw.on('close', () => this.pendingStreaming.delete(port));
        });

        this.streaming.on('tlsClientError', (err, socket) => {
            if (socket && socket.remotePort !== undefined) this.pendingStreaming.delete(socket.remotePort);
        });

        this.streaming.on('error', (e) => {
            console.error('Server Error', e);
        });

        this.marti = https.createServer({
            cert: fs.readFileSync(this.keys.cert),
            key: fs.readFileSync(this.keys.key),
            requestCert: true,
            rejectUnauthorized: true,
            ca: fs.readFileSync(this.keys.cert),
        }, async (request, response) => {
            console.log(`ok - Mock TAK Request: ${request.method} ${request.url}`);
            this.martiRequests.push(`${request.method} ${request.url}`);

            try {
                let handled = false;
                for (const handler of this.mockMarti) {
                    if (await handler(request, response)) {
                        handled = true;
                        break;
                    }
                }

                if (!handled) {
                    this.unhandledMartiRequests.push(`${request.method} ${request.url}`);
                    throw new Error(`Unhandled TAK API Operation: ${request.method} ${request.url}`);
                }
            } catch (err) {
                console.error(err);
                if (!response.headersSent) {
                    response.statusCode = 500;
                    response.end();
                }
            }
        });

        this.marti.on('secureConnection', (socket) => {
            this.sockets.add(socket);
            socket.on('close', () => this.sockets.delete(socket));
        });

        this.marti.on('connection', (socket) => {
            this.sockets.add(socket);
            socket.on('close', () => this.sockets.delete(socket));
        });

        this.webtak = http.createServer({}, async (request, response) => {
            console.log(`ok - Mock TAK (WebTAK) Request: ${request.method} ${request.url || ''}`);

            try {
                let handled = false;
                for (const handler of this.mockWebtak) {
                    if (await handler(request, response)) {
                        handled = true;
                        break;
                    }
                }

                if (!handled) {
                    throw new Error(`Unhandled TAK (WebTAK) API Operation: ${request.method} ${request.url}`);
                }
            } catch (err) {
                console.error(err);
                if (!response.headersSent) {
                    response.statusCode = 500;
                    response.end();
                }
            }
        });

        this.webtak.on('connection', (socket) => {
            this.sockets.add(socket);
            socket.on('close', () => this.sockets.delete(socket));
        });
    }

    async start(): Promise<void> {
        [
            this.ports.streaming,
            this.ports.marti,
            this.ports.webtak,
        ] = await Promise.all([
            this.listen(this.streaming, 'TCP streaming'),
            this.listen(this.marti, 'MARTI API'),
            this.listen(this.webtak, 'WEBTAK API'),
        ]);
    }

    /**
     * Bind a server to an OS-assigned ephemeral port and return that port
     */
    async listen(server: net.Server, name: string): Promise<number> {
        await new Promise<void>((resolve, reject) => {
            const onError = (e: Error) => {
                server.removeListener('listening', onListening);
                reject(new Error(`Failed to bind ${name} server: ${e.message}`));
            };
            const onListening = () => {
                server.removeListener('error', onError);
                resolve();
            };

            server.once('error', onError);
            server.once('listening', onListening);
            server.listen(0, '127.0.0.1');
        });

        return (server.address() as net.AddressInfo).port;
    }

    mockWebtakDefaultResponses(): void {
        this.mockWebtak = [async (request, response) => {
            if (!request.method || !request.url) {
                return false;
            } else if (request.method === 'POST' && request.url.startsWith('/oauth/token')) {
                const body = (await buffer(request)).toString();
                const params = new URLSearchParams(body);
                response.setHeader('Content-Type', 'application/json');
                response.write(JSON.stringify({ access_token: jwt.sign({
                    sub: params.get('username'),
                }, 'fake-test-token') }));
                response.end();
                return true;
            } else if (request.method === 'GET' && request.url === '/Marti/api/tls/config') {
                response.setHeader('Content-Type', 'text/xml');
                response.write('<ns2:certificateConfig><nameEntries><nameEntry O="test"/><nameEntry OU="test"/></nameEntries></ns2:certificateConfig>');
                response.end();
                return true;
            } else if (request.method === 'POST' && request.url.startsWith('/Marti/api/tls/signClient/v2')) {
                const csr = crypto.randomUUID();
                fs.writeFileSync(`/tmp/${csr}.csr`, String(await buffer(request)));

                CP.execSync(`openssl x509 -req -in /tmp/${csr}.csr -CA ${this.keys.cert} -CAkey ${this.keys.key} -CAcreateserial -out /tmp/${csr}.pem -days 365 -sha256 2> /dev/null`);

                const signedCertArr = String(fs.readFileSync(`/tmp/${csr}.pem`))
                    .split('\n')
                    .filter((line) => {
                        return line.length;
                    });

                const signedCert = signedCertArr.slice(1, signedCertArr.length - 1)
                    .join('\n');

                response.setHeader('Content-Type', 'application/json');
                response.write(JSON.stringify({ signedCert: signedCert }));
                response.end();
                return true;
            } else {
                return false;
            }
        }];
    }

    mockMartiDefaultResponses(): void {
        this.mockMarti = [async (request, response) => {
            if (!request.method || !request.url) {
                return false;
            } else if (request.method === 'GET' && (request.url === '/Marti/api/files/config' || request.url === '/files/api/config')) {
                response.setHeader('Content-Type', 'application/json');
                response.write(JSON.stringify({ uploadSizeLimit: 50 }));
                response.end();
                return true;
            } else if (request.method === 'GET' && request.url === '/Marti/api/version') {
                // Certificate.probe() - the X509 filter accepted the client certificate
                response.setHeader('Content-Type', 'text/plain');
                response.write('TAK Server 5.4-RELEASE-1');
                response.end();
                return true;
            } else if (request.method === 'GET' && request.url.startsWith('/Marti/api/certadmin/cert/')) {
                // Certificate.validate() via Admin cert - the certificate is known & not revoked
                response.setHeader('Content-Type', 'application/json');
                response.write(JSON.stringify({
                    version: '3',
                    type: 'TakCert',
                    data: {
                        id: 1,
                        hash: decodeURIComponent(request.url.replace('/Marti/api/certadmin/cert/', '')),
                        subjectDn: '',
                        userDn: '',
                        creatorDn: '',
                        certificate: '',
                        clientUid: '',
                        issuanceDate: '2026-01-01T00:00:00.000Z',
                        effectiveDate: '2026-01-01T00:00:00.000Z',
                        expirationDate: '2027-01-01T00:00:00.000Z',
                        token: '',
                        serialNumber: '1',
                    },
                    nodeId: 'mock',
                }));
                response.end();
                return true;
            } else if (request.method === 'GET' && request.url === '/Marti/api/contacts/all') {
                response.setHeader('Content-Type', 'application/json');
                response.write(JSON.stringify([]));
                response.end();
                return true;
            } else if (request.method === 'GET' && request.url === '/Marti/api/groups/all?useCache=true') {
                response.setHeader('Content-Type', 'application/json');
                response.write(JSON.stringify({ version: '3', type: 'com.bbn.marti.remote.groups.Group', data: this.groups }));
                response.end();
                return true;
            } else if (request.method === 'PUT' && request.url === '/Marti/api/groups/active') {
                request.resume();
                response.statusCode = 200;
                response.end();
                return true;
            } else {
                return false;
            }
        }];
    }

    reset(): void {
        if (this.defaultMartiResponses) {
            this.mockMartiDefaultResponses();
        } else {
            this.mockMarti = [];
        }

        if (this.defaultWebtakResponses) {
            this.mockWebtakDefaultResponses();
        } else {
            this.mockWebtak = [];
        }

        this.martiRequests = [];
        this.unhandledMartiRequests = [];
    }

    write(cot: CoT): void {
        const xml = CoTParser.to_xml(cot);
        for (const socket of this.sockets) {
            socket.write(xml);
        }
        this.queuePending(xml);
    }

    /**
     * Write a raw XML string only to the TAK streaming (TLS port 8089) sockets.
     * Use this to inject CoT messages directly into the TAK data stream without
     * affecting the Marti/WebTAK HTTP servers.
     */
    streamingWrite(xml: string): void {
        for (const socket of this.streamingSockets) {
            socket.write(xml);
        }
        this.queuePending(xml);
    }

    /** Hold a write for streaming connections still completing their handshake */
    queuePending(xml: string): void {
        for (const queue of this.pendingStreaming.values()) {
            queue.push(xml);
        }
    }

    /**
     * Abruptly destroy every active TAK streaming TLS socket, simulating the
     * kind of hard connection reset that clients experience when a TAK server
     * is restarted.  The TLS listener itself stays up so that the node-tak
     * client can reconnect immediately.
     */
    restartStreaming(): void {
        for (const socket of this.streamingSockets) {
            socket.destroy();
        }
    }

    async close(): Promise<void> {
        for (const socket of this.sockets.values()) {
            socket.destroy();
        }
        this.sockets.clear();
        this.pendingStreaming.clear();

        await Promise.all([
            new Promise<void>((resolve) => {
                if ('closeAllConnections' in this.streaming && typeof this.streaming.closeAllConnections === 'function') this.streaming.closeAllConnections();
                this.streaming.close(() => {
                    return resolve();
                });
            }),
            new Promise<void>((resolve) => {
                this.webtak.closeAllConnections();
                this.webtak.close(() => {
                    return resolve();
                });
            }),
            new Promise<void>((resolve) => {
                this.marti.closeAllConnections();
                this.marti.close(() => {
                    return resolve();
                });
            }),
        ]);
    }
}

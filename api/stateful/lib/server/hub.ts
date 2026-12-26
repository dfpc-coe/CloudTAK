import express from 'express';
import jwt from 'jsonwebtoken';
import type { Server } from 'node:http';
import type { IncomingMessage } from 'node:http';
import type WebSocket from 'ws';
import * as ws from 'ws';
import Schema from '@openaddresses/batch-schema';
import { StandardResponse } from '../../../common/types.js';
import { ProfileConnConfig, AdminConnConfig } from '../../../common/connection-config.js';
import { ConnectionClient } from '../connection-pool.js';
import { ConnectionWebSocket } from '../connection-web.js';
import { setTimeout } from 'node:timers/promises';
import Auth, { tokenParser, AuthUser, AuthResource, AuthResourceAccess } from '../../../common/auth.js';
import { WebSocket_Event } from '../../../common/enums.js';
import type ConfigStateful from '../../config.js';
import ProfileControl from '../../../common/control/profile.js';
import { ConnectionTokenControl } from '../../../common/control/nested.js';
import { tokenHash, type WebSocketOwner } from '../../../common/hub/index.js';

export function attachWebsocket(srv: Server, config: ConfigStateful): ws.WebSocketServer {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const WebSocketServer = ws.WebSocketServer ?? (ws as any).default.WebSocketServer;

    const wss = new WebSocketServer({
        noServer: true,
        // ws leaves permessage-deflate off on the server and skips messages under 1 KB, which is where a CoT sits
        // (about 0.8 KB of JSON with the same keys every time), so lower the threshold. Each open connection
        // keeps a zlib context of roughly 250 KB
        perMessageDeflate: {
            threshold: 256,
        },
    }).on('connection', async (ws: WebSocket, request: IncomingMessage) => {
        ws.on('error', (err) => {
            console.error('Error: WebSocket: ', err.message);
            ws.terminate();
        });

        try {
            if (!request.url) throw new Error('Could not parse connection URL');
            const params = new URLSearchParams(request.url.replace(/.*\?/, ''));

            if (!params.get('connection')) throw new Error('Connection Parameter Required');
            if (!params.get('token')) throw new Error('Token Parameter Required');

            const events: WebSocket_Event[] = [];
            for (const value of params.getAll('events').flatMap(v => v.split(','))) {
                if (!Object.values(WebSocket_Event).includes(value as WebSocket_Event)) {
                    throw new Error(`Unknown Event: ${value}`);
                }

                if (!events.includes(value as WebSocket_Event)) {
                    events.push(value as WebSocket_Event);
                }
            }
            if (!events.length) events.push(WebSocket_Event.MAP);

            const parsedParams = {
                connection: String(params.get('connection')),
                token: String(params.get('token')),
                format: String(params.get('format') || 'raw'),
                events,
                label: Array.from(String(params.get('label') || '')).filter((c) => c >= ' ' && c !== '\u007f').join('').trim().slice(0, 40),
            };

            const auth = await tokenParser(config, parsedParams.token, config.SigningSecret);

            const owner: WebSocketOwner = { token: tokenHash(auth.token) };
            if (auth instanceof AuthUser) {
                owner.username = auth.email;
                owner.session = auth.session;
            }

            if (!config.wsClients.has(parsedParams.connection)) config.wsClients.set(parsedParams.connection, []);

            if (!config.conns) throw new Error('Server not configured with Connection Pool');

            if (!isNaN(Number(parsedParams.connection)) && Number.isInteger(Number(parsedParams.connection))) {
                const connectionid = Number(parsedParams.connection);

                // tokenParser doesn't scope resource tokens the way Auth.is_auth does
                if (auth instanceof AuthResource) {
                    if (auth.access === AuthResourceAccess.CONNECTION) {
                        if (Number(auth.id) !== connectionid) throw new Error('Unauthorized');
                    } else if (auth.access !== AuthResourceAccess.LAYER) {
                        throw new Error('Unauthorized');
                    }

                    if (!auth.internal) {
                        await new ConnectionTokenControl(config).fromUnchecked(auth.token);
                    }
                }

                await Auth.is_connection_auth(config, auth, connectionid);

                let webClients = config.wsClients.get(parsedParams.connection);
                if (!webClients) webClients = [];
                const connClient = new ConnectionWebSocket(ws, parsedParams.format, parsedParams.events, undefined, undefined, owner);
                webClients.push(connClient);
                config.wsClients.set(parsedParams.connection, webClients);

                ws.on('close', () => {
                    const conns = config.wsClients.get(parsedParams.connection);
                    if (!conns) return;

                    const i = conns.indexOf(connClient);
                    if (i < 0) return;
                    conns.splice(i, 1);

                    if (conns.length === 0) config.wsClients.delete(parsedParams.connection);
                });

                ws.send(JSON.stringify({ type: 'connected' }));
            } else if (parsedParams.connection === 'admin') {
                if (!(auth instanceof AuthUser) || !auth.is_admin()) {
                    throw new Error('Unauthorized');
                }

                let client: ConnectionClient;
                let created = false;

                if (!config.conns.has(0)) {
                    if (!config.server.connection) {
                        throw new Error('Admin connection is disabled');
                    } else if (config.server.auth.cert && config.server.auth.key) {
                        client = await config.conns.add(new AdminConnConfig(config));
                        created = true;
                    } else {
                        throw new Error('Admin connection not configured');
                    }
                } else {
                    client = config.conns.get(0) as ConnectionClient;
                }

                const connClient = new ConnectionWebSocket(ws, parsedParams.format, parsedParams.events, client, auth.session, owner);

                let webClients = config.wsClients.get('admin');
                if (!webClients) webClients = [];
                webClients.push(connClient);
                config.wsClients.set('admin', webClients);

                ws.on('close', () => {
                    const conns = config.wsClients.get('admin');
                    if (!conns || !conns.length) return;

                    const i = webClients.indexOf(connClient);
                    if (i < 0) return;
                    webClients[i].destroy();
                    webClients.splice(i, 1);

                    if (webClients.length !== 0) return;

                    config.wsClients.delete('admin');
                });

                if (created) {
                    try {
                        await client.awaitSecure();
                    } catch (err) {
                        console.error(`not ok - admin - TAK connection not ready, proceeding with websocket attach: ${err instanceof Error ? err.message : String(err)}`);
                    }
                }

                ws.send(JSON.stringify({ type: 'connected' }));
            } else if (auth instanceof AuthUser && parsedParams.connection === auth.email) {
                config.conns.keep(parsedParams.connection);

                const profile = await new ProfileControl(config).fromUnchecked(parsedParams.connection);
                if (!profile.auth || !profile.auth.cert || !profile.auth.key) throw new Error('No Cert Found on profile');

                // The pool replaces a tracked connection whose certificate was regenerated
                const existing = config.conns.get(parsedParams.connection);
                const client: ConnectionClient = await config.conns.add(new ProfileConnConfig(config, parsedParams.connection, profile.auth));
                const created = client !== existing;

                const connClient = new ConnectionWebSocket(ws, parsedParams.format, parsedParams.events, client, auth.session, owner);
                if (auth.session && parsedParams.label) {
                    config.locationArbiter.label(parsedParams.connection, auth.session, parsedParams.label);
                }

                let webClients = config.wsClients.get(parsedParams.connection);
                if (!webClients) webClients = [];
                webClients.push(connClient);
                config.wsClients.set(parsedParams.connection, webClients);

                ws.on('close', () => {
                    const conns = config.wsClients.get(parsedParams.connection);
                    if (!conns || !conns.length) return;

                    const i = webClients.indexOf(connClient);
                    if (i < 0) return;
                    webClients[i].destroy();
                    webClients.splice(i, 1);

                    if (webClients.length !== 0) return;

                    config.wsClients.delete(parsedParams.connection);

                    config.conns.deleteLater(parsedParams.connection);
                });

                if (created) {
                    try {
                        await client.awaitSecure();
                    } catch (err) {
                        console.error(`not ok - ${parsedParams.connection} - TAK connection not ready, proceeding with websocket attach: ${err instanceof Error ? err.message : String(err)}`);
                    }
                }

                ws.send(JSON.stringify({ type: 'connected' }));
            } else {
                throw new Error('Unauthorized');
            }
        } catch (err) {
            if (err instanceof Error && !err.message.includes('jwt expired')) {
                console.error('Error: WebSocket: ', err);
            }

            ws.send(JSON.stringify({
                type: 'Error',
                properties: {
                    message: err instanceof Error ? String(err.message) : String(err),
                },
            }));
            await setTimeout(500);
            ws.close();
        }
    });

    srv.on('upgrade', async (request, socket, head) => {
        socket.on('error', () => socket.destroy());

        try {
            const params = new URLSearchParams((request.url || '').replace(/.*\?/, ''));
            const token = params.get('token');
            if (!token) throw new Error('Token Parameter Required');

            await tokenParser(config, token, config.SigningSecret);
        } catch (err) {
            if (err instanceof Error && !err.message.includes('jwt expired')) {
                console.error('Error: WebSocket Upgrade: ', err);
            }

            socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
            socket.destroy();
            return;
        }

        wss.handleUpgrade(request, socket, head, (ws: WebSocket) => {
            wss.emit('connection', ws, request);
        });
    });

    return wss;
}

export async function startHubRpc(config: ConfigStateful): Promise<Server> {
    const app = express();

    app.disable('x-powered-by');

    app.get('/hub', (req, res) => {
        res.json({ status: 200, message: 'CloudTAK Hub' });
    });

    // Token gate ahead of the schema router so unauthorized requests are
    // rejected before their (up to 250mb) bodies are parsed. The 401 body
    // deliberately omits batch-error's `messages` marker - RemoteHub reads it
    // as an infrastructure fault (502), not an application error to relay
    app.use('/hub', (req: express.Request, res: express.Response, next: express.NextFunction) => {
        try {
            const header = req.headers.authorization;
            if (!header || !header.startsWith('Bearer ')) throw new Error('No Token Provided');

            const decoded = jwt.verify(header.slice('Bearer '.length), config.SigningSecret) as {
                svc?: string;
                internal?: boolean;
            };

            if (decoded.svc !== 'cloudtak-api' || decoded.internal !== true) {
                throw new Error('Invalid Token Claims');
            }

            next();
        } catch (err) {
            console.error('Hub RPC Auth Error:', err instanceof Error ? err.message : String(err));
            res.status(401).json({ status: 401, message: 'Unauthorized' });
        }
    });

    const schema = new Schema(express.Router(), {
        prefix: '/hub',
        logging: {
            skip: function (req, res) {
                return res.statusCode <= 399 && res.statusCode >= 200;
            },
        },
        limit: 250,
        error: {
            400: StandardResponse,
            401: StandardResponse,
            403: StandardResponse,
            404: StandardResponse,
            500: StandardResponse,
        },
        openapi: {
            info: {
                title: 'CloudTAK Hub RPC',
                version: '1.0.0',
            },
            components: {
                securitySchemes: {
                    bearerAuth: {
                        type: 'http',
                        scheme: 'bearer',
                        bearerFormat: 'JWT',
                    },
                },
            },
            security: [{
                bearerAuth: [],
            }],
        },
    });

    app.use('/hub', schema.router);

    await schema.api();

    await schema.load(
        new URL('../../routes/', import.meta.url),
        config,
        {
            silent: !!config.silent,
        },
    );

    return new Promise((resolve, reject) => {
        const srv = app.listen(parseInt(process.env.HUB_RPC_PORT || '5002'), () => {
            if (!config.silent) {
                const address = srv.address();
                const port = address && typeof address === 'object' ? address.port : process.env.HUB_RPC_PORT || '5002';
                console.log(`ok - hub rpc - http://localhost:${port}`);
            }

            resolve(srv);
        });

        // Must exceed the hub ALB's 60s idle timeout or reused connections are closed mid-request and surface as 502s
        srv.keepAliveTimeout = 65 * 1000;
        srv.headersTimeout = 66 * 1000;

        srv.on('error', (err) => {
            reject(new Error(`Hub RPC server failed to start: ${err.message}`, { cause: err }));
        });
    });
}

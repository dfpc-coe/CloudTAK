import { version } from '../../common/version.js';
import { Static, Type } from '@sinclair/typebox';
import { certificateMetadata } from '../lib/certificate.js';
import Schema from '@openaddresses/batch-schema';
import Err from '@openaddresses/batch-error';
import Auth from '../../common/auth.js';
import { sql } from 'drizzle-orm';
import type ConfigStateless from '../config.js';
import { ServerResponse } from '../../common/types.js';
import UserControl from '../lib/control/user.js';
import { TAKAPI, APIAuthCertificate, APIAuthPassword } from '@tak-ps/node-tak';

export default async function router(schema: Schema, config: ConfigStateless) {
    const userControl = new UserControl(config);

    await schema.get('/server', {
        security: Auth.security({ optional: true }),
        name: 'Get Server',
        group: 'Server',
        description: 'Get Server',
        res: ServerResponse,
    }, async (req, res) => {
        try {
            await config.serverSync();

            if (!config.server.auth.key || !config.server.auth.cert) {
                res.json({
                    id: 1,
                    status: 'unconfigured',
                    connection_status: 'dead',
                    connection: true,
                    name: 'Default Server',
                    version,
                    created: new Date().toISOString(),
                    updated: new Date().toISOString(),
                    url: '',
                    api: '',
                    webtak: '',
                    auth: false,
                });
            } else {
                const user = await Auth.as_user(config, req);

                let auth = false;
                if (config.server.auth.cert && config.server.auth.key) {
                    auth = true;
                }

                const connectionStatus = (await config.hub.connectionStatus([0]))['0'];

                if (user.is_admin()) {
                    const response: Static<typeof ServerResponse> = {
                        status: 'configured',
                        connection_status: connectionStatus,
                        version,
                        ...config.server,
                        auth,
                    };

                    if (config.server.auth.cert && config.server.auth.key) {
                        response.certificate = certificateMetadata(config.server.auth.cert);
                    }

                    res.json(response);
                } else {
                    res.json({
                        id: config.server.id,
                        status: 'configured',
                        connection_status: connectionStatus,
                        connection: config.server.connection,
                        version,
                        name: config.server.name,
                        created: config.server.created,
                        updated: config.server.updated,
                        url: config.server.url,
                        api: config.server.api,
                        webtak: config.server.webtak,
                        auth,
                    });
                }
            }
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.patch('/server', {
        name: 'Patch Server',
        group: 'Server',
        description: 'Patch Server',
        body: Type.Object({
            url: Type.String(),
            api: Type.String(),
            webtak: Type.String(),
            name: Type.Optional(Type.String()),
            connection: Type.Optional(Type.Boolean({
                description: 'Enable or disable the Admin Connection (connection 0) in the connection pool',
            })),

            // Used during initial server config to test connection & set system admin
            username: Type.Optional(Type.String()),
            password: Type.Optional(Type.String()),

            auth: Type.Optional(Type.Object({
                cert: Type.String(),
                key: Type.String(),
            })),
        }),
        res: ServerResponse,
        security: Auth.security({ optional: true }),
    }, async (req, res) => {
        try {
            await config.serverSync();

            if (!config.server) throw new Err(400, null, 'Cannot patch a server that hasn\'t been created');

            const configured = Boolean(config.server.auth.key || config.server.auth.cert);

            if (configured) {
                await Auth.as_user(config, req, { admin: true });
            } else if (!req.body.username || !req.body.password) {
                throw new Err(400, null, 'Initial configuration must include valid TAK Username & Password to set System Administrator');
            } else if (!req.body.auth) {
                throw new Err(400, null, 'Initial configuration must include the Admin Certificate & Key');
            }

            if (req.body.auth && (!req.body.auth.cert || !req.body.auth.key)) {
                throw new Err(400, null, 'Admin Certificate & Key must both be provided');
            }

            if (req.body.auth) {
                const api = await TAKAPI.init(
                    new URL(String(req.body.api)),
                    new APIAuthCertificate(req.body.auth.cert, req.body.auth.key),
                );

                const config = await api.Files.config();
                if (config.uploadSizeLimit === undefined) {
                    throw new Err(400, null, 'Could not connect to TAK Server');
                }
            }

            // An unconfigured server will set the first successful username/pass as a CloudTAK System Admin
            if (!configured && req.body.username && req.body.password) {
                const auth = new APIAuthPassword(req.body.username, req.body.password);
                const api = await TAKAPI.init(new URL(req.body.webtak), auth);

                const certs = await api.Credentials.generate();

                await config.serverReload();
                if (config.server.auth.key || config.server.auth.cert) {
                    throw new Err(401, null, 'Server has already been configured');
                }

                await userControl.generate({
                    auth: certs,
                    username: req.body.username,
                    system_admin: true,
                });
            }

            // Otherwise just toggle the admin connection (connection 0) like a regular connection enable/disable.
            const urlChanged = req.body.url !== config.server.url;
            const authChanged = req.body.auth !== undefined && (
                req.body.auth.cert !== config.server.auth.cert || req.body.auth.key !== config.server.auth.key
            );

            config.server = await config.models.Server.commit(config.server.id, {
                ...req.body,
                updated: sql`Now()`,
            });

            const connectionStatus = await config.hub.serverRefresh({
                refreshAll: urlChanged || authChanged,
            });

            let auth = false;
            if (config.server.auth.cert && config.server.auth.key) auth = true;

            const response: Static<typeof ServerResponse> = {
                status: 'configured',
                connection_status: connectionStatus,
                version,
                ...config.server,
                auth,
            };

            if (config.server.auth.cert && config.server.auth.key) {
                response.certificate = certificateMetadata(config.server.auth.cert);
            }

            res.json(response);
        } catch (err) {
            Err.respond(err, res);
        }
    });
}

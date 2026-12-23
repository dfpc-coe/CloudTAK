import { Type } from '@sinclair/typebox';
import Schema from '@openaddresses/batch-schema';
import Err from '@openaddresses/batch-error';
import readMultipart from '../lib/multipart.js';
import Auth, { AuthResourceAccess } from '../../common/auth.js';
import S3 from '../../common/aws/s3.js';
import assetList, { AssetOutput } from '../lib/asset.js';
import type ConfigStateless from '../config.js';
import ConnectionControl from '../../common/control/connection.js';
import { StandardResponse } from '../../common/types.js';

export default async function router(schema: Schema, config: ConfigStateless) {
    await schema.get('/connection/:connectionid/asset', {
        name: 'List Assets',
        group: 'ConnectionAssets',
        description: 'List Assets',
        params: Type.Object({
            connectionid: Type.Integer({ minimum: 0 }),
        }),
        res: Type.Object({
            total: Type.Integer(),
            items: Type.Array(AssetOutput),
        }),
        security: Auth.security({ resources: [AuthResourceAccess.CONNECTION] }),
    }, async (req, res) => {
        try {
            if (req.params.connectionid === 0) {
                await Auth.as_user(config, req, { admin: true });
            } else {
                const { connection } = await Auth.is_connection(config, req, {
                    resources: [{ access: AuthResourceAccess.CONNECTION, id: req.params.connectionid }],
                }, req.params.connectionid);

                ConnectionControl.assertWritable(connection);
            }

            const list = await assetList(config, `connection/${String(req.params.connectionid)}/`);

            res.json({
                total: list.total,
                items: list.assets,
            });
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.post('/connection/:connectionid/asset', {
        name: 'Create Asset',
        group: 'ConnectionAssets',
        description: 'Create a new asset',
        params: Type.Object({
            connectionid: Type.Integer({ minimum: 0 }),
        }),
        body: {
            'multipart/form-data': true,
        },
        res: StandardResponse,
        security: Auth.security({ resources: [AuthResourceAccess.CONNECTION] }),
    }, async (req, res) => {
        try {
            if (req.params.connectionid === 0) {
                await Auth.as_user(config, req, { admin: true });
            } else {
                const { connection } = await Auth.is_connection(config, req, {
                    resources: [
                        { access: AuthResourceAccess.CONNECTION, id: req.params.connectionid },
                    ],
                }, req.params.connectionid);

                ConnectionControl.assertWritable(connection);
            }

            const contentType = req.headers['content-type'];

            if (!contentType) throw new Err(400, null, 'Missing Content-Type Header');

            const assets = await readMultipart(req, { files: 1 }, async (file) => {
                await S3.put(`connection/${req.params.connectionid}/${file.name}`, file.body);
            });

            if (!assets.length) throw new Err(400, null, 'No Asset Provided');

            res.json({
                status: 200,
                message: 'Asset Uploaded',
            });
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.delete('/connection/:connectionid/asset/:asset.:ext', {
        name: 'Delete Asset',
        group: 'ConnectionAssets',
        description: 'Delete Asset',
        params: Type.Object({
            connectionid: Type.Integer({ minimum: 0 }),
            asset: Type.String(),
            ext: Type.String(),
        }),
        res: StandardResponse,
        security: Auth.security({ resources: [AuthResourceAccess.CONNECTION] }),
    }, async (req, res) => {
        try {
            if (req.params.connectionid === 0) {
                await Auth.as_user(config, req, { admin: true });
            } else {
                const { connection } = await Auth.is_connection(config, req, {
                    resources: [
                        { access: AuthResourceAccess.CONNECTION, id: req.params.connectionid },
                    ],
                }, req.params.connectionid);

                ConnectionControl.assertWritable(connection);
            }

            const file = `${req.params.asset}.${req.params.ext}`;

            const list = await assetList(config, `connection/${String(req.params.connectionid)}/`);
            for (const asset of list.assets) {
                if (asset.name !== file) continue;

                await S3.del(`connection/${req.params.connectionid}/${file}`);
            }

            res.json({
                status: 200,
                message: 'Asset Deleted',
            });
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/connection/:connectionid/asset/:asset.:ext', {
        name: 'Raw Asset',
        group: 'ConnectionAssets',
        description: 'Get single raw asset',
        params: Type.Object({
            connectionid: Type.Integer({ minimum: 0 }),
            asset: Type.String(),
            ext: Type.String(),
        }),
        query: Type.Object({
            token: Type.Optional(Type.String()),
            download: Type.Boolean(),
        }),
        security: Auth.security({ resources: [AuthResourceAccess.CONNECTION], token: true }),
    }, async (req, res) => {
        try {
            if (req.params.connectionid === 0) {
                await Auth.as_user(config, req, { admin: true });
            } else {
                const { connection } = await Auth.is_connection(config, req, {
                    resources: [
                        { access: AuthResourceAccess.CONNECTION, id: req.params.connectionid },
                    ],
                }, req.params.connectionid);

                ConnectionControl.assertWritable(connection);
            }

            if (req.query.download) {
                res.setHeader('Content-Disposition', `attachment; filename="${req.params.asset}.${req.params.ext}"`);
            }

            const stream = await S3.get(`connection/${req.params.connectionid}/${req.params.asset}.${req.params.ext}`);

            stream.pipe(res);
        } catch (err) {
            Err.respond(err, res);
        }
    });
}

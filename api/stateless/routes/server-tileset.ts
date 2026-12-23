import path from 'node:path';
import { Type } from '@sinclair/typebox';
import Schema from '@openaddresses/batch-schema';
import Err from '@openaddresses/batch-error';
import readMultipart from '../lib/multipart.js';
import Auth from '../../common/auth.js';
import S3 from '../../common/aws/s3.js';
import type ConfigStateless from '../config.js';

export default async function router(schema: Schema, config: ConfigStateless) {
    await schema.post('/server/tileset', {
        name: 'Upload Hosted Tileset',
        group: 'ServerTilesets',
        description: 'Upload a hosted PMTiles tileset into the public asset prefix',
        body: {
            'multipart/form-data': true,
        },
        res: Type.Object({
            status: Type.Integer(),
            message: Type.String(),
            name: Type.String(),
            path: Type.String(),
        }),
        security: Auth.security({ admin: true }),
    }, async (req, res) => {
        try {
            await Auth.as_user(config, req);
            const contentType = req.headers['content-type'];

            if (
                !contentType
                || !contentType.startsWith('multipart/form-data')
            ) {
                throw new Err(400, null, 'Unsupported Content-Type');
            }

            const names = await readMultipart(req, { files: 1 }, async (file) => {
                const parsed = path.parse(path.basename(file.name || ''));
                if (!parsed.name) throw new Err(400, null, 'Uploaded file must have a filename');
                if (parsed.ext.toLowerCase() !== '.pmtiles') throw new Err(400, null, 'Only .pmtiles files can be uploaded');

                const sanitized = parsed.name
                    .trim()
                    .replace(/[^a-zA-Z0-9._-]+/g, '-')
                    .replace(/^-+/g, '')
                    .replace(/-+$/g, '');

                if (!sanitized) throw new Err(400, null, 'Filename must contain at least one alphanumeric character');

                const name = `${sanitized}.pmtiles`;

                await S3.put(`public/${name}`, file.body);

                return name;
            });

            if (!names.length) throw new Err(400, null, 'No Asset Provided');

            res.json({
                status: 200,
                message: 'Hosted Tileset Uploaded',
                name: names[0],
                path: `public/${names[0]}`,
            });
        } catch (err) {
            Err.respond(err, res);
        }
    });
}

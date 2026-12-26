import { Type } from '@sinclair/typebox';
import Schema from '@openaddresses/batch-schema';
import Err from '@openaddresses/batch-error';
import Auth, { AuthResourceAccess } from '../../common/auth.js';
import S3 from '../../common/aws/s3.js';
import { CoreBlob } from '../../common/schema.js';
import { StandardResponse, CoreBlobResponse, CoreBlobPatch } from '../../common/types.js';
import type ConfigStateless from '../config.js';
import BlobControl from '../lib/control/blob.js';
import * as Default from '../lib/constants.js';

/** Files & pictures associated with a Core Entity - an Event or Device */
export default async function router(schema: Schema, config: ConfigStateless) {
    const blobControl = new BlobControl(config);

    const EntityParam = Type.Object({
        entity: Type.String({ format: 'uuid' }),
    });

    const BlobParam = Type.Object({
        entity: Type.String({ format: 'uuid' }),
        blob: Type.String({ format: 'uuid' }),
    });

    await schema.get('/core/entity/:entity/blob', {
        name: 'List Blobs',
        group: 'CoreBlob',
        security: Auth.security('blob:read', { connection: true }),
        description: 'List the Blobs of a Core Entity - tokens also need read access to the Entity kind (event:read or device:read)',
        params: EntityParam,
        query: Type.Object({
            limit: Default.Limit,
            page: Default.Page,
            order: Default.Order,
            sort: Type.String({
                default: 'created',
                enum: Object.keys(CoreBlob),
            }),
            filter: Default.Filter,
        }),
        res: Type.Object({
            total: Type.Integer(),
            items: Type.Array(CoreBlobResponse),
        }),
    }, async (req, res) => {
        try {
            const auth = await Auth.is_auth(config, req);

            await blobControl.ensureAccess(auth, req.params.entity);

            res.json(await blobControl.list(req.params.entity, req.query));
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.post('/core/entity/:entity/blob', {
        name: 'Upload Blob',
        group: 'CoreBlob',
        security: Auth.security('blob:create', { connection: true }),
        description: 'Upload a single file as multipart/form-data and associate it with a Core Entity - tokens also need read access to the Entity kind (event:read or device:read)',
        params: EntityParam,
        res: CoreBlobResponse,
    }, async (req, res) => {
        try {
            const auth = await Auth.is_auth(config, req);

            await blobControl.ensureEditable(auth, req.params.entity);

            res.json(await blobControl.receive(auth, req.params.entity, req));
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/core/entity/:entity/blob/:blob', {
        name: 'Get Blob',
        group: 'CoreBlob',
        security: Auth.security('blob:read', { connection: true }),
        description: 'Get the metadata of a Blob - tokens also need read access to the Entity kind (event:read or device:read)',
        params: BlobParam,
        res: CoreBlobResponse,
    }, async (req, res) => {
        try {
            const auth = await Auth.is_auth(config, req);

            await blobControl.ensureAccess(auth, req.params.entity);

            res.json(await blobControl.from(req.params.entity, req.params.blob));
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.get('/core/entity/:entity/blob/:blob/raw', {
        name: 'Download Blob',
        group: 'CoreBlob',
        security: Auth.security({ resources: [AuthResourceAccess.CONNECTION, AuthResourceAccess.LAYER], scope: 'blob:read', token: true }),
        description: 'Download the content of a Blob - tokens also need read access to the Entity kind (event:read or device:read)',
        params: BlobParam,
        query: Type.Object({
            token: Type.Optional(Type.String()),
            download: Type.Optional(Type.Boolean({
                description: 'Set Content-Disposition to download the file - always set for types that are not a PNG, JPEG, WebP or GIF image',
            })),
        }),
    }, async (req, res) => {
        try {
            const auth = await Auth.is_auth(config, req);

            await blobControl.ensureAccess(auth, req.params.entity);

            const blob = await blobControl.from(req.params.entity, req.params.blob);
            const object = await S3.getObject(BlobControl.key(blob.id));

            const inline = BlobControl.inline(blob.mime);

            if (req.query.download || !inline) res.attachment(blob.name);

            res.set('Content-Type', inline ? blob.mime : 'application/octet-stream');
            res.set('Content-Length', String(blob.size));
            res.set('X-Content-Type-Options', 'nosniff');

            object.body.on('error', err => res.destroy(err));
            object.body.pipe(res);
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.patch('/core/entity/:entity/blob/:blob', {
        name: 'Update Blob',
        group: 'CoreBlob',
        security: Auth.security('blob:update', { connection: true }),
        description: 'Update the metadata of a Blob - tokens also need read access to the Entity kind (event:read or device:read)',
        params: BlobParam,
        body: CoreBlobPatch,
        res: CoreBlobResponse,
    }, async (req, res) => {
        try {
            const auth = await Auth.is_auth(config, req);

            await blobControl.ensureOwner(auth, req.params.entity, req.params.blob);

            res.json(await blobControl.update(req.params.blob, req.body));
        } catch (err) {
            Err.respond(err, res);
        }
    });

    await schema.delete('/core/entity/:entity/blob/:blob', {
        name: 'Delete Blob',
        group: 'CoreBlob',
        security: Auth.security('blob:delete', { connection: true }),
        description: 'Remove a Blob from a Core Entity, deleting its content once no Entity uses it - tokens also need read access to the Entity kind (event:read or device:read)',
        params: BlobParam,
        res: StandardResponse,
    }, async (req, res) => {
        try {
            const auth = await Auth.is_auth(config, req);

            await blobControl.ensureOwner(auth, req.params.entity, req.params.blob);

            await blobControl.unlink(req.params.entity, req.params.blob);

            res.json({ status: 200, message: 'Blob Deleted' });
        } catch (err) {
            Err.respond(err, res);
        }
    });
}

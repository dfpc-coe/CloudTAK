import { createHash, randomUUID } from 'node:crypto';
import { Transform } from 'node:stream';
import type { Readable } from 'node:stream';
import type { IncomingMessage } from 'node:http';
import { pipeline } from 'node:stream/promises';
import { Busboy } from '@fastify/busboy';
import type { Static } from '@sinclair/typebox';
import { sql } from 'drizzle-orm';
import type { InferSelectModel } from 'drizzle-orm';
import Err from '@openaddresses/batch-error';
import type { GenericListInput } from '@openaddresses/batch-generic';
import { AuthUser, AuthResourceAccess } from '../../../common/auth.js';
import type { AuthResource } from '../../../common/auth.js';
import S3 from '../../../common/aws/s3.js';
import type { CoreBlob } from '../../../common/schema.js';
import type { CoreBlobResponse, CoreBlobPatch } from '../../../common/types.js';
import EntityKindControl from './entity-kind.js';

type Row = InferSelectModel<typeof CoreBlob>;
type Item = Static<typeof CoreBlobResponse>;

/** Types a browser can render without executing anything they contain */
const INLINE_MIME = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

export default class BlobControl extends EntityKindControl {
    static key(id: string): string {
        return `blob/${id}`;
    }

    static inline(mime: string): boolean {
        return INLINE_MIME.has(mime);
    }

    /** Only the uploader, the creator of the Entity or an admin may change a Blob */
    async ensureOwner(auth: AuthUser | AuthResource, entityid: string, blobid: string): Promise<void> {
        const { entity, control, connection } = await this.entity(auth, entityid);
        await control.ensureEditable(auth, entity, connection);

        const blob = await this.config.models.CoreBlob.linked(entityid, blobid);

        if (control.isCreator(auth, entity, connection)) return;
        if (auth instanceof AuthUser && blob.username === auth.email) return;
        if (connection !== null && blob.connection === connection) return;

        throw new Err(403, null, 'Only the uploader of a Blob or the creator of its Entity may change it');
    }

    /** Replace the layer id with the Layer's id & name */
    async #hydrate(rows: Array<Row>): Promise<Array<Item>> {
        const ids = [...new Set(rows.map(r => r.layer).filter((id): id is number => id !== null))];

        const names = await this.config.models.Layer.names(ids);

        return rows.map(row => ({
            ...row,
            geometry: row.geometry as Item['geometry'],
            layer: row.layer !== null && names.has(row.layer) ? { id: row.layer, name: names.get(row.layer)! } : null,
        }));
    }

    async list(entity: string, query: Omit<GenericListInput, 'where'> & { filter: string }): Promise<{
        total: number;
        items: Array<Item>;
    }> {
        const list = await this.config.models.CoreBlob.filtered(entity, query);
        return { total: list.total, items: await this.#hydrate(list.items) };
    }

    async from(entity: string, blob: string): Promise<Item> {
        return (await this.#hydrate([await this.config.models.CoreBlob.linked(entity, blob)]))[0];
    }

    /** Store the file of a multipart/form-data request */
    async receive(auth: AuthUser | AuthResource, entity: string, req: IncomingMessage): Promise<Item> {
        const type = req.headers['content-type'];

        if (!type || !type.startsWith('multipart/form-data')) {
            throw new Err(400, null, 'Unsupported Content-Type');
        }

        const bb = new Busboy({
            headers: { 'content-type': type },
            limits: { files: 1 },
        });

        let body: Readable | undefined;

        try {
            return await new Promise<Item>((resolve, reject) => {
                bb.on('file', (_field, file, name, _encoding, mime) => {
                    body = file;

                    this.upload(auth, entity, {
                        name: name || 'Unnamed',
                        mime: mime.split(';')[0].trim().toLowerCase() || 'application/octet-stream',
                        body: file,
                    }).then(resolve, reject);
                });

                bb.on('finish', () => {
                    if (!body) reject(new Err(400, null, 'No file uploaded'));
                });

                bb.on('error', (err) => {
                    reject(new Err(400, err instanceof Error ? err : null, 'Invalid multipart upload'));
                });

                req.on('error', reject);

                req.pipe(bb);
            });
        } catch (err) {
            body?.destroy();

            // Drain what is left of the request so the client receives the error instead of a reset
            req.unpipe(bb);
            req.resume();

            throw err;
        }
    }

    /** Stream a file to S3 and record it against the Entity once it is fully stored */
    async upload(auth: AuthUser | AuthResource, entityid: string, file: { name: string; mime: string; body: Readable }): Promise<Item> {
        const { connection } = await this.entity(auth, entityid);

        const id = randomUUID();
        const hash = createHash('sha256');
        let size = 0;

        const meter = new Transform({
            transform(chunk: Buffer, _encoding, done) {
                hash.update(chunk);
                size += chunk.length;
                done(null, chunk);
            },
        });

        try {
            await Promise.all([
                pipeline(file.body, meter),
                S3.put(BlobControl.key(id), meter),
            ]);

            const row = await this.config.models.CoreBlob.generateLinked(entityid, {
                id,
                username: auth instanceof AuthUser ? auth.email : null,
                connection,
                layer: !(auth instanceof AuthUser) && auth.access === AuthResourceAccess.LAYER && typeof auth.id === 'number' ? auth.id : null,
                name: file.name,
                mime: file.mime,
                size,
                hash: hash.digest('hex'),
            });

            return (await this.#hydrate([row]))[0];
        } catch (err) {
            meter.destroy();

            await S3.del(BlobControl.key(id)).catch((cleanup) => {
                console.error(`not ok - failed to remove ${BlobControl.key(id)} after a failed upload:`, cleanup);
            });

            throw err;
        }
    }

    async update(blob: string, patch: Static<typeof CoreBlobPatch>): Promise<Item> {
        const row = await this.config.models.CoreBlob.commit(blob, {
            ...patch,
            updated: sql`Now()`,
        });

        return (await this.#hydrate([row]))[0];
    }

    /** Unlink a Blob from an Entity, deleting it once nothing links to it */
    async unlink(entity: string, blob: string): Promise<void> {
        await this.config.models.CoreBlob.unlink(entity, blob);

        for (const id of await this.config.models.CoreBlob.unlinked(blob)) {
            await this.delete(id);
        }
    }

    /** The object is removed first so a failure leaves a row for the retention task to retry */
    async delete(blob: string): Promise<void> {
        await S3.del(BlobControl.key(blob));
        await this.config.models.CoreBlob.delete(blob);
    }
}

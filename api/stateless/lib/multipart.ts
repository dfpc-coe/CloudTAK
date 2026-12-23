import { Busboy } from '@fastify/busboy';
import Err from '@openaddresses/batch-error';
import type { IncomingMessage } from 'node:http';
import type { Readable } from 'node:stream';

export type MultipartFile = {
    field: string;
    name: string;
    mime: string;
    body: Readable;
};

/**
 * Read the files of a multipart/form-data request, handing each one to onFile as it arrives
 *
 * Rejects with a 400 if the body is malformed or ends early, or with the error
 * of the first onFile call to fail. The rest of the request is then drained so
 * the client receives the error instead of a reset
 *
 * @returns the onFile results once the whole body has been read
 */
export default async function readMultipart<T>(
    req: IncomingMessage,
    limits: { files: number; fileSize?: number },
    onFile: (file: MultipartFile) => Promise<T> | T,
): Promise<T[]> {
    const type = req.headers['content-type'];

    if (!type || !type.startsWith('multipart/form-data')) {
        throw new Err(400, null, 'Unsupported Content-Type');
    }

    let bb: InstanceType<typeof Busboy>;
    try {
        bb = new Busboy({
            headers: { 'content-type': type },
            limits,
        });
    } catch (err) {
        throw new Err(400, err instanceof Error ? err : null, 'Malformed multipart upload');
    }

    const parts: Promise<T>[] = [];

    try {
        await new Promise<void>((resolve, reject) => {
            const malformed = (err: unknown) => {
                reject(new Err(400, err instanceof Error ? err : new Error(String(err)), 'Malformed multipart upload'));
            };

            bb.on('file', (field, body, name, _encoding, mime) => {
                body.on('error', malformed);

                const part = Promise.resolve().then(() => onFile({ field, name, mime, body }));
                part.catch(reject);
                parts.push(part);
            });

            bb.on('error', malformed);
            bb.on('finish', resolve);
            req.on('error', malformed);

            req.pipe(bb);
        });

        return await Promise.all(parts);
    } catch (err) {
        req.unpipe(bb);
        req.resume();

        throw err;
    }
}

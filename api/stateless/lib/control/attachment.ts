import os from 'node:os';
import path from 'node:path';
import { DataPackage } from '@tak-ps/node-cot';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import fs from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import S3 from '../../../common/aws/s3.js';
import Config from '../../../common/config.js';

export default class AttachmentControl {
    config: Config;

    constructor(config: Config) {
        this.config = config;
    }

    /**
     * Write an upload to a temp file so the size is known before forwarding it
     * @returns the staged file - call cleanup() once finished with it
     */
    async stage(body: Readable): Promise<{
        path: string;
        size: number;
        cleanup: () => Promise<void>;
    }> {
        const dir = await mkdtemp(path.join(os.tmpdir(), 'cloudtak-upload-'));
        const file = path.join(dir, 'upload');
        const cleanup = () => rm(dir, { recursive: true, force: true });

        try {
            await pipeline(body, fs.createWriteStream(file, { flags: 'wx', mode: 0o600 }));

            const { size } = fs.statSync(file);

            return { path: file, size, cleanup };
        } catch (err) {
            await cleanup();
            throw err;
        }
    }

    async upload(name: string, body: Readable): Promise<{
        hash: string;
    }> {
        const dir = await mkdtemp(path.join(os.tmpdir(), 'cloudtak-upload-'));
        const file = path.join(dir, 'upload');

        try {
            await pipeline(body, fs.createWriteStream(file, { flags: 'wx', mode: 0o600 }));

            const hash = await DataPackage.hash(file);

            await S3.put(
                `attachment/${hash}/${name}`,
                fs.createReadStream(file),
            );

            return { hash };
        } finally {
            await rm(dir, { recursive: true, force: true });
        }
    }
}

import os from 'node:os';
import fs from 'node:fs';
import type { Import, ImportList } from './src/types.js';
import EventEmitter from 'node:events';
import { Worker } from 'node:worker_threads';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import jwt from 'jsonwebtoken';
import { fetch } from '@tak-ps/node-safeurl';
import { segment } from './src/segment.ts';
import { reapChildren } from './src/utils.ts';

/**
 * How long a worker's user-scoped token stays valid. It must outlast the
 * longest import, since the worker calls back to the API throughout the job,
 * while bounding how long a leaked worker token can be replayed.
 */
const USER_TOKEN_TTL = '6h';

/** Longest an import may run before its worker is stopped */
const JOB_TIMEOUT = 6 * 60 * 60 * 1000;

export default class WorkerPool extends EventEmitter {
    interval: NodeJS.Timeout;

    isClosing = false;

    api: string;
    secret: string;

    bucket: string;

    timeout: number;

    maxWorkers: number;
    workers: Set<{
        worker: Worker;
        job: Import;
        slot: number;
    }>;

    constructor(opts: {
        api: string;
        secret: string;
        bucket: string;
        interval: number;

        maxWorkers?: number;
        timeout?: number;
    }) {
        super();

        this.timeout = opts.timeout || JOB_TIMEOUT;

        this.maxWorkers = opts.maxWorkers || os.availableParallelism();
        console.log(`ok - Worker Pool started with ${this.maxWorkers} workers`);

        this.api = opts.api;
        this.secret = opts.secret;

        this.bucket = opts.bucket;

        this.workers = new Set();

        // TODO monitor for SIGKILL? (check ECS docs) and return tasks on deployment

        this.interval = setInterval(async () => {
            // Don't pick up new work if we are already maxed out
            if (this.workers.size >= this.maxWorkers) return;

            try {
                const jobs = await this.poll(this.maxWorkers - this.workers.size);

                for (let job of jobs) {
                    job = await this.lock(job.id);

                    // import.meta.url is index.ts in dev/test and index.js once compiled to dist/;
                    // match the sibling worker entrypoint's extension either way.
                    const commsExt = import.meta.url.endsWith('.ts') ? 'ts' : 'js';
                    const worker = new Worker(new URL(`./src/comms.${commsExt}`, import.meta.url));
                    worker.on('error', (err) => {
                        console.error(`Worker Thread Error (Import ${job.id}):`, err);
                    });
                    const locked = { job, worker, slot: this.slot() };
                    let settled = false;
                    let timedOut = false;
                    let tmpdir: string | undefined;

                    const timer = setTimeout(() => {
                        timedOut = true;
                        console.error(`Import: ${job.id} - exceeded the ${this.timeout}ms time limit`);
                        reapChildren(locked.slot);
                        void worker.terminate();
                    }, this.timeout);

                    worker.on('exit', async (code) => {
                        clearTimeout(timer);

                        if (settled || this.isClosing) return;

                        reapChildren(locked.slot);

                        if (tmpdir) await fs.promises.rm(tmpdir, { recursive: true, force: true }).catch(() => undefined);

                        try {
                            await this.error(job.id, timedOut
                                ? `Import exceeded the time limit of ${Math.round(this.timeout / 60000)} minutes`
                                : `Import worker exited unexpectedly (code ${code})`);
                        } catch (err) {
                            console.error(`Import ${job.id} - failed to handle Job Finalization`, err);
                        }

                        this.workers.delete(locked);
                    });

                    worker.on('message', async (message) => {
                        if (message.type === 'tmpdir') {
                            tmpdir = message.tmpdir;
                            return;
                        }

                        clearTimeout(timer);
                        settled = true;

                        try {
                            if (message.type === 'success') {
                                await this.success(job.id);
                                console.log(`Import: ${job.id} - completed successfully`);
                            } else if (message.type === 'error') {
                                await this.error(job.id, message.error instanceof Error ? message.error.message : String(message.error));
                            } else {
                                console.error(`Import: ${job.id} -`, message);
                            }
                        } catch (err) {
                            console.error(`Import ${job.id} - failed to handle Job Finalization`, err);
                        }

                        void worker.terminate();

                        this.workers.delete(locked);
                    });

                    this.workers.add(locked);

                    this.emit('job', job);

                    locked.worker.postMessage({
                        job: job,
                        api: this.api,
                        bucket: this.bucket,
                        slot: locked.slot,
                        // A worker reads untrusted uploaded files, so it is never
                        // given the signing secret. It receives a token scoped to
                        // the job's user that expires, instead of a credential that
                        // could sign a token for any user at any access level.
                        token: jwt.sign(
                            { access: 'user', email: job.username },
                            this.secret,
                            { expiresIn: USER_TOKEN_TTL },
                        ),
                    });
                }
            } catch (err) {
                console.error('error - Failed to poll for new work:', err);
            }
        }, opts.interval);
    }

    /** Lowest slot not held by a running worker */
    slot(): number {
        const used = new Set(Array.from(this.workers, locked => locked.slot));

        let slot = 0;
        while (used.has(slot)) slot++;
        return slot;
    }

    async success(importid: string): Promise<boolean> {
        const res = await fetch(new URL(`/api/import/${segment(importid)}`, this.api), {
            safeUrlAllow: [this.api],
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer etl.${jwt.sign({ access: 'import', id: importid, internal: true }, this.secret)}`,
            },
            body: JSON.stringify({
                status: 'Success',
            }),
        });

        if (!res.ok) throw new Error(await res.text());

        return true;
    }

    async lock(importid: string): Promise<Import> {
        const res = await fetch(new URL(`/api/import/${segment(importid)}`, this.api), {
            safeUrlAllow: [this.api],
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer etl.${jwt.sign({ access: 'import', id: importid, internal: true }, this.secret)}`,
            },
            body: JSON.stringify({
                status: 'Running',
            }),
        });

        if (!res.ok) throw new Error(await res.text());

        return await res.json() as Import;
    }

    async error(
        importid: string,
        error: string,
    ): Promise<boolean> {
        const res = await fetch(new URL(`/api/import/${segment(importid)}`, this.api), {
            safeUrlAllow: [this.api],
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer etl.${jwt.sign({ access: 'import', id: importid, internal: true }, this.secret)}`,
            },
            body: JSON.stringify({
                status: 'Fail',
                error: error,
            }),
        });

        if (!res.ok) throw new Error(await res.text());

        return true;
    }

    /**
     * Poll the CloudTAK API To look for new work
     *
     * @param jobs Number of Job Slots available
     */
    async poll(jobs: number): Promise<Array<Import>> {
        if (jobs === 0) return [];

        const url = new URL(`/api/import`, this.api);

        url.searchParams.set('limit', String(jobs));
        url.searchParams.set('status', 'Pending');

        const res = await fetch(url, {
            safeUrlAllow: [this.api],
            method: 'GET',
            headers: {
                Authorization: `Bearer etl.${jwt.sign({ access: 'import', internal: true }, this.secret)}`,
            },
        });

        if (!res.ok) throw new Error(await res.text());

        const json = await res.json() as ImportList;
        return json.items;
    }

    async close(): Promise<void> {
        this.isClosing = true;

        clearInterval(this.interval);

        await Promise.all(
            Array.from(this.workers)
                .map(({ worker }) => {
                    return new Promise<void>((resolve) => {
                        worker.on('exit', () => resolve());
                        void worker.terminate();
                    });
                }),
        );
    }
}

const isMainModule = process.argv[1]
    ? path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
    : false;

if (isMainModule) {
    if (!process.env.SigningSecret) throw new Error('SigningSecret environment variable is required');
    if (!process.env.ASSET_BUCKET) throw new Error('ASSET_BUCKET environment variable is required');

    new WorkerPool({
        api: process.env.API_URL || 'http://localhost:5001',
        secret: process.env.SigningSecret,
        bucket: process.env.ASSET_BUCKET,
        interval: 1000,
    });

    // The pool keeps the secret in memory; worker threads share this process's
    // environment but not its heap, so removing it here keeps the secret out of
    // reach of the threads that read uploaded files and of any child process.
    delete process.env.SigningSecret;
}

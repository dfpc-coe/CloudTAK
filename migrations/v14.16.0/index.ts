import { parseArgs } from 'node:util';
import {
    S3Client,
    ListObjectsV2Command,
    CopyObjectCommand,
    DeleteObjectCommand,
    HeadObjectCommand,
    CreateMultipartUploadCommand,
    UploadPartCopyCommand,
    CompleteMultipartUploadCommand,
    AbortMultipartUploadCommand,
} from '@aws-sdk/client-s3';
import type { S3ClientConfig, ListObjectsV2CommandOutput } from '@aws-sdk/client-s3';
import { STSClient, GetCallerIdentityCommand } from '@aws-sdk/client-sts';

const config: S3ClientConfig = {};

if (process.env.AWS_S3_Endpoint) {
    if (!process.env.AWS_S3_AccessKeyId || !process.env.AWS_S3_SecretAccessKey) {
        throw new Error('Cannot use custom S3 Endpoint without providing AWS_S3_AccessKeyId & AWS_S3_SecretAccessKey');
    }

    config.endpoint = process.env.AWS_S3_Endpoint;
    config.forcePathStyle = true;
    config.requestChecksumCalculation = 'WHEN_REQUIRED';
    config.responseChecksumValidation = 'WHEN_REQUIRED';
    config.credentials = {
        accessKeyId: process.env.AWS_S3_AccessKeyId,
        secretAccessKey: process.env.AWS_S3_SecretAccessKey,
    };
}

const s3 = new S3Client(config);

// A single CopyObject request is limited to 5 GB
const COPY_LIMIT = Number(process.env.COPY_LIMIT) || 5 * 1024 ** 3;
const PART_SIZE = Number(process.env.PART_SIZE) || 1024 ** 3;

async function* list(bucket: string, prefix: string, delimiter?: string): AsyncGenerator<{ key: string; size: number }> {
    let ContinuationToken: string | undefined = undefined;

    do {
        const res: ListObjectsV2CommandOutput = await s3.send(new ListObjectsV2Command({
            Bucket: bucket,
            Prefix: prefix,
            Delimiter: delimiter,
            ContinuationToken,
        }));

        if (delimiter) {
            for (const common of res.CommonPrefixes ?? []) {
                if (common.Prefix) yield { key: common.Prefix, size: 0 };
            }
        } else {
            for (const object of res.Contents ?? []) {
                if (object.Key) yield { key: object.Key, size: object.Size ?? 0 };
            }
        }

        ContinuationToken = res.IsTruncated ? res.NextContinuationToken : undefined;
    } while (ContinuationToken);
}

function canonical(username: string): string {
    return username.trim().toLowerCase();
}

async function copy(bucket: string, key: string, dest: string, size: number): Promise<void> {
    const CopySource = `${bucket}/${key.split('/').map(encodeURIComponent).join('/')}`;

    if (size <= COPY_LIMIT) {
        await s3.send(new CopyObjectCommand({ Bucket: bucket, CopySource, Key: dest }));
        return;
    }

    const head = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));

    const { UploadId } = await s3.send(new CreateMultipartUploadCommand({
        Bucket: bucket,
        Key: dest,
        ContentType: head.ContentType,
        ContentDisposition: head.ContentDisposition,
        ContentEncoding: head.ContentEncoding,
        CacheControl: head.CacheControl,
        Metadata: head.Metadata,
    }));

    try {
        const Parts: Array<{ ETag?: string; PartNumber: number }> = [];

        for (let start = 0; start < size; start += PART_SIZE) {
            const PartNumber = Parts.length + 1;

            const res = await s3.send(new UploadPartCopyCommand({
                Bucket: bucket,
                Key: dest,
                UploadId,
                PartNumber,
                CopySource,
                CopySourceRange: `bytes=${start}-${Math.min(start + PART_SIZE, size) - 1}`,
            }));

            Parts.push({ ETag: res.CopyPartResult?.ETag, PartNumber });
        }

        await s3.send(new CompleteMultipartUploadCommand({
            Bucket: bucket,
            Key: dest,
            UploadId,
            MultipartUpload: { Parts },
        }));
    } catch (err) {
        await s3.send(new AbortMultipartUploadCommand({ Bucket: bucket, Key: dest, UploadId }));
        throw err;
    }
}

async function main(bucket: string, opts: { dryrun: boolean; keep: boolean }): Promise<void> {
    const legacy: Array<string> = [];

    for await (const { key: prefix } of list(bucket, 'profile/', '/')) {
        const username = prefix.slice('profile/'.length, -1);
        if (username !== canonical(username)) legacy.push(username);
    }

    console.error(`ok - ${legacy.length} profile prefixes are not lowercase`);

    let moved = 0;
    let failed = 0;

    for (const username of legacy) {
        const from = `profile/${username}/`;
        const to = `profile/${canonical(username)}/`;

        const objects: Array<{ key: string; size: number }> = [];
        for await (const object of list(bucket, from)) objects.push(object);

        for (const { key, size } of objects) {
            const dest = to + key.slice(from.length);

            console.error(`ok - ${opts.keep ? 'copy' : 'move'} ${key} => ${dest}`);
            if (opts.dryrun) continue;

            try {
                await copy(bucket, key, dest, size);

                if (!opts.keep) {
                    await s3.send(new DeleteObjectCommand({
                        Bucket: bucket,
                        Key: key,
                    }));
                }

                moved++;
            } catch (err) {
                failed++;
                console.error(`not ok - ${key}: ${err instanceof Error ? err.message : String(err)}`);
            }
        }
    }

    console.error(`ok - ${moved} objects ${opts.keep ? 'copied' : 'moved'}, ${failed} failed`);

    if (failed) process.exitCode = 1;
}

/** The bucket of a CloudFormation deployed stack is named tak-cloudtak-<Environment>-<account>-<region> */
async function environmentBucket(environment: string): Promise<string> {
    const identity = await new STSClient({}).send(new GetCallerIdentityCommand({}));

    return `tak-cloudtak-${environment}-${identity.Account}-${await s3.config.region()}`;
}

const args = parseArgs({
    allowPositionals: true,
    options: {
        'dryrun': { type: 'boolean', default: false },
        'dry-run': { type: 'boolean', default: false },
        'keep': { type: 'boolean', default: false },
    },
});

let bucket = args.positionals[0] || process.env.ASSET_BUCKET;

if (args.positionals.length > 1 || (bucket && bucket.startsWith('-'))) {
    console.error('Usage: npx tsx index.ts [s3 bucket] [--dry-run] [--keep]');
    console.error('The bucket defaults to ASSET_BUCKET, then to the bucket of the stack named by Environment');
    process.exit(1);
}

if (!bucket && process.env.Environment) bucket = await environmentBucket(process.env.Environment);

if (!bucket) {
    console.error('not ok - provide an S3 bucket, or set ASSET_BUCKET or Environment');
    process.exit(1);
}

console.error(`ok - bucket: ${bucket}`);

await main(bucket, {
    dryrun: args.values.dryrun || args.values['dry-run'],
    keep: args.values.keep,
});

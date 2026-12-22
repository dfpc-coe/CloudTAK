## CloudTAK v14.16.0 Migration Guide

Usernames are case insensitive as of v14.16.0. Every Profile is stored under its lowercase
username and Profiles that differed only by case are merged by the database migration that
runs automatically when the new version starts.

User uploads are stored in S3 under `profile/<username>/`, which the database migration cannot
move. This script moves every `profile/<username>/` prefix that is not lowercase to its
lowercase form. It is safe to run more than once.

- Perform a backup of your current CloudTAK instance including the S3 `profile/` directory before proceeding with the migration.
- Install the migration script dependencies by running:

```bash
npm install
```

- Ensure you have AWS credentials configured in your environment. For a non-AWS S3 store set
  `AWS_S3_Endpoint`, `AWS_S3_AccessKeyId` & `AWS_S3_SecretAccessKey` as they are set for the API.
- The bucket may be omitted when `ASSET_BUCKET` is set, or when `Environment` names a CloudFormation
  deployed stack (ie: `export Environment=cotak-prod`), in which case its bucket is derived from
  your AWS account & region.
- Preview the changes:

```bash
npx tsx index.ts <s3 bucket> --dry-run
```

- Before deploying, copy the files to their new location, leaving the originals in place so
  that the running version continues to work:

```bash
npx tsx index.ts <s3 bucket> --keep
```

- Deploy v14.16.0 using your preferred method
- Run the script again to pick up anything uploaded in the meantime and remove the originals:

```bash
npx tsx index.ts <s3 bucket>
```

Objects larger than 5 GB are copied in parts with a multipart upload.

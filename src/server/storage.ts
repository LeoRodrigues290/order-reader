import { CreateBucketCommand, GetObjectCommand, HeadBucketCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { config } from './config.ts';

const s3 = new S3Client({
    endpoint: config.s3.endpoint,
    // The local copy of S3 has one address for all buckets.
    forcePathStyle: config.s3.endpoint !== undefined,
});
const Bucket = config.s3.bucket;

/** Only for the local copy of S3. On AWS, the bucket must exist. */
export async function prepareStorage(): Promise<void> {
    if (!config.s3.endpoint) return;
    try {
        await s3.send(new HeadBucketCommand({ Bucket }));
    } catch {
        await s3.send(new CreateBucketCommand({ Bucket }));
    }
}

export async function saveFile(key: string, content: Buffer): Promise<void> {
    await s3.send(new PutObjectCommand({ Bucket, Key: key, Body: content, ContentType: 'application/pdf' }));
}

export async function loadFile(key: string): Promise<Uint8Array> {
    const { Body } = await s3.send(new GetObjectCommand({ Bucket, Key: key }));
    return Body!.transformToByteArray();
}

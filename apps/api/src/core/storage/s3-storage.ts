import { type Readable } from 'node:stream';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { Upload } from '@aws-sdk/lib-storage';
import { assertStorageKey, type Storage } from './storage.js';

export interface S3Options {
  endpoint?: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle: boolean;
  /** Longest wait for a response, and longest silence while a body is transferred. */
  timeoutMs?: number;
}

const TIMEOUT_MS = 60_000;
const CONNECT_TIMEOUT_MS = 5_000;
/** Each part under way is 5 MB of memory. */
const PARTS_AT_ONCE = 2;

export class S3Storage implements Storage {
  private readonly client: S3Client;
  private readonly bucket: string;

  constructor({
    bucket,
    accessKeyId,
    secretAccessKey,
    timeoutMs = TIMEOUT_MS,
    ...options
  }: S3Options) {
    this.bucket = bucket;
    this.client = new S3Client({
      ...options,
      credentials: { accessKeyId, secretAccessKey },
      requestHandler: {
        connectionTimeout: CONNECT_TIMEOUT_MS,
        requestTimeout: timeoutMs,
        throwOnRequestTimeout: true,
        socketTimeout: timeoutMs,
      },
    });
  }

  async put(key: string, content: Readable): Promise<void> {
    const params = { ...this.target(key), Body: content };
    await new Upload({ client: this.client, params, queueSize: PARTS_AT_ONCE }).done();
  }

  async get(key: string): Promise<Readable> {
    const { Body } = await this.client.send(new GetObjectCommand(this.target(key)));
    return Body as Readable;
  }

  async size(key: string): Promise<number | null> {
    try {
      const head = await this.client.send(new HeadObjectCommand(this.target(key)));
      return head.ContentLength ?? null;
    } catch (error) {
      if ((error as { name?: string }).name === 'NotFound') return null;
      throw error;
    }
  }

  async delete(key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand(this.target(key)));
  }

  private target(key: string) {
    assertStorageKey(key);
    return { Bucket: this.bucket, Key: key };
  }
}

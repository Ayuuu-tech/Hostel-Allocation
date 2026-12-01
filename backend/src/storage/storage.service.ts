import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { DeleteObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export const DEFAULT_UPLOAD_DIR = path.resolve(__dirname, '../../../uploads');

/**
 * Object storage for tour panoramas and complaint photos.
 * - STORAGE_DRIVER=local (dev): files under UPLOAD_DIR, served by the API at /uploads.
 * - STORAGE_DRIVER=s3 (Docker/production): an S3-compatible bucket such as MinIO.
 * Keys are random UUIDs, so URLs can't be guessed.
 */
@Injectable()
export class StorageService {
  private readonly log = new Logger(StorageService.name);
  private readonly driver: 'local' | 's3';
  private readonly s3?: S3Client;

  constructor(private readonly config: ConfigService) {
    this.driver = config.get('STORAGE_DRIVER') === 's3' ? 's3' : 'local';
    if (this.driver === 's3') {
      this.s3 = new S3Client({
        endpoint: config.getOrThrow('S3_ENDPOINT'),
        region: config.get('S3_REGION', 'us-east-1'),
        forcePathStyle: true,
        credentials: { accessKeyId: config.getOrThrow('S3_ACCESS_KEY'), secretAccessKey: config.getOrThrow('S3_SECRET_KEY') },
      });
    }
  }

  get uploadDir() {
    return this.config.get<string>('UPLOAD_DIR') || DEFAULT_UPLOAD_DIR;
  }

  private get publicBase() {
    if (this.driver === 's3') {
      return `${this.config.get('S3_PUBLIC_URL') || this.config.get('S3_ENDPOINT')}/${this.config.getOrThrow('S3_BUCKET')}`;
    }
    return `${this.config.get('PUBLIC_API_URL', 'http://localhost:4000')}/uploads`;
  }

  /** Stores the file and returns its public URL. */
  async put(key: string, body: Buffer, contentType: string): Promise<string> {
    if (this.driver === 's3') {
      await this.s3!.send(new PutObjectCommand({ Bucket: this.config.getOrThrow('S3_BUCKET'), Key: key, Body: body, ContentType: contentType, CacheControl: 'public, max-age=31536000, immutable' }));
    } else {
      const file = path.join(this.uploadDir, key);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, body);
    }
    return `${this.publicBase}/${key}`;
  }

  /** Deletes a file previously returned by put(). Ignores URLs that aren't ours. Never throws. */
  async remove(url: string | null | undefined) {
    if (!url?.startsWith(`${this.publicBase}/`)) return;
    const key = url.slice(this.publicBase.length + 1);
    if (key.includes('..')) return;
    try {
      if (this.driver === 's3') await this.s3!.send(new DeleteObjectCommand({ Bucket: this.config.getOrThrow('S3_BUCKET'), Key: key }));
      else await rm(path.join(this.uploadDir, key), { force: true });
    } catch (e) {
      this.log.warn(`could not delete ${key}: ${e}`);
    }
  }
}

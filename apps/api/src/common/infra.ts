// The cache, queue and file plugins the api and the worker share. Without Redis or a bucket (tests, a
// first local run) jobs run in memory and files go to local disk.
import { bullmq } from '@temenosjs/bullmq';
import { redis } from '@temenosjs/redis';
import { s3 } from '@temenosjs/s3';
import { Elysia } from 'elysia';
import { env } from '../config/env';

const none = (name: string) => new Elysia({ name });

// Redis also holds the cache, so idempotency keys and rate limits hold across instances (adr/0137).
export const cache = env.REDIS_URL
  ? redis({ url: env.REDIS_URL, prefix: 'pageloom:' })
  : none('memory-cache');

/** BullMQ on Redis; `process: false` adds jobs and runs none, for an api beside a worker. */
export const queue = (options: { process: boolean }) =>
  env.REDIS_URL
    ? bullmq({ url: env.REDIS_URL, prefix: 'pageloom', process: options.process })
    : none('no-queue');

export const files = env.S3_BUCKET
  ? s3({
      bucket: env.S3_BUCKET,
      region: env.S3_REGION,
      ...(env.S3_ENDPOINT && { endpoint: env.S3_ENDPOINT }),
    })
  : none('local-files');

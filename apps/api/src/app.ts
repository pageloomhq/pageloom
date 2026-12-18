import { betterAuth } from '@temenosjs/better-auth';
import { bullmq } from '@temenosjs/bullmq';
import { drizzle } from '@temenosjs/drizzle';
import { redis } from '@temenosjs/redis';
import { s3 } from '@temenosjs/s3';
import { Elysia } from 'elysia';
import { createApp, tenantFromPath } from 'temenos';
import { auth } from './auth/auth';
import { auditContext } from './common/audit';
import { env } from './config/env';
import { db } from './database/db';
import { auditRoutes } from './modules/audit/audit.routes';
import { creditsAdminRoutes, creditsRoutes } from './modules/credits/credits.routes';
import { generateRoutes } from './modules/generate/generate.routes';
import { jobsRoutes } from './modules/jobs/jobs.routes';
import { templatesRoutes } from './modules/templates/templates.routes';
import { webhooksRoutes } from './modules/webhooks/webhooks.routes';
import { workspacesRoutes } from './modules/workspaces/workspaces.routes';

// Without Redis or a bucket (tests, a first local run) jobs run in memory and files go to local disk.
const none = (name: string) => new Elysia({ name });
// Redis also holds the cache, so idempotency keys and rate limits hold across instances (adr/0137).
const cache = env.REDIS_URL
  ? redis({ url: env.REDIS_URL, prefix: 'pageloom:' })
  : none('memory-cache');
const queue = env.REDIS_URL ? bullmq({ url: env.REDIS_URL, prefix: 'pageloom' }) : none('no-queue');
const files = env.S3_BUCKET
  ? s3({
      bucket: env.S3_BUCKET,
      region: env.S3_REGION,
      ...(env.S3_ENDPOINT && { endpoint: env.S3_ENDPOINT }),
    })
  : none('local-files');

// Plugins go first, then the modules (`tmn gen module <name>` adds them below).
export const app = createApp({
  docs: { title: 'Pageloom API' },
  // The workspace in `/v1/workspaces/:workspaceId/...` is the client's word: `workspaceAccess()`, the
  // guard on every such route, checks membership before anything else runs.
  tenant: tenantFromPath('/v1/workspaces'),
  security: { rateLimit: { max: env.RATE_LIMIT_PER_MINUTE, per: '1m' } },
})
  .use(auditContext)
  .use(drizzle(db, { tenant: { rls: true } }))
  .use(betterAuth(auth))
  .use(cache)
  .use(queue)
  .use(files)
  .use(workspacesRoutes)
  .use(templatesRoutes)
  .use(generateRoutes)
  .use(jobsRoutes)
  .use(creditsRoutes)
  .use(creditsAdminRoutes)
  .use(auditRoutes)
  .use(webhooksRoutes);

// The type the frontend imports for a typed client.
export type App = typeof app;

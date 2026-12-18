import { betterAuth } from '@temenosjs/better-auth';
import { bullmq } from '@temenosjs/bullmq';
import { drizzle } from '@temenosjs/drizzle';
import { s3 } from '@temenosjs/s3';
import { Elysia } from 'elysia';
import { createApp } from 'temenos';
import { auth } from './auth/auth';
import { workspaceFromPath } from './common/workspace-tenant';
import { env } from './config/env';
import { db } from './database/db';
import { generateRoutes } from './modules/generate/generate.routes';
import { jobsRoutes } from './modules/jobs/jobs.routes';
import { templatesRoutes } from './modules/templates/templates.routes';
import { workspacesRoutes } from './modules/workspaces/workspaces.routes';

// Without Redis or a bucket (tests, a first local run) jobs run in memory and files go to local disk.
const none = (name: string) => new Elysia({ name });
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
  tenant: workspaceFromPath,
})
  .use(drizzle(db, { tenant: { rls: true } }))
  .use(betterAuth(auth))
  .use(queue)
  .use(files)
  .use(workspacesRoutes)
  .use(templatesRoutes)
  .use(generateRoutes)
  .use(jobsRoutes);

// The type the frontend imports for a typed client.
export type App = typeof app;

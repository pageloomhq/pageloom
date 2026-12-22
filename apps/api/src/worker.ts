// The render worker: runs the jobs the api adds (`RUN_JOBS=false` there) and the crons, and serves only
// `/health`, `/ready` and `/metrics`. Same jobs, same queue prefix as the api (adr/0136).
import { drizzle } from '@temenosjs/drizzle';
import { createApp, logger } from 'temenos';
import { mockMail } from './common/delivery/mock-mail';
import { cache, files, queue } from './common/infra';
import { outboxCleanupCron } from './common/outbox';
import { env } from './config/env';
import { db } from './database/db';
import { outboxEvents } from './database/schema';
import { archiveSweepCron } from './modules/archive/archive.service';
import { sealAuditLog } from './modules/audit/audit.service';
import { billingSweep } from './modules/billing/billing.service';
import { refundJob } from './modules/credits/credits.service';
import { deliverJob } from './modules/deliveries/deliveries.service';
import { failStuckJobsCron, renderJob } from './modules/jobs/jobs.service';
import { rumCleanupCron } from './modules/rum/rum.service';
import { scheduleCron } from './modules/schedules/schedules.service';
import { deliverWebhook, requeueDeliveriesCron } from './modules/webhooks/webhooks.service';

export const worker = createApp({ docs: { enabled: false }, ops: { metrics: true } })
  .use(drizzle(db, { tenant: { rls: true }, outbox: outboxEvents }))
  .use(cache)
  .use(queue({ process: true }))
  .use(files)
  .use(outboxCleanupCron)
  // Delivery mail (adr/0169): mocked until mail goes live, like the api.
  .use(mockMail())
  .use(renderJob)
  .use(refundJob)
  .use(deliverJob)
  .use(deliverWebhook)
  .use(requeueDeliveriesCron)
  .use(sealAuditLog)
  .use(failStuckJobsCron)
  .use(rumCleanupCron)
  .use(billingSweep)
  .use(scheduleCron)
  .use(archiveSweepCron);

if (import.meta.main) {
  if (!env.REDIS_URL)
    throw new Error('The worker needs REDIS_URL: without a queue there is nothing to run.');
  worker.listen(env.WORKER_PORT, () => logger.info('worker started', { port: env.WORKER_PORT }));
}

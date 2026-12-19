import { rumMetric } from '@pageloom/db';
import { lt } from 'drizzle-orm';
import { cron, type Static } from 'temenos';
import { db } from '../../database/db';
import type { RumBeacon } from './rum.schema';

/** Samples are kept this long, then deleted by the cleanup cron. */
export const RUM_RETENTION_DAYS = 90;

export const rumService = {
  /** Stores a beacon's samples; nothing about the user or their documents is in them. */
  async record(beacon: Static<typeof RumBeacon>) {
    await db.insert(rumMetric).values(
      beacon.samples.map((sample) => ({
        id: Bun.randomUUIDv7(),
        name: sample.name,
        value: sample.value,
        rating: sample.rating ?? null,
        route: sample.route,
        device: beacon.device,
        release: beacon.release,
      })),
    );
    return { accepted: beacon.samples.length };
  },

  /** Deletes samples older than the retention period; returns how many went. */
  async cleanup(now = new Date()) {
    const before = new Date(now.getTime() - RUM_RETENTION_DAYS * 24 * 60 * 60 * 1000);
    const gone = await db
      .delete(rumMetric)
      .where(lt(rumMetric.createdAt, before))
      .returning({ id: rumMetric.id });
    return gone.length;
  },
};

export const rumCleanupCron = cron('rum-cleanup', '30 3 * * *', async function cleanRum() {
  await rumService.cleanup();
});

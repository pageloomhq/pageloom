// Real-user monitoring for the studio (build item 4.1, adr/0152): one row per measured moment, from the
// browser's beacon. No user, workspace, template or document content: only the metric, its value, the
// route pattern and a coarse device class. Not tenant data, so no row-level security; rows older than
// 90 days are deleted by the `rum-cleanup` cron and never changed otherwise.
import { doublePrecision, index, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

export const rumMetric = pgTable(
  'rum_metric',
  {
    id: text('id').primaryKey(),
    /** A web vital (`LCP`, `INP`, `CLS`, `FCP`, `TTFB`) or a studio stage (`studio.usable`, ...). */
    name: text('name').notNull(),
    /** Milliseconds, except CLS (a unitless score). */
    value: doublePrecision('value').notNull(),
    /** `good`, `needs-improvement` or `poor` where the metric has thresholds. */
    rating: text('rating'),
    /** The route pattern, such as `/templates/$templateId`; never a filled-in path. */
    route: text('route').notNull(),
    /** `desktop`, `tablet` or `phone`, from the screen width. */
    device: text('device').notNull(),
    /** The studio build that sent it. */
    release: text('release').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (t) => [
    index('rum_metric_name_idx').on(t.name, t.createdAt),
    // The daily cleanup deletes by age alone.
    index('rum_metric_created_idx').on(t.createdAt),
  ],
);

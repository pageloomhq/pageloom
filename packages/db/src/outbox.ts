import { outboxTable } from '@temenosjs/drizzle';

/**
 * temenos's outbox: jobs added and events emitted inside a transaction, stored with its data and
 * delivered after the commit (adr/0238). Only ids and codes are ever in a payload. It has a
 * `tenant_id` but no row-level security: the relay reads every workspace's rows, and no app code
 * queries it.
 */
export const outboxEvents = outboxTable();

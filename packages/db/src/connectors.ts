// Data connectors (7.x, adr/0223): a saved place a workspace's records come from instead of sending
// JSON: a web link (JSON, CSV or .xlsx, with an optional secret header), an Airtable table, or a
// Google Sheets tab shared by link. Jobs and schedules name one.
import { tenantId, tenantPolicy } from '@temenosjs/drizzle/columns';
import { index, jsonb, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { organization, user } from './auth';

const time = (name: string) => timestamp(name, { withTimezone: true });

/** Settings of a connector, never secrets: `secret` holds those, encrypted. */
export type ConnectorConfig =
  | {
      kind: 'link';
      /** https link answering JSON records (a list or `{ records }`), CSV or .xlsx. */
      url: string;
      /** The header the secret is sent in, such as `Authorization`; null sends none. */
      header: string | null;
    }
  | {
      kind: 'airtable';
      /** Base ID, such as `appXXXXXXXXXXXXXX`. */
      base: string;
      /** Table name or ID. */
      table: string;
      /** View name or ID; null reads the whole table. */
      view: string | null;
    }
  | {
      kind: 'google-sheets';
      /** Spreadsheet ID from its link. */
      spreadsheet: string;
      /** Tab ID (`gid`); 0 is the first tab. */
      gid: string;
    };

export const dataConnector = pgTable(
  'data_connector',
  {
    id: text('id').primaryKey(),
    tenantId: tenantId().references(() => organization.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    /** `link`, `airtable` or `google-sheets`. */
    kind: text('kind').notNull(),
    config: jsonb('config').$type<ConnectorConfig>().notNull(),
    /** Encrypted: the header value of a link, or the Airtable token; null when none. */
    secret: text('secret'),
    /** The last read's failure, `{ code, message }`, cleared by a success. */
    lastError: jsonb('last_error').$type<{ code: string; message: string }>(),
    lastReadAt: time('last_read_at'),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: time('created_at').notNull().defaultNow(),
  },
  (t) => [index('data_connector_tenant_idx').on(t.tenantId, t.createdAt), tenantPolicy()],
).enableRLS();

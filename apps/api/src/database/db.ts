import { SQL } from 'bun';
import { drizzle } from 'drizzle-orm/bun-sql';
import { database } from 'temenos';
import { env } from '../config/env';
import * as schema from './schema';

// `database()` makes every query join the open `transaction()` automatically.
// A stuck statement or an open transaction left idle ends instead of holding a connection; temenos answers
// a statement timeout with 503 DATABASE_TIMEOUT (temenos 1.6).
const client = new SQL(env.DATABASE_URL, {
  max: 10,
  connection: { statement_timeout: '30s', idle_in_transaction_session_timeout: '60s' },
});
export const db = database(drizzle({ client, schema }));

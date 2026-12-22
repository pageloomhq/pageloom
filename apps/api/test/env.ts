// Settings for the tests, read before the app is imported. The api tests need PostgreSQL with the
// migrations applied (`bun run --cwd packages/db migrate`), reached as the app role, which does not
// own the tables, so row-level security applies as in production (adr/0133).
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SQL } from 'bun';

process.env.DATABASE_URL ??=
  process.env.PAGELOOM_TEST_DATABASE_URL ??
  'postgres://pageloom_app:pageloom_app@localhost:5432/pageloom';
// Job inputs are stored encrypted, on local disk in the tests.
process.env.ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');
process.env.STORAGE_DIR ??= join(tmpdir(), 'pageloom-api-test-storage');
process.env.STORAGE_SECRET ??= 'test-storage-secret-test-storage-secret';
// Every test request comes from one address.
process.env.RATE_LIMIT_PER_MINUTE ??= '100000';
process.env.AUTH_RATE_LIMIT_PER_MINUTE ??= '100000';
// Small, so the page limit is quick to reach.
process.env.GENERATE_MAX_PAGES ??= '5';
// Small, so a form link's daily cap is quick to reach (public-links.test.ts).
process.env.PUBLIC_FORM_PDFS_PER_LINK_PER_DAY ??= '3';
process.env.STARTING_CREDITS ??= '100';
// Webhooks go to a local receiver, and retry quickly.
process.env.WEBHOOK_ALLOW_PRIVATE ??= 'true';
// Delivery targets: a local stand-in S3 (deliveries.test.ts).
process.env.DELIVERY_ALLOW_PRIVATE ??= 'true';
// Image imports from a local server.
process.env.ASSET_ALLOW_PRIVATE ??= 'true';
// The Google Fonts library is a local server (fonts.test.ts).
// Test ports stay below Linux's ephemeral range (32768 and up): outgoing connections to Postgres and
// Redis take ports from it, and one of them holding ours made the app fail to start.
process.env.PAGELOOM_TEST_FONTS_PORT ??= String(10000 + Math.floor(Math.random() * 10000));
process.env.GOOGLE_FONTS_API_KEY ??= 'test-fonts-key';
// Data connectors read Airtable and Google Sheets from a local stand-in (connectors.test.ts).
process.env.PAGELOOM_TEST_CONNECTORS_PORT ??= String(5000 + Math.floor(Math.random() * 4000));
process.env.AIRTABLE_API_ORIGIN ??= `http://127.0.0.1:${process.env.PAGELOOM_TEST_CONNECTORS_PORT}`;
process.env.GOOGLE_SHEETS_ORIGIN ??= `http://127.0.0.1:${process.env.PAGELOOM_TEST_CONNECTORS_PORT}`;
// SSO signs in through a local identity provider (test/sso.test.ts), trusted as an internal one.
process.env.PAGELOOM_TEST_IDP_PORT ??= String(20000 + Math.floor(Math.random() * 10000));
process.env.SSO_TRUSTED_ORIGINS ??= `http://127.0.0.1:${process.env.PAGELOOM_TEST_IDP_PORT}`;
process.env.GOOGLE_FONTS_API_URL ??= `http://localhost:${process.env.PAGELOOM_TEST_FONTS_PORT}/webfonts`;
process.env.GOOGLE_FONTS_FILE_HOSTS ??= `localhost:${process.env.PAGELOOM_TEST_FONTS_PORT}`;
process.env.WEBHOOK_RETRY_SECONDS ??= '0.05,0.05';
process.env.BETTER_AUTH_SECRET ??= 'test-secret-test-secret-test-secret-0123';
// Tests run the app on a real port, so Better Auth's cookies and the CSRF checks work as they do live.
process.env.PAGELOOM_TEST_PORT ??= String(20000 + Math.floor(Math.random() * 12000));
process.env.BETTER_AUTH_URL = `http://localhost:${process.env.PAGELOOM_TEST_PORT}`;

async function reachable(url: string): Promise<boolean> {
  const sql = new SQL(url, { max: 1, connectionTimeout: 2 });
  try {
    await sql`select 1`;
    return true;
  } catch {
    return false;
  } finally {
    await sql.close();
  }
}

/** False when no database answers; CI sets PAGELOOM_REQUIRE_DB=1 so that is a failure there. */
export const hasDatabase = await reachable(process.env.DATABASE_URL);
if (!hasDatabase) {
  if (process.env.PAGELOOM_REQUIRE_DB === '1') {
    throw new Error(`The api tests need PostgreSQL at DATABASE_URL and none answered.`);
  }
  console.warn('api tests skipped: no PostgreSQL at DATABASE_URL (see apps/api/test/env.ts)');
}

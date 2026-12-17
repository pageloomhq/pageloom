// Applies the migrations. Run as the role that owns the tables (DATABASE_URL). With PAGELOOM_APP_ROLE
// set, that role (which the api and worker connect as) gets read and write access to every table, but
// it does not own them and has no BYPASSRLS, so row-level security applies to it (adr/0133).
import { SQL } from 'bun';
import { drizzle } from 'drizzle-orm/bun-sql';
import { migrate } from 'drizzle-orm/bun-sql/migrator';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('Set DATABASE_URL to the database owner connection.');
const appRole = process.env.PAGELOOM_APP_ROLE;
if (appRole !== undefined && !/^[a-z_][a-z0-9_]{0,62}$/.test(appRole)) {
  throw new Error('PAGELOOM_APP_ROLE must be a plain lowercase role name.');
}

const client = new SQL(url);
await migrate(drizzle({ client }), {
  migrationsFolder: new URL('../migrations', import.meta.url).pathname,
});
if (appRole) {
  await client.unsafe(`grant usage on schema public to ${appRole}`);
  await client.unsafe(
    `grant select, insert, update, delete on all tables in schema public to ${appRole}`,
  );
}
await client.close();
console.log('migrations applied');

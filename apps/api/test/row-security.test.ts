// Row-level security, checked in PostgreSQL itself with the role the api connects as (adr/0133):
// a forgotten `where` or a query outside a workspace's transaction must find nothing.

import { afterAll, describe, expect, it } from 'bun:test';
import { SQL } from 'bun';
import { hasDatabase } from './env';
import { signUp } from './helpers';

describe.skipIf(!hasDatabase)('row-level security', () => {
  const sql = new SQL(process.env.DATABASE_URL as string, { max: 1 });
  afterAll(() => sql.close());

  /** Runs `fn` in one transaction whose workspace setting is `workspaceId` (none when null). */
  function asWorkspace<T>(workspaceId: string | null, fn: (tx: SQL) => Promise<T>): Promise<T> {
    return sql.begin(async (tx) => {
      if (workspaceId) await tx`select set_config('app.tenant_id', ${workspaceId}, true)`;
      return fn(tx as unknown as SQL);
    }) as Promise<T>;
  }

  it('connects as a role that cannot skip it', async () => {
    const [role] = await sql`
      select rolsuper, rolbypassrls from pg_roles where rolname = current_user`;
    expect(role).toEqual({ rolsuper: false, rolbypassrls: false });
    const owned = await sql`
      select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and pg_get_userbyid(c.relowner) = current_user`;
    expect(owned).toEqual([]);
  });

  // The outbox is temenos's own: its relay reads every workspace's rows, which hold only ids (adr/0238).
  it('is on, and forced, for every table with a tenant_id but the outbox', async () => {
    const tables = await sql`
      select c.relname as table, c.relrowsecurity as enabled, c.relforcerowsecurity as forced
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      join pg_attribute a on a.attrelid = c.oid and a.attname = 'tenant_id' and not a.attisdropped
      where n.nspname = 'public' and c.relkind = 'r' and c.relname <> 'outbox_events'
      order by c.relname`;
    expect(tables.length).toBeGreaterThan(0);
    for (const row of tables)
      expect(row).toEqual({ table: row.table, enabled: true, forced: true });
  });

  it("shows a workspace only its own rows, and nothing outside a workspace's transaction", async () => {
    const ann = await signUp('Ann');
    const bob = await signUp('Bob');
    const seen = await asWorkspace(
      ann.workspaceId,
      (tx) =>
        tx`select tenant_id from workspace_settings where tenant_id in (${ann.workspaceId}, ${bob.workspaceId})`,
    );
    expect(seen.map((r: { tenant_id: string }) => r.tenant_id)).toEqual([ann.workspaceId]);
    const all = await asWorkspace(
      ann.workspaceId,
      (tx) => tx`select tenant_id from workspace_settings`,
    );
    expect(all.map((r: { tenant_id: string }) => r.tenant_id)).toEqual([ann.workspaceId]);
    expect(await asWorkspace(null, (tx) => tx`select * from workspace_settings`)).toEqual([]);
    expect(await sql`select * from workspace_settings`).toEqual([]);
  });

  it("refuses to write another workspace's rows", async () => {
    const ann = await signUp('Ann');
    const bob = await signUp('Bob');
    const updated = await asWorkspace(
      ann.workspaceId,
      (tx) =>
        tx`update workspace_settings set pdf_expiry_days = 1 where tenant_id = ${bob.workspaceId} returning tenant_id`,
    );
    expect(updated).toEqual([]);
    const deleted = await asWorkspace(
      ann.workspaceId,
      (tx) =>
        tx`delete from workspace_settings where tenant_id = ${bob.workspaceId} returning tenant_id`,
    );
    expect(deleted).toEqual([]);
    await expect(
      asWorkspace(
        ann.workspaceId,
        (tx) =>
          tx`update workspace_settings set tenant_id = ${bob.workspaceId} where tenant_id = ${ann.workspaceId}`,
      ),
    ).rejects.toThrow(/row-level security/);
    await expect(
      asWorkspace(
        ann.workspaceId,
        (tx) => tx`insert into workspace_settings (tenant_id) values (${Bun.randomUUIDv7()})`,
      ),
    ).rejects.toThrow(/row-level security/);
    const [bobs] = await asWorkspace(
      bob.workspaceId,
      (tx) => tx`select pdf_expiry_days from workspace_settings`,
    );
    expect(bobs).toEqual({ pdf_expiry_days: 30 });
  });
});

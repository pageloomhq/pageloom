// The platform admin panel's API (build item 4.13a, adr/0164): staff only, finds workspaces and users,
// shows a workspace without contents or secrets, records every look and change in the workspace's
// audit log as an admin, and changes plans.
import { describe, expect, it } from 'bun:test';
import { SQL } from 'bun';
import { hasDatabase } from '../../../test/env';
import { json, type Session, signUp } from '../../../test/helpers';
import { contains } from './admin.service';

async function makeAdmin(s: Session) {
  const sql = new SQL(process.env.DATABASE_URL as string, { max: 1 });
  await sql`update "user" set role = 'admin' where id = ${s.userId}`;
  await sql.close();
}

const events = async (s: Session, workspaceId: string) =>
  (await json(await s.call(`/v1/workspaces/${workspaceId}/audit-events`))).events as {
    action: string;
    actorType: string;
    actorId: string | null;
  }[];

describe('admin search patterns', () => {
  it('takes LIKE wildcards literally', () => {
    expect(contains('50%_off\\')).toBe('%50\\%\\_off\\\\%');
  });
});

describe.skipIf(!hasDatabase)('admin', () => {
  it('is for platform admins only', async () => {
    const ann = await signUp('Ann');
    for (const path of [
      '/v1/admin/workspaces?q=ann',
      '/v1/admin/users?q=ann',
      `/v1/admin/workspaces/${ann.workspaceId}`,
      `/v1/admin/workspaces/${ann.workspaceId}/audit-events`,
    ]) {
      expect((await ann.call(path)).status).toBe(403);
    }
    const plan = await ann.call(`/v1/admin/workspaces/${ann.workspaceId}/plan`, {
      method: 'PUT',
      body: { plan: 'pro' },
    });
    expect(plan.status).toBe(403);
  });

  it('finds workspaces and users, shows one, and records each look once', async () => {
    const ann = await signUp('Ann');
    const root = await signUp('Root');
    await makeAdmin(root);
    const byEmail = await json(
      await root.call(`/v1/admin/workspaces?q=${encodeURIComponent(ann.email)}`),
    );
    expect(byEmail.map((hit: { id: string }) => hit.id)).toContain(ann.workspaceId);
    const users = await json(await root.call(`/v1/admin/users?q=${encodeURIComponent(ann.email)}`));
    expect(users).toHaveLength(1);
    expect(users[0]).toMatchObject({
      id: ann.userId,
      email: ann.email,
      role: 'member',
      banned: false,
      workspaces: [{ id: ann.workspaceId, role: 'owner' }],
    });

    const view = await root.call(`/v1/admin/workspaces/${ann.workspaceId}`);
    expect(view.status).toBe(200);
    const workspace = await json(view);
    expect(workspace).toMatchObject({
      id: ann.workspaceId,
      plan: 'free',
      templates: 0,
      members: [{ userId: ann.userId, role: 'owner', twoFactorEnabled: false }],
      jobs: [],
      webhooks: [],
    });
    expect(workspace.credits.balance).toBeGreaterThan(0);
    // A second look within ten minutes is not recorded again.
    expect((await root.call(`/v1/admin/workspaces/${ann.workspaceId}`)).status).toBe(200);
    const looks = (await events(ann, ann.workspaceId)).filter(
      (event) => event.action === 'admin.workspace_viewed',
    );
    expect(looks).toEqual([expect.objectContaining({ actorType: 'admin', actorId: root.userId })]);

    const audit = await json(
      await root.call(`/v1/admin/workspaces/${ann.workspaceId}/audit-events`),
    );
    expect(audit.events.map((event: { action: string }) => event.action)).toContain(
      'admin.workspace_viewed',
    );
    expect((await root.call(`/v1/admin/workspaces/${Bun.randomUUIDv7()}`)).status).toBe(404);
    expect(
      (await root.call(`/v1/admin/workspaces/${ann.workspaceId}/jobs/${Bun.randomUUIDv7()}`))
        .status,
    ).toBe(404);
  });

  it('changes a plan, audited as the admin', async () => {
    const ann = await signUp('Ann');
    const root = await signUp('Root');
    await makeAdmin(root);
    const changed = await root.call(`/v1/admin/workspaces/${ann.workspaceId}/plan`, {
      method: 'PUT',
      body: { plan: 'pro' },
    });
    expect(changed.status).toBe(200);
    expect(await json(changed)).toEqual({ plan: 'pro' });
    expect((await json(await root.call(`/v1/admin/workspaces/${ann.workspaceId}`))).plan).toBe(
      'pro',
    );
    const change = (await events(ann, ann.workspaceId)).find(
      (event) => event.action === 'workspace.plan_changed',
    );
    expect(change).toMatchObject({
      actorType: 'admin',
      actorId: root.userId,
      changes: { plan: { before: 'free', after: 'pro' } },
    });
    const bad = await root.call(`/v1/admin/workspaces/${ann.workspaceId}/plan`, {
      method: 'PUT',
      body: { plan: 'gold' },
    });
    expect(bad.status).toBe(400);
  });
});

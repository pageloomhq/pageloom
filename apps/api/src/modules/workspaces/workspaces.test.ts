// Workspaces, roles and cross-workspace isolation (build item 3.1). These run the app on a real port
// against PostgreSQL as the app role, signing in through Better Auth, so membership checks and
// row-level security are tested as they run in production.
import { describe, expect, it } from 'bun:test';
import { hasDatabase } from '../../../test/env';
import { addMember, json, type Session, signUp } from '../../../test/helpers';
import { app } from '../../app';

// A valid body for each workspace route that takes one, so the walk below reaches the guard.
const SAMPLE_BODIES: Record<string, unknown> = {
  'PATCH /v1/workspaces/:workspaceId/settings': { pdfExpiryDays: 7 },
  'POST /v1/workspaces/:workspaceId/templates': { name: 'Invoice' },
  'PUT /v1/workspaces/:workspaceId/templates/:templateId/draft': {
    template: { formatVersion: 2 },
    revision: 1,
  },
  'PUT /v1/workspaces/:workspaceId/templates/:templateId/environments/:environment': { version: 1 },
  'POST /v1/workspaces/:workspaceId/templates/:templateId/generate': { version: 1, data: {} },
  'POST /v1/workspaces/:workspaceId/templates/:templateId/validate': { version: 1, data: {} },
  'POST /v1/workspaces/:workspaceId/jobs': {
    templateId: 'x',
    version: 1,
    output: 'zip',
    records: [{}],
  },
};
// A value for each path parameter after the workspace, so the walk reaches the guard.
const SAMPLE_PARAMS: Record<string, string> = {
  templateId: '01a28491-3c24-72d0-9a37-e5a8f89b3b3e',
  jobId: '01a28491-3c24-72d0-9a37-e5a8f89b3b3f',
  number: '1',
  environment: 'staging',
};

const workspaceRoutes = () =>
  app.routes
    .filter((route) => route.path.startsWith('/v1/workspaces/:workspaceId'))
    .map((route) => ({ method: route.method, path: route.path.replace(/\/$/, '') }));

describe.skipIf(!hasDatabase)('workspaces', () => {
  it('gives every new user a personal workspace that they own', async () => {
    const ann = await signUp('Ann');
    const list = await json(await ann.call('/v1/workspaces'));
    expect(list).toEqual([
      expect.objectContaining({ id: ann.workspaceId, name: "Ann's workspace", role: 'owner' }),
    ]);
    const detail = await json(await ann.call(`/v1/workspaces/${ann.workspaceId}`));
    expect(detail.settings).toEqual({ requireTwoFactor: false, pdfExpiryDays: 30 });
  });

  it('needs a login', async () => {
    const ann = await signUp('Ann');
    const response = await fetch(`${process.env.BETTER_AUTH_URL}/v1/workspaces/${ann.workspaceId}`);
    expect(response.status).toBe(401);
  });

  describe('isolation', () => {
    let ann: Session;
    let bob: Session;

    it('never lists or shows another workspace', async () => {
      ann = await signUp('Ann');
      bob = await signUp('Bob');
      const annList = (await json(await ann.call('/v1/workspaces'))) as { id: string }[];
      expect(annList.map((w) => w.id)).toEqual([ann.workspaceId]);

      const detail = await ann.call(`/v1/workspaces/${bob.workspaceId}`);
      expect(detail.status).toBe(404);
      const text = await detail.text();
      expect(text).not.toContain('Bob');
      expect(text).toContain('NOT_FOUND');
    });

    it('answers 404 on every workspace route to a non-member', async () => {
      const routes = workspaceRoutes();
      expect(routes.length).toBeGreaterThan(0);
      for (const route of routes) {
        const key = `${route.method} ${route.path}`;
        const path = route.path
          .replace(':workspaceId', bob.workspaceId)
          .replace(/:(\w+)/g, (_, name: string) => {
            expect(SAMPLE_PARAMS, `add a sample value for :${name}`).toHaveProperty([name]);
            return SAMPLE_PARAMS[name] as string;
          });
        const needsBody =
          (route.method === 'POST' || route.method === 'PUT' || route.method === 'PATCH') &&
          key in SAMPLE_BODIES;
        if (route.method === 'PUT' || route.method === 'PATCH') {
          expect(SAMPLE_BODIES, `add a sample body for ${key}`).toHaveProperty([key]);
        }
        const response = await ann.call(path, {
          method: route.method,
          ...(needsBody ? { body: SAMPLE_BODIES[key] } : {}),
        });
        expect(`${key} ${response.status}`).toBe(`${key} 404`);
      }
      // Nothing changed in Bob's workspace.
      const settings = (await json(await bob.call(`/v1/workspaces/${bob.workspaceId}`))).settings;
      expect(settings.pdfExpiryDays).toBe(30);
    });

    it('answers 404 for a workspace that does not exist, and the same for one that does', async () => {
      const missing = await ann.call(`/v1/workspaces/${Bun.randomUUIDv7()}`);
      const other = await ann.call(`/v1/workspaces/${bob.workspaceId}`);
      expect(missing.status).toBe(404);
      expect(other.status).toBe(404);
      const strip = (body: { requestId?: string }) => ({ ...body, requestId: undefined });
      expect(strip(await json(missing))).toEqual(strip(await json(other)));
    });

    it('refuses a workspace id that is not a plain identifier', async () => {
      const response = await ann.call(`/v1/workspaces/${encodeURIComponent("x' or '1'='1")}`);
      expect(response.status).toBe(400);
    });

    it('lists only the members of the workspace asked for', async () => {
      const members = (await json(await ann.call(`/v1/workspaces/${ann.workspaceId}/members`))) as {
        email: string;
      }[];
      expect(members.map((m) => m.email)).toEqual([ann.email]);
    });

    it("does not let Better Auth's workspace routes reach another workspace", async () => {
      const invite = await ann.call('/api/auth/organization/invite-member', {
        body: { email: 'mallory@example.com', role: 'viewer', organizationId: bob.workspaceId },
      });
      expect(invite.status).toBeGreaterThanOrEqual(400);
      const update = await ann.call('/api/auth/organization/update', {
        body: { organizationId: bob.workspaceId, data: { name: 'Taken' } },
      });
      expect(update.status).toBeGreaterThanOrEqual(400);
      const detail = await json(await bob.call(`/v1/workspaces/${bob.workspaceId}`));
      expect(detail.name).toBe("Bob's workspace");
    });
  });

  describe('roles', () => {
    let owner: Session;
    let admin: Session;
    let editor: Session;
    let viewer: Session;

    it('adds members with the role they were invited with', async () => {
      owner = await signUp('Olive');
      admin = await signUp('Adam');
      editor = await signUp('Edith');
      viewer = await signUp('Victor');
      await addMember(owner, admin, 'admin');
      await addMember(owner, editor, 'editor');
      await addMember(owner, viewer, 'viewer');
      const members = (await json(
        await viewer.call(`/v1/workspaces/${owner.workspaceId}/members`),
      )) as { email: string; role: string }[];
      expect(Object.fromEntries(members.map((m) => [m.email, m.role]))).toEqual({
        [owner.email]: 'owner',
        [admin.email]: 'admin',
        [editor.email]: 'editor',
        [viewer.email]: 'viewer',
      });
    });

    it('lets owners and admins change settings, and nobody else', async () => {
      const patch = (who: Session, days: number) =>
        who.call(`/v1/workspaces/${owner.workspaceId}/settings`, {
          method: 'PATCH',
          body: { pdfExpiryDays: days },
        });
      expect((await patch(viewer, 1)).status).toBe(403);
      expect((await patch(editor, 2)).status).toBe(403);
      expect((await patch(admin, 3)).status).toBe(200);
      expect((await patch(owner, 4)).status).toBe(200);
      const detail = await json(await viewer.call(`/v1/workspaces/${owner.workspaceId}`));
      expect(detail.settings.pdfExpiryDays).toBe(4);
    });

    it('lets only admins and owners invite', async () => {
      const invite = (who: Session) =>
        who.call('/api/auth/organization/invite-member', {
          body: {
            email: `new-${crypto.randomUUID()}@example.com`,
            role: 'viewer',
            organizationId: owner.workspaceId,
          },
        });
      expect((await invite(viewer)).status).toBe(403);
      expect((await invite(editor)).status).toBe(403);
      expect((await invite(admin)).status).toBe(200);
    });

    it('does not let an admin delete the workspace', async () => {
      const response = await admin.call('/api/auth/organization/delete', {
        body: { organizationId: owner.workspaceId },
      });
      expect(response.status).toBe(403);
      expect((await owner.call(`/v1/workspaces/${owner.workspaceId}`)).status).toBe(200);
    });

    it('does not let the only owner leave', async () => {
      const response = await owner.call('/api/auth/organization/leave', {
        body: { organizationId: owner.workspaceId },
      });
      expect(response.status).toBeGreaterThanOrEqual(400);
      expect((await owner.call(`/v1/workspaces/${owner.workspaceId}`)).status).toBe(200);
    });

    it('takes a removed member out at once', async () => {
      const members = (await json(
        await owner.call(`/v1/workspaces/${owner.workspaceId}/members`),
      )) as { id: string; email: string }[];
      const target = members.find((m) => m.email === viewer.email) as { id: string };
      const removed = await owner.call('/api/auth/organization/remove-member', {
        body: { memberIdOrEmail: target.id, organizationId: owner.workspaceId },
      });
      expect(removed.status).toBe(200);
      expect((await viewer.call(`/v1/workspaces/${owner.workspaceId}`)).status).toBe(404);
    });
  });
});

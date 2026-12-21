import { routes, t, withTenant } from 'temenos';
import { workspaceAccess } from '../../common/guards/workspace-access';
import { Credits, CreditsError, Grant, UsageEntry } from './credits.schema';
import { creditsService, refundJob } from './credits.service';

const read = workspaceAccess();

export const creditsRoutes = routes('/v1/workspaces/:workspaceId', {
  tag: 'Credits',
  errors: CreditsError,
})
  .use(refundJob)
  .get('/credits', () => creditsService.overview(), {
    params: t.Object({ workspaceId: t.String() }),
    guard: read,
    response: Credits,
    detail: { description: 'The balance, the plan and the latest credit changes.' },
  })
  .get('/usage', () => creditsService.usage(), {
    params: t.Object({ workspaceId: t.String() }),
    guard: read,
    response: t.Array(UsageEntry),
    detail: { description: 'What was generated lately and what it cost, newest first.' },
  });

/** Platform admins add credits until payments exist (adr/0138). */
export const creditsAdminRoutes = routes('/v1/admin/workspaces/:workspaceId', {
  tag: 'Admin',
  errors: CreditsError,
}).post(
  '/credits',
  async ({ params, body, user, set }) => {
    const id = Bun.randomUUIDv7();
    await creditsService.grant(params.workspaceId, body.amount, {
      source: `grant:${id}`,
      note: body.note,
      by: user.id,
    });
    set.status = 201;
    return withTenant(params.workspaceId, () => creditsService.overview());
  },
  {
    role: 'admin',
    params: t.Object({ workspaceId: t.String() }),
    body: Grant,
    response: Credits,
    // Platform staff only: left out of the public reference (adr/0150).
    detail: { description: 'Adds credits to a workspace. Platform admins only.', hide: true },
  },
);

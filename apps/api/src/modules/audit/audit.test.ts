// The audit log (build item 3.6, adr/0139): every mutating route writes an event in its own
// transaction, chained per workspace; the chain shows any forged or changed event.
import { describe, expect, it } from 'bun:test';
import { build, type TemplateDocument } from '@pageloom/core';
import { SQL } from 'bun';
import { runWithContext } from 'temenos';
import { hasDatabase } from '../../../test/env';
import { addMember, json, type Session, signUp } from '../../../test/helpers';
import { app } from '../../app';
import { sealDay } from './audit.service';

const fonts = { fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' as const }] };
const invoice: TemplateDocument = build.template(
  [build.section([build.heading(1, [build.text('Invoice '), build.field('number')])])],
  fonts,
);

/**
 * The audit action of each route that changes data. A new mutating route fails the first test
 * until it is listed here, with its action or the reason it writes none.
 */
const AUDITED: Record<string, string> = {
  'POST /v1/workspaces/:workspaceId/assets': 'asset.uploaded',
  'POST /v1/workspaces/:workspaceId/assets/import': 'asset.imported',
  'DELETE /v1/workspaces/:workspaceId/assets/:assetId': 'asset.deleted',
  'POST /v1/workspaces/:workspaceId/templates/import': 'template.created',
  'POST /v1/workspaces/:workspaceId/fonts': 'font.uploaded',
  'POST /v1/workspaces/:workspaceId/fonts/library': 'font.added',
  'DELETE /v1/workspaces/:workspaceId/fonts/:fontId': 'font.deleted',
  'PUT /v1/workspaces/:workspaceId/fonts/brand': 'font.brand_changed',
  'PUT /v1/workspaces/:workspaceId/design-check': 'workspace.design_check_changed',
  'POST /v1/workspaces/:workspaceId/embed-sessions': 'embed_session.created',
  // Relays co-editing frames; the draft is saved (and audited) through PUT .../draft.
  'WS /v1/workspaces/:workspaceId/templates/:templateId/live': 'none: live co-editing relay',
  'DELETE /v1/workspaces/:workspaceId/embed-sessions/:sessionId': 'embed_session.revoked',
  // A dry run: lints and lays the draft out, changes nothing.
  'POST /v1/workspaces/:workspaceId/templates/:templateId/check': 'none: design check',
  // A dry run: lays out the sample data sets with the published version and the draft.
  'POST /v1/workspaces/:workspaceId/templates/:templateId/regression': 'none: regression check',
  'POST /v1/workspaces/:workspaceId/templates/:templateId/assistant':
    'none: assistant (the studio applies its commands)',
  'POST /v1/workspaces/:workspaceId/templates/:templateId/comments':
    'comment.created or comment.replied',
  'PATCH /v1/workspaces/:workspaceId/comments/:commentId': 'comment.edited',
  'DELETE /v1/workspaces/:workspaceId/comments/:commentId': 'comment.deleted',
  'POST /v1/workspaces/:workspaceId/comments/:commentId/resolve':
    'comment.resolved or comment.reopened',
  'POST /v1/workspaces/:workspaceId/templates/:templateId/suggestions': 'suggestion.created',
  'POST /v1/workspaces/:workspaceId/suggestions/:suggestionId/accept':
    'suggestion.accepted (and template.draft_saved)',
  'POST /v1/workspaces/:workspaceId/suggestions/:suggestionId/reject': 'suggestion.rejected',
  'DELETE /v1/workspaces/:workspaceId/suggestions/:suggestionId': 'suggestion.withdrawn',
  'PUT /v1/workspaces/:workspaceId/templates/:templateId/approvals': 'template.approvals_changed',
  'POST /v1/workspaces/:workspaceId/templates/:templateId/publish-requests':
    'publish_request.created',
  'POST /v1/workspaces/:workspaceId/publish-requests/:requestId/reviews':
    'publish_request.reviewed',
  'DELETE /v1/workspaces/:workspaceId/publish-requests/:requestId': 'publish_request.withdrawn',
  'DELETE /v1/workspaces/:workspaceId/archive/:documentId': 'archive.deleted',
  // Platform tables: kept for staff, not in the workspace's log.
  'POST /v1/public/forms/:token/report': 'none: abuse report for staff',
  'PUT /v1/admin/workspaces/:workspaceId/suspension': 'workspace.suspended',
  'DELETE /v1/admin/workspaces/:workspaceId/suspension': 'workspace.unsuspended',
  'POST /v1/admin/reports/:reportId': 'abuse_report.decided',
  // To the Pageloom team, about the studio (adr/0235): a platform table, not workspace data.
  'POST /v1/workspaces/:workspaceId/feedback': 'none: feedback for staff',
  'PATCH /v1/admin/feedback/:feedbackId': 'none: feedback for staff',
  // Beta invites (adr/0234) come before any workspace exists; the invite row keeps who and when.
  'POST /v1/admin/invites': 'none: platform invite',
  'POST /v1/admin/invites/:inviteId/resend': 'none: platform invite',
  'DELETE /v1/admin/invites/:inviteId': 'none: platform invite',
  'POST /v1/workspaces/:workspaceId/api-keys': 'api_key.created',
  'POST /v1/workspaces/:workspaceId/api-keys/:keyId/renew': 'api_key.renewed',
  'DELETE /v1/workspaces/:workspaceId/api-keys/:keyId': 'api_key.revoked',
  'POST /v1/workspaces/:workspaceId/templates/:templateId/public-links': 'public_link.created',
  'DELETE /v1/workspaces/:workspaceId/public-links/:linkId': 'public_link.revoked',
  // Like generating from a template: usage and ledger.
  'POST /v1/public/forms/:token/pdf': 'none: usage and ledger',
  'POST /v1/admin/workspaces/:workspaceId/credits': 'credits.granted',
  'POST /v1/workspaces/:workspaceId/jobs': 'job.started',
  'PATCH /v1/workspaces/:workspaceId/settings': 'workspace.settings_changed',
  'POST /v1/workspaces/:workspaceId/templates': 'template.created',
  'PATCH /v1/workspaces/:workspaceId/templates/:templateId': 'template.updated',
  'PUT /v1/workspaces/:workspaceId/templates/:templateId/draft': 'template.draft_saved',
  'PUT /v1/workspaces/:workspaceId/templates/:templateId/environments/:environment':
    'template.deployed',
  'POST /v1/workspaces/:workspaceId/templates/:templateId/environments/:environment/rollback':
    'template.rolled_back',
  'POST /v1/workspaces/:workspaceId/templates/:templateId/publish': 'template.published',
  // Changes no data: a generation is recorded as usage and in the credit ledger (adr/0138).
  'POST /v1/workspaces/:workspaceId/templates/:templateId/generate': 'none: usage and ledger',
  'POST /v1/workspaces/:workspaceId/templates/:templateId/docx': 'none: usage and ledger',
  'POST /v1/workspaces/:workspaceId/webhooks': 'webhook.created',
  'PATCH /v1/workspaces/:workspaceId/webhooks/:endpointId': 'webhook.updated or webhook.resumed',
  'DELETE /v1/workspaces/:workspaceId/webhooks/:endpointId': 'webhook.deleted',
  'POST /v1/workspaces/:workspaceId/webhooks/:endpointId/rotate-secret': 'webhook.secret_rotated',
  'POST /v1/workspaces/:workspaceId/webhooks/:endpointId/deliveries/:deliveryId/replay':
    'webhook.replayed',
  // Sends a test event; changes no settings.
  'POST /v1/workspaces/:workspaceId/webhooks/:endpointId/test': 'none: test event',
  // Like generating from a template: usage and ledger; a dry run changes nothing.
  'POST /v1/workspaces/:workspaceId/html/render': 'none: usage and ledger',
  'POST /v1/workspaces/:workspaceId/pdf/edit': 'none: usage and ledger',
  'POST /v1/workspaces/:workspaceId/html/validate': 'none: dry run',
  'POST /v1/workspaces/:workspaceId/spreadsheets/read': 'none: dry run',
  'POST /v1/workspaces/:workspaceId/schedules': 'schedule.created',
  'PATCH /v1/workspaces/:workspaceId/schedules/:scheduleId': 'schedule.updated',
  'DELETE /v1/workspaces/:workspaceId/schedules/:scheduleId': 'schedule.deleted',
  // Starts a job, audited as job.started.
  'POST /v1/workspaces/:workspaceId/schedules/:scheduleId/run': 'job.started',
  // A dry run changes nothing.
  'POST /v1/workspaces/:workspaceId/templates/:templateId/validate': 'none: dry run',
  'PUT /v1/admin/workspaces/:workspaceId/plan': 'workspace.plan_changed',
  'PUT /v1/workspaces/:workspaceId/billing/account': 'billing.account_updated',
  'POST /v1/workspaces/:workspaceId/billing/checkouts': 'billing.checkout_started',
  'POST /v1/workspaces/:workspaceId/billing/renew': 'billing.checkout_started',
  'POST /v1/workspaces/:workspaceId/billing/cancel': 'billing.canceled',
  'POST /v1/workspaces/:workspaceId/billing/resume': 'billing.resumed',
  // The mock payment page (adr/0167): the outcome is audited as billing.payment_* by the listener.
  'POST /v1/billing/mock-checkouts/:id': 'billing.payment_succeeded or billing.payment_failed',
  'PUT /v1/workspaces/:workspaceId/templates/:templateId/listing': 'marketplace_listing.published',
  'DELETE /v1/workspaces/:workspaceId/templates/:templateId/listing':
    'marketplace_listing.unlisted',
  'POST /v1/workspaces/:workspaceId/marketplace/:listingId/install':
    'marketplace_listing.installed',
  'POST /v1/admin/marketplace/:listingId/remove': 'marketplace_listing.removed',
  'POST /v1/workspaces/:workspaceId/data-connectors': 'data_connector.created',
  'PATCH /v1/workspaces/:workspaceId/data-connectors/:connectorId': 'data_connector.updated',
  'DELETE /v1/workspaces/:workspaceId/data-connectors/:connectorId': 'data_connector.deleted',
  'POST /v1/workspaces/:workspaceId/data-connectors/:connectorId/preview': 'none: a dry run',
  'POST /v1/workspaces/:workspaceId/delivery-targets': 'delivery_target.created',
  'PATCH /v1/workspaces/:workspaceId/delivery-targets/:targetId': 'delivery_target.updated',
  'DELETE /v1/workspaces/:workspaceId/delivery-targets/:targetId': 'delivery_target.deleted',
  // Sends a test; only the target's last error and use change.
  'POST /v1/workspaces/:workspaceId/delivery-targets/:targetId/test': 'none: a test send',
  // A mail recipient's own choice, kept in mail_suppression (adr/0169).
  'POST /v1/public/unsubscribe/:token': 'none: recipient unsubscribed',
  // Anonymous performance samples, not workspace data (adr/0152).
  'POST /v1/rum': 'none: performance samples',
  // E-signature (adr/0222): signers act through their links, audited as the system.
  'POST /v1/workspaces/:workspaceId/templates/:templateId/signing-requests': 'signing.created',
  'POST /v1/workspaces/:workspaceId/signing-requests/:requestId/cancel': 'signing.canceled',
  'POST /v1/public/signing/:token/sign': 'signing.signed (and signing.completed)',
  'POST /v1/public/signing/:token/decline': 'signing.declined',
};

const ws = (s: Session) => `/v1/workspaces/${s.workspaceId}`;

async function events(s: Session, query = '') {
  const page = await json(await s.call(`${ws(s)}/audit-events${query}`));
  return page.events as { action: string; actorId: string | null; [k: string]: unknown }[];
}

/** Runs `query` as the app role inside the workspace, as the api does. */
async function asWorkspace<T>(workspaceId: string, query: (sql: SQL) => Promise<T>): Promise<T> {
  const sql = new SQL(process.env.DATABASE_URL as string, { max: 1 });
  try {
    return await sql.begin(async (tx) => {
      await tx`select set_config('app.tenant_id', ${workspaceId}, true)`;
      return query(tx as unknown as SQL);
    });
  } finally {
    await sql.close();
  }
}

describe.skipIf(!hasDatabase)('audit', () => {
  it('lists an audit action for every route that changes data', () => {
    const mutating = app.routes
      .filter((route) => !['GET', 'HEAD', 'OPTIONS'].includes(route.method))
      .filter((route) => route.path.startsWith('/v1/'))
      .map((route) => `${route.method} ${route.path.replace(/\/$/, '')}`)
      .sort();
    expect(mutating).toEqual(Object.keys(AUDITED).sort());
  });

  it('records each change with actor, target, changes and request, and the chain holds', async () => {
    const ann = await signUp('Ann');
    const base = `${ws(ann)}/templates`;
    const created = await json(
      await ann.call(base, { body: { name: 'Invoice', template: invoice } }),
    );
    const id = created.id as string;
    const saved = await ann.call(`${base}/${id}/draft`, {
      method: 'PUT',
      body: { template: invoice, revision: created.revision ?? 1 },
    });
    expect(saved.status).toBe(200);
    await ann.call(`${base}/${id}/publish`, { method: 'POST' });
    await ann.call(`${base}/${id}/publish`, { method: 'POST' });
    await ann.call(`${base}/${id}/environments/production`, {
      method: 'PUT',
      body: { version: 1 },
    });
    await ann.call(`${base}/${id}/environments/production`, {
      method: 'PUT',
      body: { version: 2 },
    });
    await ann.call(`${base}/${id}/environments/production/rollback`, { method: 'POST' });
    await ann.call(`${ws(ann)}/settings`, { method: 'PATCH', body: { pdfExpiryDays: 7 } });
    const job = await ann.call(`${ws(ann)}/jobs`, {
      body: { templateId: id, version: 1, output: 'zip', records: [{ number: '1' }] },
    });
    expect(job.status).toBe(201);

    const log = (await events(ann)).reverse();
    expect(log.map((e) => e.action)).toEqual([
      'credits.granted',
      'template.created',
      'template.draft_saved',
      'template.published',
      'template.published',
      'template.deployed',
      'template.deployed',
      'template.rolled_back',
      'workspace.settings_changed',
      'job.started',
    ]);
    expect(log[0]).toMatchObject({ actorType: 'system', actorId: null });
    for (const e of log.slice(1)) {
      expect(e).toMatchObject({ actorId: ann.userId, actorType: 'user' });
      expect(typeof e.requestId).toBe('string');
      expect(typeof e.ip).toBe('string');
    }
    expect(log[1]).toMatchObject({ targetType: 'template', targetId: id });
    expect(log[6]?.changes).toEqual({ production: { before: 1, after: 2 } });
    expect(log[7]?.changes).toEqual({ production: { before: 2, after: 1 } });
    expect(log[8]?.changes).toEqual({ pdfExpiryDays: { before: 30, after: 7 } });
    // Document data never reaches the log: the job records only how many records it had.
    expect(log[9]?.changes).toMatchObject({ records: { after: 1 } });
    expect(JSON.stringify(log)).not.toContain('"number":"1"');

    const verified = await json(await ann.call(`${ws(ann)}/audit-events/verify`));
    expect(verified).toMatchObject({ ok: true, events: 10, brokenAt: null });

    const filtered = await events(ann, '?action=template.deployed');
    expect(filtered).toHaveLength(2);
    const firstPage = await json(await ann.call(`${ws(ann)}/audit-events?limit=4`));
    expect(firstPage.events).toHaveLength(4);
    const secondPage = await json(
      await ann.call(`${ws(ann)}/audit-events?limit=4&before=${firstPage.next}`),
    );
    expect(secondPage.events[0].seq).toBe(firstPage.events[3].seq - 1);

    const exported = await ann.call(`${ws(ann)}/audit-events/export`);
    expect(exported.headers.get('content-type')).toContain('application/x-ndjson');
    const lines = (await exported.text())
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    expect(lines.map((e) => e.seq)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it('records invitations and role changes made through Better Auth', async () => {
    const ann = await signUp('Ann');
    const bob = await signUp('Bob');
    await addMember(ann, bob, 'viewer');
    const members = await json(await ann.call(`${ws(ann)}/members`));
    const bobMember = members.find((m: { userId: string }) => m.userId === bob.userId);
    const changed = await ann.call('/api/auth/organization/update-member-role', {
      body: { memberId: bobMember.id, role: 'editor', organizationId: ann.workspaceId },
    });
    expect(changed.status).toBe(200);
    const log = (await events(ann)).reverse().map((e) => e.action);
    expect(log).toEqual([
      'credits.granted',
      'invitation.created',
      'member.joined',
      'member.role_changed',
    ]);
    const [roleChange] = await events(ann, '?action=member.role_changed');
    expect(roleChange).toMatchObject({
      actorId: ann.userId,
      changes: { role: { before: 'viewer', after: 'editor' } },
    });
  });

  it('shows only owners and admins the log', async () => {
    const ann = await signUp('Ann');
    const eve = await signUp('Eve');
    await addMember(ann, eve, 'editor');
    expect((await eve.call(`${ws(ann)}/audit-events`)).status).toBe(403);
    expect((await eve.call(`${ws(ann)}/audit-events/verify`)).status).toBe(403);
  });

  it('finds a forged or out-of-order event', async () => {
    const ann = await signUp('Ann');
    await ann.call(`${ws(ann)}/settings`, { method: 'PATCH', body: { pdfExpiryDays: 9 } });
    await asWorkspace(
      ann.workspaceId,
      (sql) => sql`insert into audit_event
        (id, seq, action, actor_type, target_type, created_at, prev_hash, hash)
        values (${Bun.randomUUIDv7()}, 3, 'credits.granted', 'system', 'workspace', now(),
                ${'0'.repeat(64)}, ${'f'.repeat(64)})`,
    );
    expect(await json(await ann.call(`${ws(ann)}/audit-events/verify`))).toMatchObject({
      ok: false,
      events: 2,
      brokenAt: 3,
    });
    // Nor can an event be changed or removed.
    await expect(
      asWorkspace(ann.workspaceId, (sql) => sql`update audit_event set action = 'x'`),
    ).rejects.toThrow(/insert-only/);
  });

  it('seals the day before in a table row and a file', async () => {
    const ann = await signUp('Ann');
    const yesterday = new Date(Date.now() - 86_400_000);
    // An event from yesterday (its hash is not checked here).
    await asWorkspace(
      ann.workspaceId,
      (sql) => sql`insert into audit_event
        (id, seq, action, actor_type, target_type, created_at, prev_hash, hash)
        values (${Bun.randomUUIDv7()}, 0, 'test.event', 'system', 'workspace', ${yesterday},
                ${'0'.repeat(64)}, ${'a'.repeat(64)})`,
    );
    // Twice: a second run changes nothing.
    for (let run = 0; run < 2; run += 1) {
      // As the cron runs it: work of the app outside a request.
      await runWithContext(app, () => sealDay(yesterday.toISOString().slice(0, 10)));
    }
    const seals = await asWorkspace(
      ann.workspaceId,
      (sql) => sql`select day, seq, hash, file_key from audit_seal`,
    );
    expect(seals).toHaveLength(1);
    expect(seals[0]).toMatchObject({
      day: yesterday.toISOString().slice(0, 10),
      hash: 'a'.repeat(64),
    });
    expect(typeof seals[0].file_key).toBe('string');
    // Two app processes start and stop: slower than one request when the machine is busy.
  }, 30_000);
});

// Trust and safety (build item 5.11b, adr/0189): anyone with a form link can report it; staff see
// reports across workspaces and close them; a suspended workspace cannot make PDFs or queue jobs,
// its forms are gone for the public, and lifting the suspension restores both. All audited.
import { describe, expect, it } from 'bun:test';
import { build, type TemplateDocument } from '@pageloom/core';
import { SQL } from 'bun';
import { hasDatabase } from './env';
import { json, type Session, signUp, startApp } from './helpers';

const ticket: TemplateDocument = build.template(
  [build.section([build.paragraph([build.text('Ticket '), build.field('name')])])],
  { fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' as const }] },
);
const ws = (s: Session) => `/v1/workspaces/${s.workspaceId}`;

async function makeAdmin(s: Session) {
  const sql = new SQL(process.env.DATABASE_URL as string, { max: 1 });
  await sql`update "user" set role = 'admin' where id = ${s.userId}`;
  await sql.close();
}

const anyone = (path: string, body: unknown) =>
  fetch(`${startApp()}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

describe.skipIf(!hasDatabase)('trust and safety', () => {
  it('takes reports, and suspends a workspace from making PDFs', async () => {
    const ann = await signUp('Ann');
    const staff = await signUp('Sam');
    await makeAdmin(staff);
    const made = await json(
      await ann.call(`${ws(ann)}/templates`, { body: { name: 'Ticket', template: ticket } }),
    );
    await ann.call(`${ws(ann)}/templates/${made.id}/publish`, { method: 'POST' });
    await ann.call(`${ws(ann)}/templates/${made.id}/environments/production`, {
      method: 'PUT',
      body: { version: 1 },
    });
    const link = await json(
      await ann.call(`${ws(ann)}/templates/${made.id}/public-links`, {
        body: { name: 'Box office', mode: 'test' },
      }),
    );

    // The public reports the form; members never see reports.
    expect(
      (await anyone('/v1/public/forms/pf_nope-nope-nope/report', { reason: 'spam' })).status,
    ).toBe(404);
    expect((await anyone(`/v1/public/forms/${link.token}/report`, { reason: 'bad' })).status).toBe(
      400,
    );
    const reported = await anyone(`/v1/public/forms/${link.token}/report`, {
      reason: 'phishing',
      details: 'Asks for bank passwords',
    });
    expect(reported.status).toBe(202);
    expect((await ann.call('/v1/admin/reports')).status).toBe(403);
    const reports = await json(await staff.call('/v1/admin/reports?status=open'));
    const mine = reports.find((r: { linkId: string }) => r.linkId === link.id);
    expect(mine).toMatchObject({
      workspaceId: ann.workspaceId,
      reason: 'phishing',
      status: 'open',
    });

    // Staff suspend the workspace: no PDFs, no jobs, no public form.
    expect(
      (
        await ann.call(`/v1/admin/workspaces/${ann.workspaceId}/suspension`, {
          method: 'PUT',
          body: { reason: 'x' },
        })
      ).status,
    ).toBe(403);
    const suspended = await staff.call(`/v1/admin/workspaces/${ann.workspaceId}/suspension`, {
      method: 'PUT',
      body: { reason: 'Phishing form' },
    });
    expect(await json(suspended)).toEqual({ suspended: true });
    const generate = await ann.call(`${ws(ann)}/templates/${made.id}/generate`, {
      body: { version: 1, data: { name: 'A' } },
    });
    expect(generate.status).toBe(403);
    expect((await json(generate)).code).toBe('WORKSPACE_SUSPENDED');
    const job = await ann.call(`${ws(ann)}/jobs`, {
      body: { templateId: made.id, version: 1, output: 'zip', records: [{ name: 'A' }] },
    });
    expect((await json(job)).code).toBe('WORKSPACE_SUSPENDED');
    expect((await fetch(`${startApp()}/v1/public/forms/${link.token}`)).status).toBe(404);
    // Members can still read.
    expect((await ann.call(`${ws(ann)}/templates/${made.id}`)).status).toBe(200);
    const detail = await json(await staff.call(`/v1/admin/workspaces/${ann.workspaceId}`));
    expect(detail.suspension.reason).toBe('Phishing form');

    // Closing the report and lifting the suspension.
    const decided = await json(
      await staff.call(`/v1/admin/reports/${mine.id}`, {
        body: { status: 'actioned', note: 'Suspended' },
      }),
    );
    expect(decided.status).toBe('actioned');
    await staff.call(`/v1/admin/workspaces/${ann.workspaceId}/suspension`, { method: 'DELETE' });
    expect((await fetch(`${startApp()}/v1/public/forms/${link.token}`)).status).toBe(200);
    expect(
      (
        await ann.call(`${ws(ann)}/templates/${made.id}/generate`, {
          body: { version: 1, data: { name: 'A' } },
        })
      ).status,
    ).toBe(200);
    const log = JSON.stringify(await json(await ann.call(`${ws(ann)}/audit-events`)));
    for (const action of ['workspace.suspended', 'abuse_report.decided', 'workspace.unsuspended']) {
      expect(log).toContain(action);
    }
    expect(log).not.toContain('bank passwords');
  });
});

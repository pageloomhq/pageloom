// Run by self-hosted.test.ts in its own process with DEPLOYMENT_MODE=self-hosted and LICENCE_FILE
// set (adr/0190). Not picked up by `bun test` on its own (no `.test.ts`).
import { describe, expect, it } from 'bun:test';
import { build, type TemplateDocument } from '@pageloom/core';
import { SQL } from 'bun';
import { signLicence } from '../scripts/licence';
import { replaceLicence } from '../src/common/licence';
import { json, type Session, signUp } from './helpers';

const ticket: TemplateDocument = build.template(
  [build.section([build.paragraph([build.text('Ticket '), build.field('name')])])],
  { fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' as const }] },
);
const ws = (s: Session) => `/v1/workspaces/${s.workspaceId}`;

describe('self-hosted scenario', () => {
  it('runs on the licence', async () => {
    if (process.env.DEPLOYMENT_MODE !== 'self-hosted')
      throw new Error('Run through self-hosted.test.ts');
    const ann = await signUp('Ann');
    const staff = await signUp('Sam');
    const sql = new SQL(process.env.DATABASE_URL as string, { max: 1 });
    await sql`update "user" set role = 'admin' where id = ${staff.userId}`;
    await sql.close();

    const licence = await json(await staff.call('/v1/admin/licence'));
    expect(licence).toMatchObject({
      mode: 'self-hosted',
      status: 'active',
      licence: { id: 'lic-test', customer: 'Acme', plan: 'business' },
    });
    // Plans come from the licence, never from a checkout.
    const plan = await ann.call(`${ws(ann)}/billing/checkouts`, {
      body: { kind: 'plan', plan: 'pro', interval: 'month' },
    });
    expect(plan.status).toBe(409);
    expect((await json(plan)).code).toBe('PLAN_BY_LICENCE');

    // Generation is counted, not debited.
    const made = await json(
      await ann.call(`${ws(ann)}/templates`, { body: { name: 'Ticket', template: ticket } }),
    );
    await ann.call(`${ws(ann)}/templates/${made.id}/publish`, { method: 'POST' });
    const before = (await json(await ann.call(`${ws(ann)}/credits`))).balance;
    const pdf = await ann.call(`${ws(ann)}/templates/${made.id}/generate`, {
      body: { version: 1, data: { name: 'A' } },
    });
    expect(pdf.status).toBe(200);
    await pdf.arrayBuffer();
    expect((await json(await ann.call(`${ws(ann)}/credits`))).balance).toBe(before);
    const month = new Date().toISOString().slice(0, 7);
    const usage = async () => json(await staff.call(`/v1/admin/usage-report?month=${month}`));
    let report = await usage();
    // A streamed PDF's usage is recorded as its last bytes go out, so it can follow them by a moment.
    for (let tries = 0; report.documents === 0 && tries < 50; tries++) {
      await Bun.sleep(20);
      report = await usage();
    }
    expect(report.licenceId).toBe('lic-test');
    expect(report.documents).toBeGreaterThanOrEqual(1);
    expect(report.digest).toMatch(/^[0-9a-f]{64}$/);
    expect((await ann.call('/v1/admin/usage-report?month=2026-13')).status).toBe(403);

    // Ended more than the grace days ago: templates are read-only, generation goes on.
    const long = Date.now() - 40 * 86_400_000;
    replaceLicence(
      await signLicence({
        id: 'lic-test',
        keyId: 'dev-2026',
        customer: 'Acme',
        plan: 'business',
        issuedAt: new Date(long - 86_400_000).toISOString(),
        expiresAt: new Date(long).toISOString(),
      }),
    );
    expect((await json(await staff.call('/v1/admin/licence'))).status).toBe('expired');
    const edit = await ann.call(`${ws(ann)}/templates`, { body: { name: 'Another' } });
    expect(edit.status).toBe(403);
    expect((await json(edit)).code).toBe('LICENCE_EXPIRED');
    const still = await ann.call(`${ws(ann)}/templates/${made.id}/generate`, {
      body: { version: 1, data: { name: 'B' } },
    });
    expect(still.status).toBe(200);
    await still.arrayBuffer();
  }, 60_000);
});

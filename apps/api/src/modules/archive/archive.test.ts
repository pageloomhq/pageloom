// The archive (build item 5.10c, adr/0187): off by default; with `archiveDays` every live PDF and job
// output is kept once per source with its SHA-256 and reference; owners and admins list, download
// (audited) and delete; the sweep deletes documents past their retention.
import { describe, expect, it } from 'bun:test';
import { build, type TemplateDocument } from '@pageloom/core';
import { runWithContext, withTenant } from 'temenos';
import { hasDatabase } from '../../../test/env';
import { addMember, json, type Session, signUp } from '../../../test/helpers';
import { app } from '../../app';
import { archiveService } from './archive.service';

const invoice: TemplateDocument = build.template(
  [build.section([build.paragraph([build.text('Invoice '), build.field('number')])])],
  { fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' as const }] },
);
const ws = (s: Session) => `/v1/workspaces/${s.workspaceId}`;
const sha = (bytes: Uint8Array) => new Bun.CryptoHasher('sha256').update(bytes).digest('hex');

async function published(s: Session): Promise<string> {
  const created = await json(
    await s.call(`${ws(s)}/templates`, { body: { name: 'Invoice', template: invoice } }),
  );
  expect(
    (await s.call(`${ws(s)}/templates/${created.id}/publish`, { method: 'POST' })).status,
  ).toBe(201);
  return created.id;
}

describe.skipIf(!hasDatabase)('archive', () => {
  it('keeps nothing until it is turned on, then every live PDF once', async () => {
    const ann = await signUp('Ann');
    const ed = await signUp('Ed');
    await addMember(ann, ed, 'editor');
    const id = await published(ann);
    const generate = (headers: Record<string, string> = {}) =>
      ann.call(`${ws(ann)}/templates/${id}/generate`, {
        body: {
          version: 1,
          data: { number: 'INV-7' },
          fileName: 'INV-7',
          pdf: { archiveReference: 'INV-7' },
        },
        headers,
      });
    expect((await generate()).status).toBe(200);
    expect((await json(await ann.call(`${ws(ann)}/archive`))).documents).toEqual([]);

    // Owners and admins turn it on.
    expect(
      (await ed.call(`${ws(ann)}/settings`, { method: 'PATCH', body: { archiveDays: 30 } })).status,
    ).toBe(403);
    const on = await ann.call(`${ws(ann)}/settings`, {
      method: 'PATCH',
      body: { archiveDays: 30 },
    });
    expect((await json(on)).archiveDays).toBe(30);

    const key = { 'idempotency-key': `arch-${crypto.randomUUID()}` };
    const first = await generate(key);
    expect(first.status).toBe(200);
    const bytes = new Uint8Array(await first.arrayBuffer());
    expect((await generate(key)).status).toBe(200);

    const page = await json(await ann.call(`${ws(ann)}/archive?reference=INV-7`));
    expect(page.documents).toHaveLength(1);
    const doc = page.documents[0];
    expect(doc).toMatchObject({
      templateId: id,
      templateName: 'Invoice',
      version: 1,
      source: 'generate',
      reference: 'INV-7',
      fileName: 'INV-7.pdf',
      pages: 1,
      sha256: sha(bytes),
    });
    expect(new Date(doc.expiresAt).getTime() - new Date(doc.createdAt).getTime()).toBe(
      30 * 86_400_000,
    );
    expect(doc.fileKey).toBeUndefined();

    // Editors cannot read the archive; the owner downloads the same bytes, and it is audited.
    expect((await ed.call(`${ws(ann)}/archive`)).status).toBe(403);
    const file = await ann.call(`${ws(ann)}/archive/${doc.id}/file`);
    expect(file.headers.get('x-pageloom-sha256')).toBe(doc.sha256);
    expect(sha(new Uint8Array(await file.arrayBuffer()))).toBe(doc.sha256);

    // A job's output is kept too.
    const job = await json(
      await ann.call(`${ws(ann)}/jobs`, {
        body: {
          templateId: id,
          version: 1,
          output: 'zip',
          records: [{ number: 'A-1' }, { number: 'A-2' }],
        },
      }),
    );
    const end = Date.now() + 6_000;
    let kept: { source: string; contentType: string }[] = [];
    while (Date.now() < end) {
      kept = (await json(await ann.call(`${ws(ann)}/archive`))).documents;
      if (kept.some((d) => d.source === 'job')) break;
      await Bun.sleep(100);
    }
    const fromJob = kept.find((d) => d.source === 'job') as Record<string, unknown>;
    expect(fromJob).toMatchObject({ sourceId: job.id, contentType: 'application/zip', pages: 2 });

    // Deleting is audited; the sweep deletes what is past its retention.
    expect((await ann.call(`${ws(ann)}/archive/${doc.id}`, { method: 'DELETE' })).status).toBe(200);
    expect((await ann.call(`${ws(ann)}/archive/${doc.id}/file`)).status).toBe(404);
    const audit = JSON.stringify(await json(await ann.call(`${ws(ann)}/audit-events`)));
    expect(audit).toContain('archive.downloaded');
    expect(audit).toContain('archive.deleted');
    await runWithContext(app, () => archiveService.sweep(new Date(Date.now() + 31 * 86_400_000)));
    expect((await json(await ann.call(`${ws(ann)}/archive`))).documents).toEqual([]);
    const left = await runWithContext(app, () =>
      withTenant(ann.workspaceId, () => archiveService.list({})),
    );
    expect(left).toEqual({ documents: [], next: null });
  });
});

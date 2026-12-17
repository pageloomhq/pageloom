// One PDF now (build item 3.3): resolved, laid out, then streamed; refused before any byte when
// it cannot be rendered. On a real port against PostgreSQL as the app role.

import { describe, expect, it } from 'bun:test';
import { build, type TemplateDocument } from '@pageloom/core';
import { hasDatabase } from '../../../test/env';
import { addMember, json, type Session, signUp } from '../../../test/helpers';
import { safeFileName } from './generate.service';

const fonts = { fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' as const }] };

const invoice: TemplateDocument = build.template(
  [
    build.section([
      build.heading(1, [build.text('Invoice '), build.field('number')]),
      build.paragraph('Thank you.'),
    ]),
  ],
  fonts,
);

const long: TemplateDocument = build.template(
  [build.section(Array.from({ length: 400 }, (_, i) => build.paragraph(`Line ${i + 1}`)))],
  fonts,
);

const base = (s: Session) => `/v1/workspaces/${s.workspaceId}/templates`;

async function published(s: Session, template: TemplateDocument, deploy = true): Promise<string> {
  const created = await json(await s.call(base(s), { body: { name: 'Invoice', template } }));
  expect((await s.call(`${base(s)}/${created.id}/publish`, { method: 'POST' })).status).toBe(201);
  if (deploy) {
    const deployed = await s.call(`${base(s)}/${created.id}/environments/production`, {
      method: 'PUT',
      body: { version: 1 },
    });
    expect(deployed.status).toBe(200);
  }
  return created.id;
}

const generate = (s: Session, id: string, body: unknown) =>
  s.call(`${base(s)}/${id}/generate`, { body });

describe('safeFileName', () => {
  it('keeps safe names and adds .pdf', () => {
    expect(safeFileName(undefined)).toBe('document.pdf');
    expect(safeFileName('INV-12.PDF')).toBe('INV-12.PDF');
    expect(safeFileName('a"b\r\n/../c')).toBe('a-b---..-c.pdf');
    expect(safeFileName('...')).toBe('document.pdf');
  });
});

describe.skipIf(!hasDatabase)('generate', () => {
  it('streams the PDF of the version deployed to an environment', async () => {
    const ann = await signUp('Ann');
    const id = await published(ann, invoice);
    const response = await generate(ann, id, {
      environment: 'production',
      data: { number: 'INV-7' },
      fileName: 'INV-7',
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/pdf');
    expect(response.headers.get('content-disposition')).toBe('attachment; filename="INV-7.pdf"');
    expect(response.headers.get('x-pageloom-pages')).toBe('1');
    expect(response.headers.get('x-pageloom-version')).toBe('1');
    const pdf = new Uint8Array(await response.arrayBuffer());
    expect(new TextDecoder().decode(pdf.subarray(0, 5))).toBe('%PDF-');
    expect(new TextDecoder('latin1').decode(pdf.subarray(-6))).toContain('%%EOF');
  });

  it('renders a pinned version number', async () => {
    const ann = await signUp('Ann');
    const id = await published(ann, invoice, false);
    const response = await generate(ann, id, { version: 1, data: { number: '1' } });
    expect(response.status).toBe(200);
    expect((await response.arrayBuffer()).byteLength).toBeGreaterThan(1000);
  });

  it('refuses too many pages before sending any byte', async () => {
    const ann = await signUp('Ann');
    const id = await published(ann, long);
    const response = await generate(ann, id, { environment: 'production', data: {} });
    expect(response.status).toBe(422);
    const body = await json(response);
    expect(body.code).toBe('RENDER_FAILED');
    expect(body.details.errors[0].code).toBe('render.page_limit');
  });

  it('needs a pin, a deployment and an editor', async () => {
    const ann = await signUp('Ann');
    const id = await published(ann, invoice, false);
    expect((await json(await generate(ann, id, { data: {} }))).code).toBe('PIN_ONE');
    const missing = await generate(ann, id, { environment: 'staging', data: {} });
    expect(missing.status).toBe(404);
    expect((await json(missing)).code).toBe('NOT_DEPLOYED');
    const vic = await signUp('Vic');
    await addMember(ann, vic, 'viewer');
    const viewer = { ...vic, workspaceId: ann.workspaceId };
    expect((await generate(viewer, id, { version: 1, data: {} })).status).toBe(403);
    const eve = await signUp('Eve');
    const stranger = { ...eve, workspaceId: ann.workspaceId };
    expect((await generate(stranger, id, { version: 1, data: {} })).status).toBe(404);
  });
});

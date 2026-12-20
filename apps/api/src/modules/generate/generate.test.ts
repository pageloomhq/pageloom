// One PDF now (build item 3.3): resolved, laid out, then streamed; refused before any byte when
// it cannot be rendered. Validation and the free dry run (3.4: all errors at once; no double billing).
// On a real port against PostgreSQL as the app role.

import { describe, expect, it } from 'bun:test';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build, type DataSchemaNode, type TemplateDocument } from '@pageloom/core';
import { SQL } from 'bun';
import { hasDatabase } from '../../../test/env';
import { addMember, json, type Session, signUp } from '../../../test/helpers';
import { safeFileName } from './generate.service';

/** A self-signed P-256 certificate and its PKCS #8 key, in PEM, made by openssl. */
function testSigner(): { certificate: string; key: string } {
  const dir = mkdtempSync(join(tmpdir(), 'pageloom-signer-'));
  const made = Bun.spawnSync([
    'openssl',
    'req',
    '-x509',
    '-newkey',
    'ec',
    '-pkeyopt',
    'ec_paramgen_curve:P-256',
    '-nodes',
    '-subj',
    '/CN=Test Signer',
    '-days',
    '2',
    '-keyout',
    join(dir, 'key.pem'),
    '-out',
    join(dir, 'cert.pem'),
  ]);
  if (made.exitCode !== 0) throw new Error(made.stderr.toString());
  return {
    certificate: readFileSync(join(dir, 'cert.pem'), 'utf8'),
    key: readFileSync(join(dir, 'key.pem'), 'utf8'),
  };
}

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

  it('writes an accessible and archival file, and refuses one it cannot make before any charge (adr/0174)', async () => {
    const ann = await signUp('Ann');
    const english = await published(ann, { ...invoice, language: 'en' });
    const pdf = { pdfUA: '1', pdfA: '2b' };
    const made = await generate(ann, english, {
      environment: 'production',
      data: { number: 'INV-7' },
      fileName: 'INV-7.pdf',
      pdf,
    });
    expect(made.status).toBe(200);
    const text = new TextDecoder('latin1').decode(new Uint8Array(await made.arrayBuffer()));
    expect(text).toContain('<pdfuaid:part>1</pdfuaid:part>');
    expect(text).toContain('<pdfaid:part>2</pdfaid:part>');
    expect(text).toContain('INV-7</rdf:li>');
    // The template names no language, so the file's is unknown.
    const id = await published(ann, invoice);
    const unnamed = await generate(ann, id, {
      environment: 'production',
      data: { number: 'INV-8' },
      pdf: { ...pdf, title: 'Invoice' },
    });
    expect(unnamed.status).toBe(422);
    expect((await json(unnamed)).details.errors[0].code).toBe('render.accessible_pdf');
    const locked = await generate(ann, id, {
      environment: 'production',
      data: {},
      pdf: { pdfA: '2b', password: { owner: 'o' } },
    });
    expect(locked.status).toBe(422);
    expect((await json(locked)).code).toBe('OUTPUT_INVALID');
  });

  it('attaches an e-invoice and names its profile, and refuses XML that disagrees (adr/0175)', async () => {
    const ann = await signUp('Ann');
    const id = await published(ann, invoice);
    const xml = await Bun.file(
      new URL('../../../../../tests/corpus/invoices/factur-x-minimum.xml', import.meta.url),
    ).text();
    const made = await generate(ann, id, {
      environment: 'production',
      data: { number: 'INV-7' },
      pdf: { invoice: { xml } },
    });
    expect(made.status).toBe(200);
    const text = new TextDecoder('latin1').decode(new Uint8Array(await made.arrayBuffer()));
    expect(text).toContain('<fx:ConformanceLevel>MINIMUM</fx:ConformanceLevel>');
    expect(text).toContain('<pdfaid:part>3</pdfaid:part>');
    expect(text).toContain('/AFRelationship /Data');
    for (const pdf of [
      { invoice: { xml, profile: 'BASIC' } },
      { invoice: { xml: '<Invoice/>' } },
      { invoice: { xml }, pdfA: '2b' },
    ]) {
      const refused = await generate(ann, id, { environment: 'production', data: {}, pdf });
      expect(refused.status).toBe(422);
      expect((await json(refused)).code).toBe('OUTPUT_INVALID');
    }
  });

  it('signs in a signature field, checks the signer first and charges nothing it refuses (adr/0177)', async () => {
    const ann = await signUp('Ann');
    const signed = build.template(
      [
        build.section([
          build.paragraph('Agreed.'),
          { id: 'sig', t: 'signature', field: 'sign' } as never,
        ]),
      ],
      fonts,
    );
    const id = await published(ann, signed);
    const signer = testSigner();
    const other = testSigner();
    const signature = {
      certificate: signer.certificate,
      privateKey: signer.key,
      reason: 'Approved',
      field: 'sign',
    };
    const balance = async () =>
      (await json(await ann.call(`/v1/workspaces/${ann.workspaceId}/credits`))).balance;
    const made = await generate(ann, id, {
      environment: 'production',
      data: {},
      pdf: { signature },
    });
    expect(made.status).toBe(200);
    const text = new TextDecoder('latin1').decode(new Uint8Array(await made.arrayBuffer()));
    expect(text).toContain('/SubFilter /ETSI.CAdES.detached');
    // The block's own field holds the signature.
    expect(/\/T <FEFF007300690067006E>[^\n]*\/FT \/Sig[^\n]*\/V \d+ 0 R/.test(text)).toBe(true);
    expect(text).not.toContain('PRIVATE KEY');
    const before = await balance();
    for (const pdf of [
      { signature: { ...signature, privateKey: other.key } },
      { signature: { ...signature, certificate: 'not a certificate' } },
      { signature: { ...signature, timestampUrl: 'file:///etc/passwd' } },
      { signature: { ...signature, field: 'nobody' } },
      { signature, password: { owner: 'x' } },
    ]) {
      const refused = await generate(ann, id, { environment: 'production', data: {}, pdf });
      expect(refused.status).toBe(422);
      const body = await json(refused);
      expect(body.code).toBe('OUTPUT_INVALID');
      expect(JSON.stringify(body)).not.toContain('PRIVATE KEY');
    }
    expect(await balance()).toBe(before);
    const job = await ann.call(`/v1/workspaces/${ann.workspaceId}/jobs`, {
      body: { templateId: id, version: 1, output: 'zip', records: [{}], pdf: { signature } },
    });
    expect(job.status).toBe(422);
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

// Build item 3.4.

const dataSchema: DataSchemaNode = {
  type: 'object',
  required: ['number', 'items'],
  properties: {
    number: { type: 'string', minLength: 3 },
    items: {
      type: 'array',
      minItems: 1,
      items: {
        type: 'object',
        required: ['qty'],
        properties: { qty: { type: 'integer', minimum: 1 } },
      },
    },
  },
};

const checkedInvoice: TemplateDocument = build.template(
  [build.section([build.heading(1, [build.text('Invoice '), build.field('number')])])],
  { fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }], dataSchema },
);

const good = { number: 'INV-1', items: [{ qty: 1 }] };
const bad = { number: 'X', items: [{ qty: 0 }, {}] };

async function publishedChecked(s: Session): Promise<string> {
  const base = `/v1/workspaces/${s.workspaceId}/templates`;
  const created = await json(
    await s.call(base, { body: { name: 'Invoice', template: checkedInvoice } }),
  );
  expect(created.id).toBeString();
  expect((await s.call(`${base}/${created.id}/publish`, { method: 'POST' })).status).toBe(201);
  return created.id;
}

const at = (s: Session, id: string, action: string) =>
  `/v1/workspaces/${s.workspaceId}/templates/${id}/${action}`;

describe.skipIf(!hasDatabase)('validation and dry run', () => {
  it('checks data for free, listing every problem with its path', async () => {
    const ann = await signUp('Ann');
    const id = await publishedChecked(ann);
    const ok = await ann.call(at(ann, id, 'validate'), { body: { version: 1, data: good } });
    expect(ok.status).toBe(200);
    expect(await json(ok)).toEqual({ ok: true, version: 1, errors: [], warnings: [] });
    const result = await json(
      await ann.call(at(ann, id, 'validate'), { body: { version: 1, data: bad } }),
    );
    expect(result.ok).toBe(false);
    expect(result.errors.map((e: { path: string; code: string }) => [e.path, e.code])).toEqual([
      // In the canonical order of the schema's properties.
      ['items[0].qty', 'data.range'],
      ['items[1].qty', 'data.required'],
      ['number', 'data.length'],
    ]);
  });

  it('lays the document out on request, without a PDF', async () => {
    const ann = await signUp('Ann');
    const id = await publishedChecked(ann);
    const result = await json(
      await ann.call(at(ann, id, 'validate'), { body: { version: 1, data: good, layout: true } }),
    );
    expect(result).toMatchObject({ ok: true, pages: 1, errors: [] });
  });

  it('says when the template has no text in the language asked for (adr/0173)', async () => {
    const ann = await signUp('Ann');
    const id = await publishedChecked(ann);
    const result = await json(
      await ann.call(at(ann, id, 'validate'), {
        body: { version: 1, data: good, layout: true, language: 'fr' },
      }),
    );
    expect(result.warnings.map((w: { code: string }) => w.code)).toContain(
      'render.language_unavailable',
    );
    const bad = await ann.call(at(ann, id, 'validate'), {
      body: { version: 1, data: good, language: 'not a tag' },
    });
    expect(bad.status).toBe(400);
  });

  it('lets a viewer run the dry run', async () => {
    const ann = await signUp('Ann');
    const id = await publishedChecked(ann);
    const vic = await signUp('Vic');
    await addMember(ann, vic, 'viewer');
    const viewer = { ...vic, workspaceId: ann.workspaceId };
    expect(
      (await viewer.call(at(viewer, id, 'validate'), { body: { version: 1, data: good } })).status,
    ).toBe(200);
  });

  it('refuses invalid data before generating, with every problem', async () => {
    const ann = await signUp('Ann');
    const id = await publishedChecked(ann);
    const response = await ann.call(at(ann, id, 'generate'), { body: { version: 1, data: bad } });
    expect(response.status).toBe(422);
    const body = await json(response);
    expect(body.code).toBe('DATA_INVALID');
    expect(body.details.errors).toHaveLength(3);
  });

  it('refuses a job with an invalid record before queueing it, naming the record', async () => {
    const ann = await signUp('Ann');
    const id = await publishedChecked(ann);
    const response = await ann.call(`/v1/workspaces/${ann.workspaceId}/jobs`, {
      body: {
        templateId: id,
        version: 1,
        output: 'zip',
        records: [good, bad, good, { items: [] }],
      },
    });
    expect(response.status).toBe(422);
    const body = await json(response);
    expect(body.code).toBe('DATA_INVALID');
    expect(body.details.errors.map((e: { path: string }) => e.path)).toEqual([
      'records[1].items[0].qty',
      'records[1].items[1].qty',
      'records[1].number',
      'records[3].number',
      'records[3].items',
    ]);
    const jobs = await json(await ann.call(`/v1/workspaces/${ann.workspaceId}/jobs`));
    expect(jobs).toEqual([]);
  });

  it('starts a job once for one Idempotency-Key, and replays the answer', async () => {
    const ann = await signUp('Ann');
    const id = await publishedChecked(ann);
    const body = { templateId: id, version: 1, output: 'zip', records: [good] };
    const headers = { 'idempotency-key': `job-${crypto.randomUUID()}` };
    const first = await ann.call(`/v1/workspaces/${ann.workspaceId}/jobs`, { body, headers });
    expect(first.status).toBe(201);
    const again = await ann.call(`/v1/workspaces/${ann.workspaceId}/jobs`, { body, headers });
    expect(again.status).toBe(201);
    expect(again.headers.get('idempotent-replayed')).toBe('true');
    expect((await json(again)).id).toBe((await json(first)).id);
    const other = await ann.call(`/v1/workspaces/${ann.workspaceId}/jobs`, {
      body: { ...body, records: [good, good] },
      headers,
    });
    expect(other.status).toBe(422);
    expect((await json(other)).code).toBe('IDEMPOTENCY_KEY_REUSED');
    const sql = new SQL(process.env.DATABASE_URL as string, { max: 1 });
    try {
      // The app role sees rows only as a tenant; count as the workspace.
      const [row] = await sql.begin(async (tx) => {
        await tx`select set_config('app.tenant_id', ${ann.workspaceId}, true)`;
        return tx`select count(*)::int as n from generation_job`;
      });
      expect(row.n).toBe(1);
    } finally {
      await sql.close();
    }
  });
});

// Imports (build item 3.10, adr/0146): pdfme templates (blank or over a PDF), HTML documents with
// placeholders as fields, and fillable PDFs; each passes the schema and renders.
import { describe, expect, it } from 'bun:test';
import { hasDatabase } from '../../../test/env';
import { json, type Session, signUp, startApp } from '../../../test/helpers';

const ws = (s: Session) => `/v1/workspaces/${s.workspaceId}`;

/** A small PDF from its objects, with a correct cross-reference table. */
function pdf(objects: string[]): Uint8Array {
  let out = '%PDF-1.7\n';
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) out += `${String(offset).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(out);
}

const form = pdf([
  '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [4 0 R 5 0 R 6 0 R] >> >>',
  '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Annots [4 0 R 5 0 R 6 0 R] >>',
  '<< /FT /Tx /T (full_name) /Rect [72 760 300 780] /P 3 0 R /DA (/Helv 10 Tf 0 g) >>',
  '<< /FT /Btn /T (agree) /Rect [72 700 84 712] /P 3 0 R >>',
  '<< /FT /Sig /T (sign) /Rect [72 600 200 640] /P 3 0 R >>',
]);

async function uploadPdf(s: Session, bytes: Uint8Array) {
  const body = new FormData();
  body.append('file', new File([bytes], 'form.pdf'));
  const response = await fetch(`${startApp()}${ws(s)}/assets`, {
    method: 'POST',
    headers: { cookie: s.cookie, origin: startApp() },
    body,
  });
  expect(response.status).toBe(201);
  return json(response);
}

const imported = (s: Session, body: unknown) => s.call(`${ws(s)}/templates/import`, { body });

async function renders(s: Session, templateId: string, data: unknown) {
  const published = await s.call(`${ws(s)}/templates/${templateId}/publish`, { method: 'POST' });
  expect(published.status).toBe(201);
  const response = await s.call(`${ws(s)}/templates/${templateId}/generate`, {
    body: { version: 1, data },
  });
  expect(response.status).toBe(200);
  return new TextDecoder('latin1').decode(await response.arrayBuffer());
}

describe.skipIf(!hasDatabase)('imports', () => {
  it('imports a fillable PDF over its pages, skipping signatures', async () => {
    const ann = await signUp('Ann');
    const asset = await uploadPdf(ann, form);
    expect(asset).toMatchObject({ kind: 'pdf', mime: 'application/pdf', width: 595, height: 842 });
    const response = await imported(ann, { name: 'Form', format: 'pdf-form', assetId: asset.id });
    expect(response.status).toBe(201);
    const result = await json(response);
    expect(result.kind).toBe('designed');
    expect(result.report.warnings.map((w: { code: string }) => w.code)).toContain(
      'import.form_field_skipped',
    );
    const text = JSON.stringify(result.draft);
    expect(text).toContain(`"assetId":"${asset.id}"`);
    expect(text).toContain('full_name');
    const out = await renders(ann, result.id, { full_name: 'Ann Lee' });
    // The form's page is drawn under the fields.
    expect(out).toMatch(/\/Subtype\s*\/Form/);
    // The PDF asset is in use now.
    expect((await ann.call(`${ws(ann)}/assets/${asset.id}`, { method: 'DELETE' })).status).toBe(
      409,
    );
  });

  it('imports a pdfme template, its base PDF stored as an asset', async () => {
    const ann = await signUp('Ann');
    const source = {
      basePdf: `data:application/pdf;base64,${Buffer.from(form).toString('base64')}`,
      schemas: [
        [{ name: 'title', type: 'text', position: { x: 20, y: 20 }, width: 100, height: 10 }],
      ],
    };
    const response = await imported(ann, { name: 'Pdfme', format: 'pdfme', source });
    expect(response.status).toBe(201);
    const result = await json(response);
    expect(result.report.assets).toHaveLength(1);
    await renders(ann, result.id, { title: 'Hello' });

    const blank = await imported(ann, {
      name: 'Blank',
      format: 'pdfme',
      source: {
        basePdf: { width: 210, height: 297, padding: [0, 0, 0, 0] },
        schemas: [[{ name: 'n', type: 'text', position: { x: 10, y: 10 }, width: 50, height: 10 }]],
      },
    });
    expect(blank.status).toBe(201);
    const bad = await imported(ann, { name: 'Bad', format: 'pdfme', source: { schemas: 3 } });
    expect(bad.status).toBe(422);
    expect((await json(bad)).code).toBe('IMPORT_FAILED');
  });

  it('imports HTML with placeholders as fields and reports blocks', async () => {
    const ann = await signUp('Ann');
    const response = await imported(ann, {
      name: 'Letter',
      format: 'html',
      source: {
        html: '<h1>Dear {{customer.name}},</h1><p>{{#each items}}x{{/each}}</p>',
        css: 'h1 { color: #333 }',
      },
    });
    expect(response.status).toBe(201);
    const result = await json(response);
    const text = JSON.stringify(result.draft);
    expect(text).toContain('"r":"field","path":"customer.name"');
    expect(result.report.warnings.map((w: { code: string }) => w.code)).toContain(
      'import.html_blocks',
    );
    await renders(ann, result.id, { customer: { name: 'Ann' } });
  });
});

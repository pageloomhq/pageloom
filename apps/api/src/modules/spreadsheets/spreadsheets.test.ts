// Reading a spreadsheet into a template's records (build item 5.2, adr/0168), then a job from them.
// On a real port against PostgreSQL as the app role.
import { describe, expect, it } from 'bun:test';
import { build, type TemplateDocument } from '@pageloom/core';
import { hasDatabase } from '../../../test/env';
import { addMember, json, type Session, signUp } from '../../../test/helpers';
import { workbook } from '../../../test/spreadsheet.unit.test';

const fonts = { fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' as const }] };
const invoice: TemplateDocument = {
  ...build.template(
    [build.section([build.heading(1, [build.text('Invoice '), build.field('number')])])],
    fonts,
  ),
  dataSchema: {
    type: 'object',
    required: ['number'],
    properties: {
      number: { type: 'string', minLength: 1 },
      customer: { type: 'object', properties: { email: { type: 'string', format: 'email' } } },
      items: {
        type: 'array',
        items: {
          type: 'object',
          properties: { description: { type: 'string' }, qty: { type: 'integer' } },
        },
      },
    },
  },
} as TemplateDocument;

const ws = (s: Session) => `/v1/workspaces/${s.workspaceId}`;

async function published(s: Session): Promise<string> {
  const created = await json(
    await s.call(`${ws(s)}/templates`, { body: { name: 'Invoice', template: invoice } }),
  );
  expect(
    (await s.call(`${ws(s)}/templates/${created.id}/publish`, { method: 'POST' })).status,
  ).toBe(201);
  return created.id;
}

function read(s: Session, file: Blob, name: string, fields: Record<string, string>) {
  const form = new FormData();
  form.set('file', file, name);
  for (const [k, v] of Object.entries(fields)) form.set(k, v);
  return fetch(`${process.env.BETTER_AUTH_URL}${ws(s)}/spreadsheets/read`, {
    method: 'POST',
    headers: { cookie: s.cookie, origin: process.env.BETTER_AUTH_URL as string },
    body: form,
  });
}

const CSV =
  'Number;Email;Description;Qty\nINV-1;ann@example.com;Desk;2\nINV-1;;Chair;4\nINV-2;not-an-email;Lamp;1\n';

describe.skipIf(!hasDatabase)('spreadsheets', () => {
  it('reads CSV into grouped records with suggested fields and the data check’s problems', async () => {
    const s = await signUp('Sue');
    const templateId = await published(s);
    const r = await read(s, new Blob([CSV]), 'orders.csv', {
      templateId,
      version: '1',
      groupBy: '0',
    });
    expect(r.status).toBe(201);
    const body = await json(r);
    expect(body).toMatchObject({
      sheets: [],
      sheet: null,
      columns: ['Number', 'Email', 'Description', 'Qty'],
      rows: 3,
      mapping: ['number', 'customer.email', 'items[].description', 'items[].qty'],
      groupBy: 0,
      more: false,
    });
    expect(body.records).toEqual([
      {
        number: 'INV-1',
        customer: { email: 'ann@example.com' },
        items: [
          { description: 'Desk', qty: 2 },
          { description: 'Chair', qty: 4 },
        ],
      },
      {
        number: 'INV-2',
        customer: { email: 'not-an-email' },
        items: [{ description: 'Lamp', qty: 1 }],
      },
    ]);
    expect(body.problems).toHaveLength(1);
    expect(body.problems[0]).toMatchObject({ record: 1, path: 'customer.email' });
    // The records start a job as they are.
    const job = await s.call(`${ws(s)}/jobs`, {
      body: { templateId, version: 1, output: 'zip', records: body.records.slice(0, 1) },
    });
    expect(job.status).toBe(201);
  });

  it('reads a chosen sheet of a workbook with a given mapping', async () => {
    const s = await signUp('Wes');
    const templateId = await published(s);
    const book = workbook(
      {
        Notes: '',
        Orders:
          '<row r="1"><c t="inlineStr"><is><t>Ref</t></is></c><c t="inlineStr"><is><t>Item</t></is></c></row><row r="2"><c><v>1042</v></c><c t="inlineStr"><is><t>Desk</t></is></c></row>',
      },
      [],
    );
    const r = await read(s, new Blob([book]), 'orders.xlsx', {
      templateId,
      version: '1',
      sheet: 'Orders',
      mapping: JSON.stringify(['number', 'items[].description']),
    });
    const body = await json(r);
    expect(r.status).toBe(201);
    expect(body.sheets).toEqual(['Notes', 'Orders']);
    expect(body.records).toEqual([{ number: '1042', items: [{ description: 'Desk' }] }]);
    expect(body.problems).toEqual([]);
  });

  it('refuses unknown fields, bad mappings, unreadable files and readers without write access', async () => {
    const s = await signUp('Ref');
    const templateId = await published(s);
    const bad = await read(s, new Blob([CSV]), 'a.csv', {
      templateId,
      version: '1',
      mapping: '["nope"]',
    });
    expect(bad.status).toBe(400);
    expect((await json(bad)).code).toBe('MAPPING_INVALID');
    const notJson = await read(s, new Blob([CSV]), 'a.csv', {
      templateId,
      version: '1',
      mapping: '{',
    });
    expect((await json(notJson)).code).toBe('MAPPING_INVALID');
    const zip = await read(s, new Blob([new Uint8Array([0x50, 0x4b, 1, 2])]), 'a.xlsx', {
      templateId,
      version: '1',
    });
    expect((await json(zip)).code).toBe('SPREADSHEET_UNREADABLE');
    const empty = await read(s, new Blob(['\n\n']), 'a.csv', { templateId, version: '1' });
    expect((await json(empty)).code).toBe('SPREADSHEET_EMPTY');
    const viewer = await signUp('Vic');
    await addMember(s, viewer, 'viewer');
    const refused = await read(
      { ...viewer, workspaceId: s.workspaceId },
      new Blob([CSV]),
      'a.csv',
      {
        templateId,
        version: '1',
      },
    );
    expect(refused.status).toBe(403);
    // Not deployed to production, and no version named.
    const undeployed = await read(s, new Blob([CSV]), 'a.csv', { templateId });
    expect((await json(undeployed)).code).toBe('NOT_DEPLOYED');
  });
});

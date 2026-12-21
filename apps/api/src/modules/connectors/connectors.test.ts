// Data connectors (adr/0223): a web link with a secret header, an Airtable table read page by page
// and a Google Sheets tab, read for a template's records by a preview, a job and a schedule. Secrets
// are never shown again; a connector a schedule reads cannot be deleted; other workspaces see nothing.
// The outside services are a local stand-in on PAGELOOM_TEST_CONNECTORS_PORT.
import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { build, type TemplateDocument } from '@pageloom/core';
import { hasDatabase } from '../../../test/env';
import { json, type Session, signUp } from '../../../test/helpers';
import { sheetOf } from './connectors.service';

const fonts = { fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' as const }] };
const letter: TemplateDocument = {
  ...build.template(
    [build.section([build.heading(1, [build.text('Dear '), build.field('name')])])],
    fonts,
  ),
  dataSchema: {
    type: 'object',
    required: ['name'],
    properties: { name: { type: 'string', minLength: 1 }, city: { type: 'string' } },
  },
} as TemplateDocument;

const SECRET = 'Bearer s3cret-value-never-shown';
const TOKEN = 'patAirtableToken.never-shown';
const BASE = 'appABCDEFGHIJKLMN';
const seen: { airtablePages: number; airtableAuth: string[] } = {
  airtablePages: 0,
  airtableAuth: [],
};
let server: ReturnType<typeof Bun.serve> | undefined;

beforeAll(() => {
  server = Bun.serve({
    port: Number(process.env.PAGELOOM_TEST_CONNECTORS_PORT),
    hostname: '127.0.0.1',
    fetch(request) {
      const url = new URL(request.url);
      if (url.pathname === '/people.json') {
        if (request.headers.get('x-api-key') !== SECRET) return new Response('no', { status: 401 });
        return Response.json({ records: [{ name: 'Ada', city: 'London' }, { name: 'Bo' }] });
      }
      if (url.pathname === '/moved') {
        return new Response(null, { status: 302, headers: { location: '/people.json' } });
      }
      if (url.pathname === `/v0/${BASE}/People`) {
        seen.airtablePages += 1;
        seen.airtableAuth.push(request.headers.get('authorization') ?? '');
        if (url.searchParams.get('view') !== 'Grid')
          return new Response('no view', { status: 422 });
        if (!url.searchParams.get('offset')) {
          return Response.json({
            records: [
              { id: 'rec1', fields: { name: 'Cy', city: 'Paris', tags: ['a', 'b'] } },
              { id: 'rec2', fields: { name: 'Di' } },
            ],
            offset: 'next-page',
          });
        }
        return Response.json({ records: [{ id: 'rec3', fields: { name: 'Ed', city: 'Rome' } }] });
      }
      if (url.pathname === '/spreadsheets/d/sheet-1/export') {
        if (url.searchParams.get('format') !== 'csv' || url.searchParams.get('gid') !== '5') {
          return new Response('wrong', { status: 400 });
        }
        return new Response('name,city\nFay,Oslo\nGus,Lima\n', {
          headers: { 'content-type': 'text/csv' },
        });
      }
      if (url.pathname === '/spreadsheets/d/private/export') {
        return new Response('<html>Sign in</html>', { headers: { 'content-type': 'text/html' } });
      }
      return new Response('not found', { status: 404 });
    },
  });
});

afterAll(() => server?.stop(true));

const ws = (s: Session) => `/v1/workspaces/${s.workspaceId}`;
const stand = () => `http://127.0.0.1:${process.env.PAGELOOM_TEST_CONNECTORS_PORT}`;

async function deployed(s: Session): Promise<string> {
  const created = await json(
    await s.call(`${ws(s)}/templates`, { body: { name: 'Letter', template: letter } }),
  );
  await s.call(`${ws(s)}/templates/${created.id}/publish`, { method: 'POST' });
  await s.call(`${ws(s)}/templates/${created.id}/environments/production`, {
    method: 'PUT',
    body: { version: 1 },
  });
  return created.id;
}

describe('google sheets links', () => {
  it('finds the spreadsheet and tab', () => {
    expect(sheetOf('https://docs.google.com/spreadsheets/d/abc_DEF-1/edit#gid=42')).toEqual({
      spreadsheet: 'abc_DEF-1',
      gid: '42',
    });
    expect(sheetOf('https://docs.google.com/spreadsheets/d/abc/edit')).toEqual({
      spreadsheet: 'abc',
      gid: '0',
    });
    expect(() => sheetOf('https://example.com/spreadsheets/d/abc')).toThrow();
    expect(() => sheetOf('https://docs.google.com/document/d/abc')).toThrow();
    expect(() => sheetOf('https://docs.google.com/spreadsheets/d/abc#gid=x1')).toThrow();
  });
});

describe.skipIf(!hasDatabase)('data connectors', () => {
  it('reads a link with a secret header, which is never shown or sent on a redirect', async () => {
    const ann = await signUp('Ann');
    const templateId = await deployed(ann);
    const url = `${ws(ann)}/data-connectors`;

    const reserved = await ann.call(url, {
      body: {
        name: 'People',
        settings: { kind: 'link', url: `${stand()}/people.json`, header: 'Cookie', secret: 'x' },
      },
    });
    expect(reserved.status).toBe(400);

    const created = await ann.call(url, {
      body: {
        name: 'People',
        settings: {
          kind: 'link',
          url: `${stand()}/people.json`,
          header: 'X-Api-Key',
          secret: SECRET,
        },
      },
    });
    expect(created.status).toBe(201);
    const connector = await json(created);
    expect(connector).toMatchObject({ kind: 'link', hasSecret: true, lastReadAt: null });
    const listed = await (await ann.call(url)).text();
    expect(listed).not.toContain('s3cret');

    const preview = await ann.call(`${url}/${connector.id}/preview`, { body: { templateId } });
    expect(preview.status).toBe(200);
    expect(await json(preview)).toEqual({
      columns: null,
      mapping: null,
      count: 2,
      records: [{ name: 'Ada', city: 'London' }, { name: 'Bo' }],
    });
    expect((await json(await ann.call(`${url}/${connector.id}`))).lastReadAt).not.toBeNull();

    // Renaming keeps the secret; a redirect is refused while a secret is sent.
    const moved = await ann.call(`${url}/${connector.id}`, {
      method: 'PATCH',
      body: {
        name: 'Moved',
        settings: { kind: 'link', url: `${stand()}/moved`, header: 'X-Api-Key' },
      },
    });
    expect(moved.status).toBe(200);
    expect(await json(moved)).toMatchObject({ name: 'Moved', hasSecret: true });
    const refused = await ann.call(`${url}/${connector.id}/preview`, { body: { templateId } });
    expect(refused.status).toBe(502);
    expect((await json(refused)).code).toBe('CONNECTOR_READ_FAILED');
    expect((await json(await ann.call(`${url}/${connector.id}`))).lastError).toMatchObject({
      code: 'CONNECTOR_READ_FAILED',
    });

    // The audit trail says the settings changed, never what the secret is.
    const log = await (
      await ann.call(`${ws(ann)}/audit-events?action=data_connector.updated`)
    ).text();
    expect(log).not.toContain('s3cret');

    // Another workspace sees nothing.
    const bo = await signUp('Bo');
    expect((await bo.call(`${ws(bo)}/data-connectors/${connector.id}`)).status).toBe(404);
  });

  it('reads an Airtable table page by page and a Google Sheets tab, mapped by column name', async () => {
    const cy = await signUp('Cy');
    const templateId = await deployed(cy);
    const url = `${ws(cy)}/data-connectors`;
    const airtable = await json(
      await cy.call(url, {
        body: {
          name: 'Airtable people',
          settings: { kind: 'airtable', base: BASE, table: 'People', view: 'Grid', token: TOKEN },
        },
      }),
    );
    expect(airtable).toMatchObject({ settings: { base: BASE, table: 'People', view: 'Grid' } });
    expect(JSON.stringify(airtable)).not.toContain('never-shown');
    const read = await json(
      await cy.call(`${url}/${airtable.id}/preview`, { body: { templateId } }),
    );
    expect(read.columns).toEqual(['name', 'city', 'tags']);
    expect(read.mapping).toEqual(['name', 'city', null]);
    expect(read.count).toBe(3);
    expect(read.records).toEqual([
      { name: 'Cy', city: 'Paris' },
      { name: 'Di' },
      { name: 'Ed', city: 'Rome' },
    ]);
    expect(seen.airtablePages).toBe(2);
    expect(seen.airtableAuth).toEqual([`Bearer ${TOKEN}`, `Bearer ${TOKEN}`]);

    const sheets = await json(
      await cy.call(url, {
        body: {
          name: 'Sheet',
          settings: {
            kind: 'google-sheets',
            url: 'https://docs.google.com/spreadsheets/d/sheet-1/edit#gid=5',
          },
        },
      }),
    );
    expect(sheets).toMatchObject({
      settings: { spreadsheet: 'sheet-1', gid: '5' },
      hasSecret: false,
    });
    const rows = await json(await cy.call(`${url}/${sheets.id}/preview`, { body: { templateId } }));
    expect(rows.records).toEqual([
      { name: 'Fay', city: 'Oslo' },
      { name: 'Gus', city: 'Lima' },
    ]);

    const hidden = await json(
      await cy.call(url, {
        body: {
          name: 'Private',
          settings: {
            kind: 'google-sheets',
            url: 'https://docs.google.com/spreadsheets/d/private',
          },
        },
      }),
    );
    const signIn = await cy.call(`${url}/${hidden.id}/preview`, { body: { templateId } });
    expect(signIn.status).toBe(502);
    expect((await json(signIn)).message).toContain('Anyone with the link');
  });

  it('feeds a job and a schedule; a connector in use cannot be deleted', async () => {
    const di = await signUp('Di');
    const templateId = await deployed(di);
    const url = `${ws(di)}/data-connectors`;
    const sheets = await json(
      await di.call(url, {
        body: {
          name: 'Sheet',
          settings: {
            kind: 'google-sheets',
            url: 'https://docs.google.com/spreadsheets/d/sheet-1/edit#gid=5',
          },
        },
      }),
    );

    const both = await di.call(`${ws(di)}/jobs`, {
      body: {
        templateId,
        environment: 'production',
        output: 'zip',
        records: [{ name: 'X' }],
        connector: { id: sheets.id },
      },
    });
    expect(both.status).toBe(400);
    expect((await json(both)).code).toBe('RECORDS_REQUIRED');
    const job = await di.call(`${ws(di)}/jobs`, {
      body: { templateId, environment: 'production', output: 'zip', connector: { id: sheets.id } },
    });
    expect(job.status).toBe(201);
    expect((await json(job)).records).toBe(2);

    const schedule = await di.call(`${ws(di)}/schedules`, {
      body: {
        name: 'Weekly letters',
        templateId,
        cron: '0 9 * * 1',
        connectorId: sheets.id,
        output: 'zip',
      },
    });
    expect(schedule.status).toBe(201);
    const made = await json(schedule);
    expect(made).toMatchObject({ source: 'connector', connectorId: sheets.id, url: null });

    const ran = await json(await di.call(`${ws(di)}/schedules/${made.id}/run`, { method: 'POST' }));
    expect(ran.lastError).toBeNull();
    expect((await json(await di.call(`${ws(di)}/jobs/${ran.lastJobId}`))).records).toBe(2);

    const inUse = await di.call(`${url}/${sheets.id}`, { method: 'DELETE' });
    expect(inUse.status).toBe(409);
    expect((await json(inUse)).code).toBe('CONNECTOR_IN_USE');

    // The schedule moves to kept records; then the connector can go.
    await di.call(`${ws(di)}/schedules/${made.id}`, {
      method: 'PATCH',
      body: { records: [{ name: 'Kept' }] },
    });
    expect((await di.call(`${url}/${sheets.id}`, { method: 'DELETE' })).status).toBe(204);
  });
});

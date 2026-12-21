// Word export (adr/0217): the version filled with data as a .docx, billed per page like a PDF.
import { describe, expect, it } from 'bun:test';
import { build } from '@pageloom/core';
import { strFromU8, unzipSync } from 'fflate';
import { hasDatabase } from './env';
import { json, signUp, startApp } from './helpers';

const template = build.template(
  [
    build.section([
      build.heading(1, [build.text('Hello '), build.field('name')]),
      build.paragraph([build.text('Account: '), build.field('acct', { marks: { redact: 'pii' } })]),
    ]),
  ],
  {
    fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' as const }],
    dataSchema: { type: 'object', required: ['name'], properties: { name: { type: 'string' } } },
  },
);

describe.skipIf(!hasDatabase)('word export', () => {
  it('makes a .docx of the filled version, charged per page, and refuses bad data free', async () => {
    const ann = await signUp('Ann');
    const ws = `/v1/workspaces/${ann.workspaceId}`;
    const created = await json(
      await ann.call(`${ws}/templates`, { body: { name: 'T', template } }),
    );
    await ann.call(`${ws}/templates/${created.id}/publish`, { method: 'POST' });
    const balance = async () => (await json(await ann.call(`${ws}/credits`))).balance;
    const start = await balance();

    const made = await ann.call(`${ws}/templates/${created.id}/docx`, {
      body: {
        version: 1,
        data: { name: 'Asha', acct: '4321' },
        redact: ['pii'],
        fileName: 'letter',
      },
    });
    expect(made.status).toBe(200);
    expect(made.headers.get('content-type')).toContain('wordprocessingml');
    expect(made.headers.get('content-disposition')).toContain('letter.docx');
    expect(made.headers.get('x-pageloom-pages')).toBe('1');
    const doc = strFromU8(
      unzipSync(new Uint8Array(await made.arrayBuffer()))['word/document.xml'] as Uint8Array,
    );
    expect(doc).toContain('Asha');
    expect(doc).not.toContain('4321');
    expect(await balance()).toBe(start - 1);

    const bad = await ann.call(`${ws}/templates/${created.id}/docx`, {
      body: { version: 1, data: {} },
    });
    expect(bad.status).toBe(422);
    expect((await json(bad)).code).toBe('DATA_INVALID');
    expect(await balance()).toBe(start - 1);

    // A test key: free.
    const key = await json(
      await ann.call(`${ws}/api-keys`, { body: { name: 'CI', mode: 'test' } }),
    );
    const tried = await fetch(`${startApp()}${ws}/templates/${created.id}/docx`, {
      method: 'POST',
      headers: { authorization: `Bearer ${key.key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ version: 1, data: { name: 'Asha', acct: '1' } }),
    });
    expect(tried.status).toBe(200);
    await tried.arrayBuffer();
    expect(await balance()).toBe(start - 1);
  });
});

// Pageloom's own figures on /metrics (build item 6.5, adr/0213): pages by kind and mode, render
// time, refusals by code. Labels are kinds and codes, never IDs.
import { describe, expect, it } from 'bun:test';
import { hasDatabase } from './env';
import { json, signUp, startApp } from './helpers';

const base = startApp();

const template = {
  kind: 'html',
  html: '<h1>Receipt {{number}}</h1>',
  dataSchema: { type: 'object', required: ['number'], properties: { number: { type: 'string' } } },
};

const figures = async () => (await fetch(`${base}/metrics`)).text();
const value = (text: string, series: string) => {
  const line = text.split('\n').find((l) => l.startsWith(`${series} `));
  return line ? Number(line.slice(series.length + 1)) : 0;
};

describe.skipIf(!hasDatabase)('metrics', () => {
  it('counts pages, render time and refusals without IDs in labels', async () => {
    const ann = await signUp('Ann');
    const ws = `/v1/workspaces/${ann.workspaceId}`;
    const created = await json(
      await ann.call(`${ws}/templates`, { body: { name: 'Receipt', template } }),
    );
    await ann.call(`${ws}/templates/${created.id}/publish`, { method: 'POST' });
    const before = await figures();

    const ok = await ann.call(`${ws}/templates/${created.id}/generate`, {
      body: { version: 1, data: { number: 'R-1' } },
    });
    expect(ok.status).toBe(200);
    await ok.arrayBuffer();
    const bad = await ann.call(`${ws}/templates/${created.id}/generate`, {
      body: { version: 1, data: {} },
    });
    expect(bad.status).toBe(422);
    await Bun.sleep(50);

    const after = await figures();
    const pages = 'pageloom_pages_total{kind="generate",mode="live"}';
    expect(value(after, pages) - value(before, pages)).toBe(1);
    const renders = 'pageloom_render_seconds_count{kind="generate"}';
    expect(value(after, renders) - value(before, renders)).toBe(1);
    const refused = 'pageloom_refused_total{code="DATA_INVALID"}';
    expect(value(after, refused) - value(before, refused)).toBe(1);
    expect(after).not.toContain(ann.workspaceId);
    expect(after).not.toContain(created.id);
  });
});

// Starter templates (build item 4.12, adr/0163). Each one is valid, its sample data passes its own data
// schema, it lays out without design-check errors, and a template made from it publishes and prints.
import { describe, expect, it } from 'bun:test';
import { canonicalTemplate, type JsonValue, lintTemplate, validateData } from '@pageloom/core';
import { LATEST_PROFILE } from '@pageloom/engine';
import { starters } from '@pageloom/templates';
import { layoutVersion } from '@pageloom/worker/render';
import { hasDatabase } from '../../../test/env';
import { json, request, signUp, startApp } from '../../../test/helpers';
import { startersService } from './starters.service';

describe('starters', () => {
  it('have unique IDs and say what they are', () => {
    const ids = starters().map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const s of starters()) {
      expect(s.id).toMatch(/^[a-z][a-z0-9-]*$/);
      expect(s.name.length).toBeGreaterThan(0);
      expect(s.description.endsWith('.')).toBe(true);
    }
  });

  for (const starter of starters()) {
    describe(starter.id, () => {
      const doc = starter.template;

      it('is canonical and has no lint warnings', () => {
        expect(canonicalTemplate(doc)).toEqual(doc);
        expect(lintTemplate(doc)).toEqual([]);
      });

      it('has sample data its data schema accepts', () => {
        expect(doc.dataSchema).toBeDefined();
        const result = validateData(doc.dataSchema, doc.sampleData as JsonValue);
        expect(result.errors).toEqual([]);
      });

      it('lays out on one page without design-check errors or warnings', async () => {
        const laidOut = await layoutVersion({
          template: doc,
          data: doc.sampleData as JsonValue,
          profile: LATEST_PROFILE.name,
          now: new Date(0),
          images: [],
          fonts: [],
          pdfs: [],
          designCheck: {},
        });
        expect(laidOut.pages.length).toBe(1);
        const issues = (laidOut.report.design ?? []).map(
          (i) => `${i.severity} ${i.rule} ${i.message}`,
        );
        expect(issues).toEqual([]);
      });
    });
  }

  it('lists summaries with page sizes and gives copies', () => {
    const list = startersService.list();
    expect(list.map((s) => s.id)).toEqual(starters().map((s) => s.id));
    expect(list.find((s) => s.id === 'certificate')?.page.width).toBeGreaterThan(800);
    const copy = startersService.template('invoice');
    copy.sections = [];
    expect(startersService.template('invoice').sections.length).toBe(1);
  });
});

describe.skipIf(!hasDatabase)('starters over the API', () => {
  startApp();
  it('lists and serves starters without signing in', async () => {
    const list = await request('/v1/starters');
    expect(list.status).toBe(200);
    const summaries = (await json(list)) as { id: string; template?: unknown }[];
    expect(summaries.map((s) => s.id)).toContain('invoice');
    expect(summaries[0]?.template).toBeUndefined();
    const one = await request('/v1/starters/invoice');
    expect(one.status).toBe(200);
    expect((await json(one)).template.formatVersion).toBe(2);
    const missing = await request('/v1/starters/nope');
    expect(missing.status).toBe(404);
    expect((await json(missing)).code).toBe('STARTER_NOT_FOUND');
  });

  it('makes a template from a starter that publishes and prints its sample data', async () => {
    const ann = await signUp('Ann');
    const base = `/v1/workspaces/${ann.workspaceId}/templates`;
    const both = await ann.call(base, {
      body: { name: 'Both', starter: 'invoice', template: starters()[0]?.template },
    });
    expect(both.status).toBe(400);
    expect((await json(both)).code).toBe('ONE_SOURCE');
    expect((await ann.call(base, { body: { name: 'X', starter: 'nope' } })).status).toBe(404);

    const created = await json(
      await ann.call(base, { body: { name: 'My invoice', starter: 'invoice' } }),
    );
    expect(created.draft).toEqual(starters()[0]?.template);
    expect(created.warnings).toEqual([]);
    expect((await ann.call(`${base}/${created.id}/publish`, { method: 'POST' })).status).toBe(201);
    const printed = await ann.call(`${base}/${created.id}/generate`, {
      body: { version: 1, data: created.draft.sampleData },
    });
    expect(printed.status).toBe(200);
    expect(printed.headers.get('x-pageloom-pages')).toBe('1');
  });
});

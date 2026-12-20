// Regression checks before publishing (build item 4.11, adr/0162): the draft's data sets laid out with the
// published version and with the draft, breaking schema changes stopping a publish, and engine notes.
import { describe, expect, it, test } from 'bun:test';
import { type Block, build, type TemplateDocument } from '@pageloom/core';
import { LATEST_PROFILE, PROFILES } from '@pageloom/engine';
import { hasDatabase } from '../../../test/env';
import { json, type Session, signUp } from '../../../test/helpers';
import { changedPages, compareWithPublished, dataSets } from './regression.service';

const BUILTIN_FONTS = [{ id: 'body', family: 'Noto Sans', source: 'builtin' as const }];
const templates = (s: Session) => `/v1/workspaces/${s.workspaceId}/templates`;

const doc = (body: Block[], extra: Record<string, unknown> = {}): TemplateDocument =>
  ({
    ...build.template([build.section(body)], { fonts: BUILTIN_FONTS }),
    ...extra,
  }) as TemplateDocument;

const schema = {
  type: 'object',
  required: ['number'],
  properties: { number: { type: 'string' } },
};
const v1 = doc([build.heading(1, 'Invoice'), build.paragraph([build.field('number')])], {
  dataSchema: schema as never,
  sampleData: { number: 'A-1' } as never,
  sampleSets: [{ id: 'long', name: 'Long number', data: { number: 'A-1234567890' } }] as never,
});

/** Lines enough to fill more than a page. */
const filler = (count: number) =>
  Array.from({ length: count }, (_, i) =>
    build.paragraph(`Line ${i + 1} of the terms that make the document long.`),
  );

test('changed pages count pages on one side only', () => {
  expect(changedPages(['a', 'b'], ['a', 'b'])).toEqual([]);
  expect(changedPages(['a', 'b'], ['a', 'c', 'd'])).toEqual([2, 3]);
  expect(changedPages(['a', 'b'], [])).toEqual([1, 2]);
});

test('data sets: the sample data first, then the named sets', () => {
  expect(dataSets(v1).map((set) => [set.id, set.name])).toEqual([
    ['sample', 'Sample data'],
    ['long', 'Long number'],
  ]);
});

// No database: the comparison itself, with an older compatibility profile on the published side.
test('a newer profile shows in the engine notes, laid out apart from the draft', async () => {
  const old = PROFILES[0]?.name as string;
  expect(old).not.toBe(LATEST_PROFILE.name);
  // A long paragraph at the foot of the first page: profile 1 moves it whole, profile 2 splits it.
  const long = build.paragraph(
    Array.from({ length: 40 }, () => 'A sentence that wraps over several lines.').join(' '),
  );
  const template = doc([...filler(38), long]);
  const result = await compareWithPublished(
    template,
    3,
    { number: 1, engineVersion: '0.0.9', profile: old, template },
    {},
  );
  expect(result.against).toEqual({ number: 1, engineVersion: '0.0.9', profile: old });
  expect(result.engine.from).toEqual({ version: '0.0.9', profile: old });
  expect(result.engine.to.profile).toBe(LATEST_PROFILE.name);
  expect(result.engine.notes[0]).toContain('engine 0.0.9');
  expect(result.engine.notes).toContain(
    `Version 1 lays out with profile ${old}; this draft publishes with profile ${LATEST_PROFILE.name}.`,
  );
  expect(result.engine.notes).toEqual(expect.arrayContaining([...(LATEST_PROFILE.notes ?? [])]));
  // The draft is the published template: every change is the engine's.
  const [set] = result.sets;
  const [engineSet] = result.engine.sets;
  expect(set?.changedPages.length).toBeGreaterThan(0);
  expect(engineSet?.changedPages).toEqual(set?.changedPages as number[]);
  expect(result.schema).toEqual({ changes: [], breaking: false });
});

test('the same template with the same profile draws the same pages', async () => {
  const template = doc(filler(60));
  const result = await compareWithPublished(
    template,
    1,
    { number: 4, engineVersion: '0.1.0', profile: LATEST_PROFILE.name, template },
    {},
  );
  const [set] = result.sets;
  expect(set?.after.pages).toBe(2);
  expect(set?.before?.pageHashes).toEqual(set?.after.pageHashes as string[]);
  expect(set?.changedPages).toEqual([]);
  expect(result.engine.sets).toEqual([]);
});

describe.skipIf(!hasDatabase)('regression check over the API', () => {
  async function create(s: Session, template: TemplateDocument) {
    const response = await s.call(templates(s), { body: { name: 'Regression', template } });
    expect(response.status).toBe(201);
    const body = await json(response);
    return { id: body.id as string, revision: body.draftRevision as number };
  }
  async function save(s: Session, id: string, revision: number, template: TemplateDocument) {
    const response = await s.call(`${templates(s)}/${id}/draft`, {
      method: 'PUT',
      body: { template, revision },
    });
    expect(response.status).toBe(200);
    return (await json(response)).revision as number;
  }
  const compare = async (s: Session, id: string, body?: unknown) => {
    const response = await s.call(`${templates(s)}/${id}/regression`, {
      method: 'POST',
      ...(body !== undefined && { body }),
    });
    expect(response.status).toBe(201);
    return json(response);
  };
  const publish = (s: Session, id: string, body?: unknown) =>
    s.call(`${templates(s)}/${id}/publish`, {
      method: 'POST',
      ...(body !== undefined && { body }),
    });

  it('lays out each data set, before and after, and flags what changed', async () => {
    const ann = await signUp('Ann');
    const { id, revision } = await create(ann, v1);

    const first = await compare(ann, id);
    expect(first.against).toBeUndefined();
    expect(first.sets.map((set: { id: string }) => set.id)).toEqual(['sample', 'long']);
    expect(first.sets[0]).toMatchObject({ after: { pages: 1, errors: [] }, changedPages: [] });
    expect(first.sets[0].before).toBeUndefined();
    expect((await publish(ann, id)).status).toBe(201);

    // Unchanged: identical pages.
    const same = await compare(ann, id);
    expect(same.against).toMatchObject({ number: 1, profile: LATEST_PROFILE.name });
    for (const set of same.sets) {
      expect(set.changedPages).toEqual([]);
      expect(set.before.pageHashes).toEqual(set.after.pageHashes);
    }

    // A new title and a second page.
    const v2 = doc(
      [build.heading(1, 'Tax invoice'), build.paragraph([build.field('number')]), ...filler(60)],
      { dataSchema: schema as never, sampleData: v1.sampleData, sampleSets: v1.sampleSets },
    );
    const revision2 = await save(ann, id, revision, v2);
    const changed = await compare(ann, id);
    expect(changed.draftRevision).toBe(revision2);
    expect(changed.sets[0]).toMatchObject({
      before: { pages: 1 },
      after: { pages: 2 },
      changedPages: [1, 2],
    });
    expect(changed.schema).toEqual({ changes: [], breaking: false });
    expect(changed.engine.notes).toEqual([]);

    // Against an older version by number; an unknown one is a 404.
    expect((await compare(ann, id, { against: 1 })).against.number).toBe(1);
    const missing = await ann.call(`${templates(ann)}/${id}/regression`, {
      method: 'POST',
      body: { against: 9 },
    });
    expect(missing.status).toBe(404);
  });

  it('refuses a breaking schema change unless accepted, and records it', async () => {
    const ann = await signUp('Ann');
    const { id, revision } = await create(ann, v1);
    expect((await publish(ann, id)).status).toBe(201);

    const stricter = doc(v1.sections[0]?.body as Block[], {
      dataSchema: {
        ...schema,
        required: ['number', 'due'],
        properties: { ...schema.properties, due: { type: 'string', format: 'date' } },
      } as never,
      sampleData: { number: 'A-1', due: '2027-01-31' } as never,
      sampleSets: v1.sampleSets,
    });
    await save(ann, id, revision, stricter);
    const report = await compare(ann, id);
    expect(report.schema.breaking).toBe(true);
    expect(report.schema.changes).toEqual([
      expect.objectContaining({ code: 'field.added', path: 'due', breaking: true }),
    ]);
    // The named set lacks the new field: the draft refuses it, the published version did not.
    const long = report.sets[1];
    expect(long.before.errors).toEqual([]);
    expect(long.after.errors.map((e: { code: string }) => e.code)).toContain('data.required');

    const refused = await publish(ann, id);
    expect(refused.status).toBe(409);
    const body = await json(refused);
    expect(body.code).toBe('SCHEMA_BREAKING');
    expect(body.details.changes).toMatchObject([{ path: 'due', breaking: true }]);

    const accepted = await publish(ann, id, { acceptBreaking: true });
    expect(accepted.status).toBe(201);
    expect((await json(accepted)).number).toBe(2);
    const audit = await json(
      await ann.call(`/v1/workspaces/${ann.workspaceId}/audit-events?action=template.published`),
    );
    const events = audit.events as { changes: Record<string, { after: unknown }> | null }[];
    expect(events.map((event) => event.changes?.breakingSchemaChanges?.after)).toContainEqual([
      'due',
    ]);

    // Relaxing it again is not breaking.
    const relaxed = await compare(ann, id);
    expect(relaxed.schema.breaking).toBe(false);
  });
});

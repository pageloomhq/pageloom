// The design check over the API (build item 4.15, adr/0161): workspace settings, the check of a draft,
// and design errors stopping a publish.
import { describe, expect, it, test } from 'bun:test';
import { type Block, build, type TemplateDocument } from '@pageloom/core';
import { DESIGN_RULES } from '@pageloom/engine';
import { hasDatabase } from '../../../test/env';
import { addMember, json, type Session, signUp } from '../../../test/helpers';
import { RULES } from './design-check.schema';

const BUILTIN_FONTS = [{ id: 'body', family: 'Noto Sans', source: 'builtin' as const }];
const templates = (s: Session) => `/v1/workspaces/${s.workspaceId}/templates`;
const settings = (s: Session) => `/v1/workspaces/${s.workspaceId}/design-check`;

const doc = (body: Block[], sampleData?: Record<string, unknown>): TemplateDocument =>
  build.template([build.section(body)], {
    fonts: BUILTIN_FONTS,
    ...(sampleData && { sampleData: sampleData as never }),
  });
const pale = doc([
  build.paragraph([build.text('Hard to read', { color: '#CCCCCC' })], { id: 'pale' }),
]);
const clean = doc([build.heading(1, 'Invoice'), build.paragraph('Thank you.')]);

async function create(s: Session, template: TemplateDocument) {
  const response = await s.call(templates(s), { body: { name: 'Design', template } });
  expect(response.status).toBe(201);
  return (await json(response)).id as string;
}

test('the API lists the engine rules', () => {
  expect([...RULES]).toEqual([...DESIGN_RULES]);
});

describe.skipIf(!hasDatabase)('design check', () => {
  it('checks a draft and says what to fix', async () => {
    const ann = await signUp('Ann');
    const bad = await json(
      await ann.call(`${templates(ann)}/${await create(ann, pale)}/check`, { method: 'POST' }),
    );
    expect(bad.ok).toBe(false);
    expect(bad.errors).toEqual([]);
    expect(bad.pages).toBe(1);
    const [issue] = bad.design;
    expect(issue).toMatchObject({
      code: 'design.contrast',
      severity: 'error',
      blockId: 'pale',
      page: 0,
    });
    expect(issue.fix).toMatch(/^Darken the text to #/);
    const good = await json(
      await ann.call(`${templates(ann)}/${await create(ann, clean)}/check`, { method: 'POST' }),
    );
    expect(good).toMatchObject({ ok: true, design: [], errors: [], lint: [], settings: {} });
  });

  it('stops publishing on a design error, not on a warning, and follows the settings', async () => {
    const ann = await signUp('Ann');
    const id = await create(ann, pale);
    const refused = await ann.call(`${templates(ann)}/${id}/publish`, { method: 'POST' });
    expect(refused.status).toBe(422);
    const body = await json(refused);
    expect(body.code).toBe('TEMPLATE_NOT_PUBLISHABLE');
    expect(body.details.errors).toMatchObject([{ code: 'design.contrast', path: 'pale' }]);

    // Below 2:1 is an error by default; with the error line lower, the same text is only a warning.
    const tuned = await ann.call(settings(ann), {
      method: 'PUT',
      body: { contrast: { error: 1.5 } },
    });
    expect(tuned.status).toBe(200);
    const checked = await json(await ann.call(`${templates(ann)}/${id}/check`, { method: 'POST' }));
    expect(checked).toMatchObject({ ok: true, settings: { contrast: { error: 1.5 } } });
    expect(checked.design).toMatchObject([{ code: 'design.contrast', severity: 'warning' }]);
    expect((await ann.call(`${templates(ann)}/${id}/publish`, { method: 'POST' })).status).toBe(
      201,
    );

    await ann.call(settings(ann), { method: 'PUT', body: { off: ['contrast'] } });
    const off = await json(await ann.call(`${templates(ann)}/${id}/check`, { method: 'POST' }));
    expect(off.design).toEqual([]);
  });

  it('does not judge a draft its sample data cannot lay out', async () => {
    const ann = await signUp('Ann');
    const id = await create(
      ann,
      doc([build.paragraph([build.field('customer.name')], { id: 'p' })]),
    );
    const checked = await json(await ann.call(`${templates(ann)}/${id}/check`, { method: 'POST' }));
    expect(checked.ok).toBe(false);
    expect(checked.errors[0].code).toBe('data.required');
    expect((await ann.call(`${templates(ann)}/${id}/publish`, { method: 'POST' })).status).toBe(
      201,
    );
    const empty = await create(
      ann,
      doc([build.paragraph([build.field('customer.name')], { id: 'p' })], {
        customer: { name: '' },
      }),
    );
    const placeholder = await json(
      await ann.call(`${templates(ann)}/${empty}/check`, { method: 'POST' }),
    );
    expect(placeholder.design).toMatchObject([{ code: 'design.placeholder', blockId: 'p' }]);
  });

  it('lets owners and admins change the settings, and checks them', async () => {
    const ann = await signUp('Ann');
    expect(await json(await ann.call(settings(ann)))).toEqual({});
    const wrong = await ann.call(settings(ann), { method: 'PUT', body: { off: ['nonsense'] } });
    expect(wrong.status).toBe(400);
    const tooLow = await ann.call(settings(ann), {
      method: 'PUT',
      body: { contrast: { normal: 0 } },
    });
    expect(tooLow.status).toBe(400);
    const ed = await signUp('Ed');
    await addMember(ann, ed, 'editor');
    const refused = await ed.call(settings(ann), { method: 'PUT', body: { medium: 'screen' } });
    expect(refused.status).toBe(403);
    expect((await ed.call(settings(ann))).status).toBe(200);
    const saved = await ann.call(settings(ann), {
      method: 'PUT',
      body: { medium: 'screen', textSize: { min: 10 } },
    });
    expect(await json(saved)).toEqual({ medium: 'screen', textSize: { min: 10 } });
    expect(await json(await ed.call(settings(ann)))).toEqual({
      medium: 'screen',
      textSize: { min: 10 },
    });
  });
});

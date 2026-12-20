// The template assistant over the API (build item 5.4, adr/0171), answered by the mock model.
import { describe, expect, it, test } from 'bun:test';
import { build, runCommands, type TemplateDocument } from '@pageloom/core';
import { assistantTurn } from '@pageloom/db';
import { runWithContext, transaction, withTenant } from 'temenos';
import { hasDatabase } from '../../../test/env';
import { addMember, json, type Session, signUp } from '../../../test/helpers';
import { app } from '../../app';
import { mockStep } from '../../common/ai/mock-ai';
import { readStep } from '../../common/ai/steps';
import { db } from '../../database/db';

const FONTS = [{ id: 'body', family: 'Noto Sans', source: 'builtin' as const }];
const draft: TemplateDocument = build.template(
  [
    build.section([
      build.heading(1, 'Invoice', { id: 'title' }),
      build.paragraph('Thanks.', { id: 'p1' }),
    ]),
  ],
  { fonts: FONTS },
);
const templates = (s: Session) => `/v1/workspaces/${s.workspaceId}/templates`;

async function create(s: Session) {
  const response = await s.call(templates(s), { body: { name: 'Assisted', template: draft } });
  expect(response.status).toBe(201);
  return (await json(response)).id as string;
}

const ask = (s: Session, id: string, text: string, body: Record<string, unknown> = {}) =>
  s.call(`${templates(s)}/${id}/assistant`, {
    body: { draft, messages: [{ role: 'user', content: text }], ...body },
  });

test('the mock model asks what to do when it does not understand', () => {
  expect(mockStep([{ role: 'user', content: 'make it nicer' }])).toMatchObject({
    tool: 'ask_user',
  });
  expect(mockStep([{ role: 'user', content: 'add a heading "Terms"' }])).toMatchObject({
    tool: 'outline',
  });
});

describe.skipIf(!hasDatabase)('assistant', () => {
  it('adds a heading through editor commands the studio can apply', async () => {
    const ann = await signUp('Ann');
    const id = await create(ann);
    const response = await ask(ann, id, 'Please add a heading "Payment terms"');
    expect(response.status).toBe(200);
    const reply = await json(response);
    expect(reply).toMatchObject({
      reply: 'Added the heading "Payment terms".',
      choices: [],
      steps: 3,
    });
    expect(reply.commands).toHaveLength(1);
    const next = runCommands(draft, reply.commands);
    const body = next.sections[0]?.body ?? [];
    expect(body.map((b) => b.id)).toEqual(['title', 'p1', 'ai1']);
    expect(body[2]).toMatchObject({
      t: 'heading',
      level: 2,
      runs: [{ r: 'text', text: 'Payment terms' }],
    });
    const rows = await runWithContext(app, () =>
      withTenant(ann.workspaceId, () => transaction(() => db.select().from(assistantTurn))),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ templateId: id, model: 'mock', steps: 3, commands: 1 });
    expect(rows[0]?.inputTokens).toBeGreaterThan(0);
  });

  it('offers choices, and reports a command that fails without changing anything', async () => {
    const ann = await signUp('Ann');
    const id = await create(ann);
    const asked = await json(await ask(ann, id, 'make it nicer'));
    expect(asked).toMatchObject({ commands: [], steps: 1 });
    expect(asked.choices).toHaveLength(2);
    const failed = await json(await ask(ann, id, 'remove block nope'));
    expect(failed.commands).toEqual([]);
    expect(failed.reply).toStartWith('I could not make that change: error Command 1 (removeBlock)');
    const removed = await json(await ask(ann, id, 'remove block p1'));
    expect(removed.commands).toEqual([{ command: 'removeBlock', args: { id: 'p1' } }]);
  });

  it('refuses bad drafts and conversations, viewers, and strangers', async () => {
    const ann = await signUp('Ann');
    const id = await create(ann);
    const bad = await ask(ann, id, 'add a heading "X"', { draft: { sections: 'no' } });
    expect(bad.status).toBe(400);
    expect((await json(bad)).code).toBe('DRAFT_INVALID');
    const last = await ann.call(`${templates(ann)}/${id}/assistant`, {
      body: { draft, messages: [{ role: 'assistant', content: 'Hello' }] },
    });
    expect((await json(last)).code).toBe('LAST_NOT_USER');
    expect((await ask(ann, 'missing', 'add a heading "X"')).status).toBe(404);

    const vic = await signUp('Vic');
    await addMember(ann, vic, 'viewer');
    const viewer = await vic.call(`/v1/workspaces/${ann.workspaceId}/templates/${id}/assistant`, {
      body: { draft, messages: [{ role: 'user', content: 'add a heading "X"' }] },
    });
    expect(viewer.status).toBe(403);
    const eve = await signUp('Eve');
    const stranger = await eve.call(`/v1/workspaces/${ann.workspaceId}/templates/${id}/assistant`, {
      body: { draft, messages: [{ role: 'user', content: 'add a heading "X"' }] },
    });
    expect(stranger.status).toBe(404);
  });

  it("stops at the plan's daily turns", async () => {
    const ann = await signUp('Ann');
    const id = await create(ann);
    await runWithContext(app, () =>
      withTenant(ann.workspaceId, () =>
        transaction(async () => {
          for (let i = 0; i < 20; i += 1) {
            await db.insert(assistantTurn).values({
              id: Bun.randomUUIDv7(),
              templateId: id,
              model: 'mock',
              steps: 1,
              inputTokens: 1,
              outputTokens: 1,
              commands: 0,
            });
          }
        }),
      ),
    );
    const response = await ask(ann, id, 'add a heading "X"');
    expect(response.status).toBe(429);
    expect(await json(response)).toMatchObject({ code: 'ASSISTANT_LIMIT', details: { limit: 20 } });
  });
});

test('a model answer is checked like client input', () => {
  expect(readStep('{"say":"Hi","tool":"finish","input":"{}"}')).toEqual({
    say: 'Hi',
    tool: 'finish',
    input: '{}',
  });
  expect(readStep('{"say":"Hi","tool":"rm -rf","input":"{}"}')).toBeNull();
  expect(readStep('not json')).toBeNull();
  expect(readStep('{"say":1,"tool":"finish","input":"{}"}')).toBeNull();
});

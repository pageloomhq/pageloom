// Formulas from data (build item 3.11, M3; adr/0147): a question paper whose formulas come from
// the payload; bad LaTeX is refused with every path and position before anything is billed.
import { describe, expect, it } from 'bun:test';
import { build } from '@pageloom/core';
import { hasDatabase } from './env';
import { json, signUp } from './helpers';

const paper = {
  ...build.template(
    [
      build.section([
        build.heading(1, [build.text('Question paper')]),
        build.block({
          t: 'repeat',
          binding: 'questions',
          children: [
            build.paragraph([build.field('text')]),
            build.block({
              t: 'formula',
              mode: 'math',
              latex: 'x',
              binding: 'formula',
              display: 'block',
            } as never),
            build.paragraph([
              build.text('Balance: '),
              { r: 'formula', mode: 'chem', latex: '', binding: 'reaction' },
            ]),
          ],
        } as never),
      ]),
    ],
    { fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' as const }] },
  ),
  dataSchema: {
    type: 'object',
    required: ['questions'],
    properties: {
      questions: {
        type: 'array',
        items: {
          type: 'object',
          required: ['text', 'formula', 'reaction'],
          properties: {
            text: { type: 'string' },
            formula: { type: 'string', format: 'latex' },
            reaction: { type: 'string', format: 'latex-chem' },
          },
        },
      },
    },
  },
};

describe.skipIf(!hasDatabase)('question paper', () => {
  it('renders formulas from data and refuses bad LaTeX unbilled', async () => {
    const ann = await signUp('Ann');
    const ws = `/v1/workspaces/${ann.workspaceId}`;
    const created = await ann.call(`${ws}/templates`, { body: { name: 'Paper', template: paper } });
    expect(created.status).toBe(201);
    const { id } = await json(created);
    const published = await ann.call(`${ws}/templates/${id}/publish`, { method: 'POST' });
    expect(published.status).toBe(201);
    const start = (await json(await ann.call(`${ws}/credits`))).balance;
    const good = await ann.call(`${ws}/templates/${id}/generate`, {
      body: {
        version: 1,
        data: {
          questions: [
            { text: 'Simplify.', formula: '\\frac{x^2-1}{x+1}', reaction: 'H2 + O2 -> H2O' },
            { text: 'Solve.', formula: 'x^2 = 4', reaction: 'Na + Cl2 -> NaCl' },
          ],
        },
      },
    });
    expect(good.status).toBe(200);
    await good.arrayBuffer();
    const bad = await ann.call(`${ws}/templates/${id}/generate`, {
      body: {
        version: 1,
        data: {
          questions: [
            { text: 'A', formula: '\\fracc{1}', reaction: 'H2O' },
            { text: 'B', formula: 'x', reaction: 'H2O}' },
          ],
        },
      },
    });
    expect(bad.status).toBe(422);
    const body = await json(bad);
    expect(body.code).toBe('DATA_INVALID');
    expect(body.details.errors.map((e: { path: string }) => e.path)).toEqual([
      'questions[0].formula',
      'questions[1].reaction',
    ]);
    // The dry run says the same, free.
    const checked = await json(
      await ann.call(`${ws}/templates/${id}/validate`, {
        body: {
          version: 1,
          data: { questions: [{ text: 'A', formula: '\\fracc', reaction: 'X' }] },
        },
      }),
    );
    expect(checked.ok).toBe(false);
    expect((await json(await ann.call(`${ws}/credits`))).balance).toBe(start - 1);
  });
});

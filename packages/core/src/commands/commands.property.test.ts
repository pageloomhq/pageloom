import { expect, test } from 'bun:test';
import fc from 'fast-check';
import { invoice } from '../model/testing/fixtures';
import type { Block, TemplateDocument } from '../model/types';
import { validateTemplate } from '../model/validate';
import { hashTemplate } from '../serialize/hash';
import { insertBlock, moveBlock, updateBlock, wrapInStack } from './blocks';
import { CommandError } from './error';
import { insertField, setRunMarks } from './inline';
import { survey } from './locate';

type Step = { kind: number; a: number; b: number; c: number };

const steps = fc.array(
  fc.record({ kind: fc.nat(6), a: fc.nat(40), b: fc.nat(40), c: fc.nat(40) }),
  { maxLength: 25 },
);

/** Applies one random command. A rejected command leaves the template unchanged. */
function apply(template: TemplateDocument, { kind, a, b, c }: Step, n: number) {
  const ids = [...survey(template).blocks.keys()];
  const pick = (i: number) => ids[i % ids.length] as string;
  const id = `n${n}`;
  const block: Block = { id, t: 'paragraph', runs: [{ r: 'text', text: 'abc' }] };
  const container: Block = { id, t: 'stack', children: [] };
  try {
    switch (kind) {
      case 0:
        return insertBlock(template, { block, at: { after: pick(a) } });
      case 1:
        return insertBlock(template, { block: container, at: { before: pick(a) } });
      case 2:
        return moveBlock(template, {
          id: pick(a),
          to: c % 2 ? { after: pick(b) } : { parent: { block: pick(b) } },
        });
      case 3:
        return wrapInStack(template, {
          ids: [pick(a), pick(b)].slice(0, 1 + (c % 2)),
          stackId: id,
        });
      case 4:
        return updateBlock(template, { id: pick(a), set: { keepTogether: c % 2 === 0 } });
      case 5:
        return setRunMarks(template, {
          target: { block: pick(a) },
          from: Math.min(b, c) % 8,
          to: Math.max(b, c) % 12,
          marks: { bold: c % 3 === 0 ? null : true },
        });
      default:
        return insertField(template, { target: { block: pick(a) }, at: b % 8, path: 'total' });
    }
  } catch (error) {
    if (error instanceof CommandError) return template;
    throw error;
  }
}

const run = (list: Step[]) => list.reduce(apply, structuredClone(invoice));

test('any command sequence keeps the template valid and its IDs unique', () => {
  fc.assert(
    fc.property(steps, (list) => {
      const result = run(list);
      expect(validateTemplate(result).ok).toBe(true);
      const found = survey(result);
      expect(found.blocks.size).toBe(found.count);
      // No block is lost: commands only add and rearrange.
      expect(found.blocks.has('b1') && found.blocks.has('b2')).toBe(true);
    }),
    { numRuns: 200 },
  );
});

test('replaying commands gives the same template', async () => {
  await fc.assert(
    fc.asyncProperty(steps, async (list) => {
      expect(await hashTemplate(run(list))).toBe(await hashTemplate(run(list)));
    }),
    { numRuns: 50 },
  );
});

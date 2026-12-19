import { describe, expect, test } from 'bun:test';
import { build, insertBlock, validateTemplate } from '@pageloom/core';
import { BLOCK_KINDS, FLOW_ONLY, newId, usedIds } from './catalog';

const blank = () =>
  build.template([build.section([build.paragraph([build.text('Hi')])])], {
    fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }],
  });

describe('block catalogue', () => {
  for (const kind of BLOCK_KINDS.filter((k) => k.create)) {
    test(`${kind.label} makes a valid block in flow and on a canvas`, () => {
      const template = blank();
      const section = template.sections[0]?.id as string;
      const id = newId(template);
      const flow = insertBlock(template, {
        block: kind.create?.(id) as never,
        at: { parent: { section } },
      });
      const result = validateTemplate(flow);
      expect(result.ok ? [] : result.errors.map((e) => `${e.path}: ${e.message}`)).toEqual([]);
      if (FLOW_ONLY.has(kind.id)) return;
      const canvasId = newId(template);
      const withCanvas = insertBlock(template, {
        block: { id: canvasId, t: 'canvas', height: 'page', children: [] } as never,
        at: { parent: { section } },
      });
      const placed = insertBlock(withCanvas, {
        block: kind.create?.(newId(withCanvas)) as never,
        at: { parent: { block: canvasId } },
        frame: { x: 10, y: 10, w: kind.size.w, h: kind.size.h, rotation: 0 },
      });
      expect(validateTemplate(placed).ok).toBe(true);
    });
  }

  test('new IDs avoid every used ID and their child prefixes', () => {
    const template = blank();
    const values = [0, 0, 0.5];
    const first = newId(template, () => values.shift() ?? 0.5);
    expect(usedIds(template).has(first)).toBe(false);
    expect(first).toMatch(/^b[0-9a-z]{6}$/);
  });
});

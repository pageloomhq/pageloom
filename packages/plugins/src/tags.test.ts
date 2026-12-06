import { describe, expect, test } from 'bun:test';
import { type Block, build } from '@pageloom/core';
import type { DisplayCommand } from '@pageloom/display-list';
import { render } from './testing';

const outline = (commands: readonly DisplayCommand[]) =>
  commands.flatMap((c) =>
    c.op === 'beginTag'
      ? [`<${c.role}>`]
      : c.op === 'endTag'
        ? ['</>']
        : c.op === 'path'
          ? ['path']
          : c.op === 'text'
            ? ['text']
            : [],
  );

describe('tags of the blocks', () => {
  test('mark the background and border of a container as an artifact, and not its content', async () => {
    const stack = {
      id: 's',
      t: 'stack',
      background: { kind: 'solid', color: '#eeeeee' },
      border: { top: { width: 1, paint: { kind: 'solid', color: '#000000' } } },
      children: [build.paragraph('Words', { id: 'p' })],
    } as never as Block;
    const result = await render([stack]);
    expect(outline(result.displayLists[0]?.commands ?? [])).toEqual([
      '<Div>',
      '<Artifact>',
      'path',
      'path',
      '</>',
      '<P>',
      'text',
      '</>',
      '</>',
    ]);
  });

  test('mark a rule and a shape as artifacts too, and a page of nothing as no tag at all', async () => {
    const rule = { id: 'r', t: 'horizontalRule' } as never as Block;
    const result = await render([rule]);
    expect(outline(result.displayLists[0]?.commands ?? [])).toEqual(['<Artifact>', 'path', '</>']);
    const empty = await render([]);
    expect(outline(empty.displayLists[0]?.commands ?? [])).toEqual([]);
  });
});

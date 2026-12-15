// Components, repeats and conditions nested at random, against a plain reading of the same rules.
import { describe, expect, test } from 'bun:test';
import { type Block, build } from '@pageloom/core';
import fc from 'fast-check';
import { render, runsOf } from './testing';

type Node =
  | { kind: 'text' }
  | { kind: 'if'; holds: boolean; children: Node[]; otherwise: Node[] }
  | { kind: 'repeat'; items: number; children: Node[] }
  | { kind: 'use'; component: number };

const { nodes } = fc.letrec<{ node: Node; nodes: Node[] }>((tie) => ({
  nodes: fc.array(tie('node'), { maxLength: 3 }),
  node: fc.oneof(
    { depthSize: 'small', withCrossShrink: true },
    fc.record({ kind: fc.constant('text' as const) }),
    fc.record({ kind: fc.constant('use' as const), component: fc.nat(2) }),
    fc.record({
      kind: fc.constant('if' as const),
      holds: fc.boolean(),
      children: tie('nodes'),
      otherwise: tie('nodes'),
    }),
    fc.record({
      kind: fc.constant('repeat' as const),
      items: fc.nat(2),
      children: tie('nodes'),
    }),
  ),
}));

/** The blocks of a tree, with the data its repeats read and the components it uses. */
function templateOf(body: Node[], shared: Node[][]) {
  let next = 0;
  const data: Record<string, unknown[]> = { none: [], one: [{}], two: [{}, {}] };
  const lists = ['none', 'one', 'two'];
  // A component may use only those after it, so that none uses itself.
  const blocks = (found: Node[], owner: number): Block[] =>
    found.map((node) => {
      const id = `b${next++}`;
      if (node.kind === 'if') {
        const [children, otherwise] = [node.children, node.otherwise].map((n) => blocks(n, owner));
        const when = String(node.holds);
        return { id, t: 'if', when, children, else: otherwise } as never as Block;
      }
      if (node.kind === 'repeat') {
        const binding = `$root.${lists[node.items]}`;
        const children = blocks(node.children, owner);
        return { id, t: 'repeat', binding, children } as never as Block;
      }
      const component = node.kind === 'use' ? owner + 1 + node.component : shared.length;
      if (node.kind === 'use' && component < shared.length) {
        return { id, t: 'component', ref: `c${component}` } as never as Block;
      }
      return build.paragraph(id, { id }) as Block;
    });
  const components = Object.fromEntries(shared.map((n, i) => [`c${i}`, blocks(n, i)]));
  return { body: blocks(body, -1), components, data };
}

/** The IDs of the template's paragraphs, in the order the rules show them. */
function shownBy(list: Block[], components: Record<string, Block[]>): string[] {
  return list.flatMap((block) => {
    const found = block as never as {
      t: string;
      when: string;
      binding: string;
      ref: string;
      children: Block[];
      else: Block[];
    };
    if (found.t === 'if') {
      return shownBy(found.when === 'true' ? found.children : found.else, components);
    }
    if (found.t === 'component') return shownBy(components[found.ref] ?? [], components);
    if (found.t !== 'repeat') return [block.id];
    const items = ['$root.none', '$root.one', '$root.two'].indexOf(found.binding);
    return Array.from({ length: items }, () => shownBy(found.children, components)).flat();
  });
}

describe('expansion', () => {
  test('shows what the rules say, each block once with an ID of its own', async () => {
    const shared = fc.array(nodes, { minLength: 3, maxLength: 3 });
    await fc.assert(
      fc.asyncProperty(nodes, shared, async (body, parts) => {
        const template = templateOf(body, parts);
        const lay = () =>
          render(template.body, template.data as never, 14_000, {}, undefined, template.components);
        const result = await lay();
        const ids = result.pages.flatMap((page) => page.content.map((found) => found.box.id));
        expect(new Set(ids).size).toBe(ids.length);
        expect(runsOf(result).map((run) => run.text)).toEqual(
          shownBy(template.body, template.components),
        );
        const again = await lay();
        expect(again.pages.flatMap((p) => p.content.map((found) => found.box.id))).toEqual(ids);
      }),
      { seed: 41, numRuns: 60 },
    );
  });

  test('leads each link to the copy beside it, however deep', async () => {
    const jump = (id: string, to: string) =>
      build.paragraph([build.text(id, { link: `#${to}` })], { id }) as Block;
    const inner = [jump('see', 'end'), build.paragraph('end', { id: 'end' }) as Block];
    const use = (id: string, ref: string) => ({ id, t: 'component', ref }) as never as Block;
    const components = { a: [use('ua', 'b')], b: inner };
    const rows = { id: 'r', t: 'repeat', binding: 'rows', children: [use('u', 'a')] };
    const body = [jump('out', 'end'), rows as never as Block];
    const result = await render(body, { rows: [{}, {}] }, 600, {}, undefined, components);
    const targets = result.displayLists.flatMap((list) =>
      list.commands.flatMap((c) =>
        c.op === 'link' && 'blockId' in c.target ? [c.target.blockId] : [],
      ),
    );
    expect(targets).toEqual(['end~0@u@ua', 'end~0@u@ua', 'end~1@u@ua']);
  });

  test('refuses more style rules than the work of a document allows', async () => {
    const rules = Array.from({ length: 50 }, () => ({ when: 'false', style: {} }));
    const styled = { ...build.paragraph('x', { id: 'x' }), styleWhen: rules } as never as Block;
    const rows = Array.from({ length: 30_000 }, () => ({}));
    const repeat = { id: 'r', t: 'repeat', binding: 'rows', children: [styled] };
    await expect(render([repeat as never as Block], { rows })).rejects.toThrow('expr.limit');
  }, 30_000);

  test('says which rule of which block has a style that cannot be set', async () => {
    const styled = {
      ...build.paragraph('x', { id: 'x' }),
      styleWhen: [
        {
          when: 'false',
          style: { outline: { width: 1, paint: { kind: 'solid', color: '#000000' } } },
        },
      ],
    } as never as Block;
    await expect(render([styled])).rejects.toThrow('x.styleWhen[0].style.outline');
  });
});

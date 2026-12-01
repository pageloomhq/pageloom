// A plugin with the least behaviour, to prove the lifecycle can be implemented from this package.
import { expect, test } from 'bun:test';
import type { DisplayCommand } from '@pageloom/display-list';
import type { BlockPlugin, LayoutBox, PluginRegistry, TSchema } from '@pageloom/engine';

interface GapProps {
  height: number;
}

const gap: BlockPlugin<GapProps> = {
  apiVersion: 1,
  type: 'x-example/gap',
  version: 1,
  schema: { type: 'object' } as unknown as TSchema,
  defaults: { height: 12 },
  validate: (block, { path }) =>
    block.props.height >= 0
      ? []
      : [
          {
            code: 'template.schema',
            message: 'The height is negative.',
            stage: 'template',
            severity: 'error',
            path,
          },
        ],
  dataPaths: () => [],
  measure: (block, _ctx, { maxWidth }) => ({ min: 0, max: maxWidth, height: block.props.height }),
  layout: (block, _ctx, width): LayoutBox => ({
    id: block.id,
    kind: 'atomic',
    x: 0,
    y: 0,
    width,
    height: block.props.height,
    children: [],
    breaks: [],
    keep: { keepTogether: true },
    source: { blockId: block.id, path: '' },
  }),
  draw: (box, ctx) => ctx.emit({ op: 'anchor', blockId: box.source.blockId }),
  tags: () => 'Artifact',
};

test('a typed plugin goes into a registry of any plugin', () => {
  const registry: PluginRegistry = {
    get: (type) => (type === gap.type ? gap : undefined),
  };
  expect(registry.get('x-example/gap')?.version).toBe(1);
  expect(registry.get('x-example/other')).toBeUndefined();
});

test('draws with display commands only', () => {
  const commands: DisplayCommand[] = [];
  const box = gap.layout(
    { id: 'g', t: gap.type, props: gap.defaults },
    { data: null, resources: {} as never, layoutChildren: () => [] },
    100,
  );
  gap.draw(box, { origin: { x: 0, y: 0 }, emit: (command) => commands.push(command) });
  expect(commands).toEqual([{ op: 'anchor', blockId: 'g' }]);
});

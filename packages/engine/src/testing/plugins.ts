// The smallest plugins that exercise the engine: a paragraph that cannot be split, and a list of
// rows whose first row repeats. The real blocks are in `@pageloom/plugins`.
import type { BuiltInBlock } from '@pageloom/core';
import type { LayoutBox } from '../contracts/layout';
import type { BlockPlugin, PluginRegistry, StoredBlock, TSchema } from '../contracts/plugin';

type Paragraph = Extract<BuiltInBlock, { t: 'paragraph' | 'heading' }>;

const runText = (block: Paragraph) =>
  block.runs.map((run) => (run.r === 'text' ? run.text : '?')).join('');

const common = {
  apiVersion: 1 as const,
  version: 1,
  schema: { type: 'object' } as unknown as TSchema,
  validate: () => [],
  dataPaths: () => [],
  draw: () => {},
};

const paragraph: BlockPlugin<Paragraph> = {
  ...common,
  type: 'paragraph',
  defaults: { runs: [] },
  resources: (block) => [{ kind: 'text', text: runText(block) }],
  measure: (block, { text, style }) =>
    text.measure({ runs: [{ text: runText(block), style }], style }),
  layout(block, { text, style }, width) {
    const { lines, height } = text.layout(
      { runs: [{ text: runText(block), style }], style },
      width,
    );
    return {
      id: block.id,
      kind: 'block',
      type: 'paragraph',
      x: 0,
      y: 0,
      width,
      height,
      lines,
      children: [],
      breaks: [],
      keep: {},
      source: { blockId: block.id, path: block.id },
    };
  },
  tags: () => 'P',
};

export const ROW = 20;

/** Rows of one height from the top, the first of which repeats. */
export function rowsBox(id: string, count: number, header = true, keep = {}): LayoutBox {
  const children = Array.from(
    { length: count },
    (_, i): LayoutBox => ({
      id: `${id}.${i}`,
      kind: 'row',
      type: 'table',
      x: 0,
      y: i * ROW,
      width: 100,
      height: ROW,
      children: [],
      breaks: [],
      keep: {},
      source: { blockId: id, path: id },
    }),
  );
  return {
    id,
    kind: 'block',
    type: 'table',
    x: 0,
    y: 0,
    width: 100,
    height: count * ROW,
    children,
    breaks: children.slice(1).map((row) => ({ at: row.y, cost: 0, kind: 'between-rows' })),
    ...(header && { repeat: children.slice(0, 1) }),
    keep,
    source: { blockId: id, path: id },
  };
}

/** Divides a box of rows between two of them. */
export function splitRows(box: LayoutBox, at: number): [LayoutBox, LayoutBox] {
  const part = (children: LayoutBox[], height: number, offset: number): LayoutBox => ({
    ...box,
    height,
    children: children.map((child) => ({ ...child, y: child.y - offset })),
    breaks: box.breaks
      .map((found) => ({ ...found, at: found.at - offset }))
      .filter((found) => found.at > 0 && found.at < height),
  });
  return [
    part(
      box.children.filter((child) => child.y < at),
      at,
      0,
    ),
    part(
      box.children.filter((child) => child.y >= at),
      box.height - at,
      at,
    ),
  ];
}

type Table = Extract<BuiltInBlock, { t: 'table' }>;

/** Static rows only, as many as the table has. */
const table: BlockPlugin<Table> = {
  ...common,
  type: 'table',
  defaults: { columns: [] },
  measure: () => ({ min: 0, max: 100 }),
  layout: (block) => rowsBox(block.id, block.rows?.length ?? 0),
  fragment: (box, at) => splitRows(box, at.at),
  tags: () => 'Table',
};

type Stack = Extract<BuiltInBlock, { t: 'stack' | 'row' | 'grid' }>;

/** Its children one under another. */
const stack: BlockPlugin<Stack> = {
  ...common,
  type: 'stack',
  defaults: { children: [] },
  measure: (block, { measureChildren }, constraints) =>
    measureChildren(block.children, constraints),
  layout(block, { layoutChildren }, width) {
    let height = 0;
    const children = layoutChildren(block.children, width).map((child) => {
      const placed = { ...child, y: height };
      height += child.height;
      return placed;
    });
    return {
      id: block.id,
      kind: 'block',
      type: 'stack',
      x: 0,
      y: 0,
      width,
      height,
      children,
      breaks: [],
      keep: {},
      source: { blockId: block.id, path: block.id },
    };
  },
  tags: () => 'Div',
};

export const testPlugins: PluginRegistry = {
  get: (type) =>
    [paragraph, table, stack].find((plugin) => plugin.type === type) as
      | BlockPlugin<StoredBlock>
      | undefined,
};

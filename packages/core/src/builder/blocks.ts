// Blocks for the template builder. A block built without an ID has an empty one, which
// `template` fills in.
import type { Block, BlockBase, BlockContent, Column, ImageSource } from '../model/types';
import { type Content, runs } from './runs';

/** The options of a block type: its properties without the ones given as arguments. */
// Two parts: TypeScript cannot omit properties from the intersection of both.
type Options<T extends BlockContent['t'], Given extends string = never> = Omit<BlockBase, 'id'> &
  Omit<Extract<BlockContent, { t: T }>, 't' | Given> & { id?: string };

type WithoutId<T> = T extends unknown ? Omit<T, 'id'> & { id?: string } : never;

/** Any block type, including plugin blocks. */
export const block = (content: WithoutId<Block>): Block =>
  // Not a spread: TypeScript cannot represent one over every block type.
  Object.assign({ id: '' }, content) as Block;

type TextOptions = Options<'paragraph' | 'heading', 'runs' | 'level'>;

export const paragraph = (content: Content, options: TextOptions = {}): Block => ({
  id: '',
  ...options,
  t: 'paragraph',
  runs: runs(content),
});

export const heading = (
  level: 1 | 2 | 3 | 4 | 5 | 6,
  content: Content,
  options: TextOptions = {},
): Block => ({ id: '', ...options, t: 'heading', level, runs: runs(content) });

type ContainerOptions = Options<'stack' | 'row' | 'grid', 'children'>;

const container = (
  t: 'stack' | 'row' | 'grid',
  children: Block[],
  options: ContainerOptions,
): Block => ({ id: '', ...options, t, children });

/** Blocks one under another. */
export const stack = (children: Block[], options: ContainerOptions = {}): Block =>
  container('stack', children, options);

/** Blocks side by side. */
export const row = (children: Block[], options: ContainerOptions = {}): Block =>
  container('row', children, options);

export const grid = (
  columns: number,
  children: Block[],
  options: Omit<ContainerOptions, 'columns'> = {},
): Block => container('grid', children, { ...options, columns });

export const column = (header: Content, options: Omit<Column, 'header'> = {}): Column => ({
  ...options,
  header: runs(header),
});

export const table = (columns: Column[], options: Options<'table', 'columns'> = {}): Block => ({
  id: '',
  ...options,
  t: 'table',
  columns,
});

/** Pairs of a label and a value. */
export const keyValue = (
  items: readonly (readonly [Content, Content])[],
  options: Omit<Options<'keyValue', 'items'>, 'layout'> & { layout?: 'columns' | 'inline' } = {},
): Block => ({
  id: '',
  layout: 'columns',
  ...options,
  t: 'keyValue',
  // A list bound to data has no items of its own.
  ...(options.binding === undefined && {
    items: items.map(([label, value]) => ({ label: runs(label), value: runs(value) })),
  }),
});

export const image = (source: ImageSource, options: Options<'image', 'source'> = {}): Block => ({
  id: '',
  ...options,
  t: 'image',
  source,
});

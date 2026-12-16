// A plugin with the least behaviour, to prove the lifecycle can be implemented from this package.
import { expect, test } from 'bun:test';
import type { BuiltInBlock } from '@pageloom/core';
import type { DisplayCommand } from '@pageloom/display-list';
import {
  type BlockPlugin,
  GROUP_BOX_TYPE,
  type LayoutBox,
  type LayoutContext,
  type PluginRegistry,
  type StoredBlock,
  type TSchema,
} from '@pageloom/engine';

type ImageBlock = Extract<BuiltInBlock, { t: 'image' }>;

/** What the box is drawn from: only the layout step sees the block and the loaded image. */
interface ImageContent {
  assetId: string;
}

const image: BlockPlugin<ImageBlock, ImageContent> = {
  apiVersion: 1,
  type: 'image',
  version: 1,
  schema: { type: 'object' } as unknown as TSchema,
  defaults: { source: { kind: 'asset', assetId: '' } },
  validate: () => [],
  dataPaths: (block) => (block.source.kind === 'binding' ? [block.source.path] : []),
  resources: (block) => [{ kind: 'image', source: block.source }],
  measure: (block, { resources }, { maxWidth }) => {
    const { width } = resources.image(block.source);
    return { min: 0, max: Math.min(width, maxWidth) };
  },
  layout: (block, { resources }, width) => {
    const loaded = resources.image(block.source);
    return {
      id: block.id,
      type: 'image',
      kind: 'atomic',
      x: 0,
      y: 0,
      width,
      height: (width * loaded.height) / loaded.width,
      content: { assetId: loaded.assetId },
      children: [],
      breaks: [],
      keep: { keepTogether: true },
      source: { blockId: block.id, path: '' },
    };
  },
  draw: ({ content, width, height }, { origin, emit }) => {
    if (content) emit({ op: 'image', assetId: content.assetId, ...origin, width, height });
  },
  tags: () => 'Figure',
};

const context: LayoutContext = {
  switches: {},
  data: null,
  values: {
    text: () => '',
    list: () => [],
    number: () => null,
    condition: () => false,
    eachItem: () => [],
  },
  style: {} as never,
  resolveStyle: () => ({}) as never,
  text: {} as never,
  resources: {
    image: () => ({
      assetId: 'logo',
      format: 'png',
      width: 200,
      height: 100,
      data: new Uint8Array(),
    }),
    pdfPage: () => ({}) as never,
    math: () => ({}) as never,
  },
  measureChildren: () => ({ min: 0, max: 0 }),
  layoutChildren: () => [],
  split: () => {
    throw new Error('No children to split.');
  },
};

const block: ImageBlock = { id: 'i', t: 'image', source: { kind: 'asset', assetId: 'logo' } };

test('a built-in block is a stored block, and its plugin goes into the registry', () => {
  const stored: StoredBlock = block;
  const registry: PluginRegistry = {
    get: (type) => (type === image.type ? image : undefined),
  };
  expect(registry.get(stored.t)?.version).toBe(1);
  expect(registry.get('x-example/other')).toBeUndefined();
});

test('draws an image from what layout put in the box', () => {
  const registry: PluginRegistry = { get: () => image };
  const box: LayoutBox = image.layout(block, context, 100);
  const commands: DisplayCommand[] = [];
  // As the engine would: the box alone leads to the plugin and holds what it paints.
  registry.get(box.type)?.draw(box, { origin: { x: 5, y: 6 }, emit: (c) => commands.push(c) });
  expect(commands).toEqual([{ op: 'image', assetId: 'logo', x: 5, y: 6, width: 100, height: 50 }]);
});

test('no block type can be the engine box that holds others', () => {
  const allowed: BuiltInBlock['t'][] = ['image', 'table'];
  expect(allowed.some((type) => type.startsWith('@'))).toBe(false);
  expect(GROUP_BOX_TYPE.startsWith('@')).toBe(true);
});

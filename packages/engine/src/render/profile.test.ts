import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { build } from '@pageloom/core';
import type { BlockPlugin, PluginRegistry, StoredBlock } from '../contracts/plugin';
import type { Profile } from '../profile';
import { createMemoryResources } from '../resources/memory';
import { engineVersion } from '../version';
import { generatePdf, layoutDocument } from './document';

const harfbuzz = Bun.resolveSync('harfbuzzjs', import.meta.dir);
const subsetter = await Bun.file(join(harfbuzz, '../harfbuzz-subset.wasm')).bytes();
const resources = await createMemoryResources([]);

// A block whose height a fix could have changed: profile 2 turns on the taller one.
const rule: BlockPlugin<StoredBlock> = {
  apiVersion: 1,
  type: 'horizontalRule',
  version: 1,
  schema: {} as never,
  defaults: {},
  validate: () => [],
  dataPaths: () => [],
  measure: () => ({ min: 0, max: 0 }),
  layout: (block, { switches }, width) => ({
    id: block.id,
    type: 'horizontalRule',
    kind: 'atomic',
    x: 0,
    y: 0,
    width,
    height: switches.tallRule === true ? 40 : 20,
    children: [],
    breaks: [],
    keep: {},
    source: { blockId: block.id, path: block.id },
  }),
  draw: ({ height, width }, { origin, emit }) =>
    emit({
      op: 'path',
      path: {
        segments: [
          ['M', origin.x, origin.y + height],
          ['L', origin.x + width, origin.y + height],
        ],
      },
      stroke: { paint: { kind: 'solid', color: [0, 0, 0] }, width: 1 },
    }),
  tags: () => 'Artifact',
};
const plugins: PluginRegistry = { get: (type) => (type === 'horizontalRule' ? rule : undefined) };

const profiles: Profile[] = [
  { name: '1', switches: {} },
  { name: '2', switches: { tallRule: true } },
];
const template = build.template(
  [build.section([build.block({ t: 'horizontalRule', id: 'r' })], {} as never)],
  {
    fonts: [{ id: 'body', family: 'None', source: 'builtin' }],
  },
);
const options = { plugins, resources, profiles };
const lay = (profile?: string) =>
  layoutDocument(template, {}, { ...options, ...(profile && { profile }) });
const pdf = (profile?: string) =>
  generatePdf(template, {}, { ...options, subsetter, ...(profile && { profile }) });

test('a laid-out document names the engine version and the profile it was made with', async () => {
  expect((await lay()).engine).toEqual({ version: engineVersion, profile: '2' });
  expect((await lay('1')).engine).toEqual({ version: engineVersion, profile: '1' });
});

test('an unknown profile is refused before anything is laid out', async () => {
  await expect(lay('9')).rejects.toThrow('engine.profile');
});

test('two profiles lay one template out differently, and each is stable', async () => {
  const [one, two] = [await lay('1'), await lay('2')];
  expect(JSON.stringify(one.displayLists)).not.toEqual(JSON.stringify(two.displayLists));
  expect(await pdf('1')).toEqual(await pdf('1'));
  expect(await pdf('2')).toEqual(await pdf('2'));
  expect(await pdf('1')).not.toEqual(await pdf('2'));
});

test('the oldest profile gives what there was before the switch, and no profile gives the latest', async () => {
  // A plugin that knows no switches, as before profiles existed, lays out as profile 1 does.
  const before: PluginRegistry = {
    get: () => ({
      ...rule,
      layout: (block, ctx, width) => rule.layout(block, { ...ctx, switches: {} }, width),
    }),
  };
  const old = await generatePdf(template, {}, { plugins: before, resources, subsetter });
  expect(await pdf('1')).toEqual(old);
  expect(await pdf()).toEqual(await pdf('2'));
});

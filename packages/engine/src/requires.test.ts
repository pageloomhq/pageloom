import { expect, test } from 'bun:test';
import type { TemplateDocument } from '@pageloom/core';
import type { BlockPlugin, PluginRegistry, StoredBlock } from './contracts/plugin';
import { checkRequires, compareVersions, computeRequires } from './requires';

const plugin = (type: string, version: number) =>
  ({ type, version }) as unknown as BlockPlugin<StoredBlock>;
const registryOf = (...plugins: BlockPlugin<StoredBlock>[]): PluginRegistry => ({
  get: (type) => plugins.find((p) => p.type === type),
});

const template = (blocks: unknown[], components?: Record<string, unknown[]>) =>
  ({
    formatVersion: 2,
    sections: [
      {
        id: 's',
        page: { size: 'A4', margins: { top: 0, right: 0, bottom: 0, left: 0 } },
        body: blocks,
      },
    ],
    ...(components ? { components } : {}),
  }) as unknown as TemplateDocument;

test('compares versions as numbers', () => {
  expect(compareVersions('1.10.0', '1.9.0')).toBeGreaterThan(0);
  expect(compareVersions('1.2.3', '1.2.3')).toBe(0);
  expect(compareVersions('0.9.9', '1.0.0')).toBeLessThan(0);
  expect(() => compareVersions('1.2', '1.2.3')).toThrow('major.minor.patch');
});

test('records the version of each block type used, components and third-party included', () => {
  const doc = template(
    [
      { id: 'a', t: 'paragraph', runs: [] },
      { id: 'b', t: 'x-acme/rating', props: {} },
    ],
    { box: [{ id: 'c', t: 'stack', children: [] }] },
  );
  const { requires, errors } = computeRequires(
    doc,
    registryOf(plugin('paragraph', 1), plugin('stack', 3), plugin('x-acme/rating', 2)),
    '1.6.0',
  );
  expect(errors).toEqual([]);
  expect(requires).toEqual({
    engine: '1.6.0',
    plugins: { paragraph: 1, stack: 3, 'x-acme/rating': 2 },
  });
});

test('names each block with no plugin, and records nothing for it', () => {
  const doc = template([{ id: 'b', t: 'x-acme/rating', props: {} }]);
  const { requires, errors } = computeRequires(doc, registryOf(), '1.0.0');
  expect(requires.plugins).toEqual({});
  expect(errors.map((e) => [e.code, e.path])).toEqual([
    ['template.block_type', expect.any(String)],
  ]);
});

test('accepts what it computed, and a newer plugin or engine', () => {
  const requires = { engine: '1.6.0', plugins: { table: 3 } };
  expect(checkRequires(requires, registryOf(plugin('table', 3)), '1.6.0')).toEqual([]);
  expect(checkRequires(requires, registryOf(plugin('table', 4)), '2.0.0')).toEqual([]);
});

test('reports every problem at once', () => {
  const requires = { engine: '1.6.0', plugins: { table: 3, icon: 1, 'x-acme/rating': 2 } };
  const errors = checkRequires(
    requires,
    registryOf(plugin('table', 2), plugin('icon', 1)),
    '1.5.9',
  );
  expect(errors.map((e) => e.code)).toEqual(['engine.too_old', 'plugin.too_old', 'plugin.missing']);
  expect(errors[1]?.details).toEqual({ type: 'table', required: 3, actual: 2 });
});

test('refuses a damaged record instead of trusting or crashing on it', () => {
  const registry = registryOf(plugin('table', 3));
  for (const bad of [
    null,
    { engine: '1.6', plugins: {} },
    { engine: '1.6.0', plugins: { table: '3' } },
    { engine: '1.6.0', plugins: { table: null } },
    { engine: '1.6.0', plugins: [] },
    { engine: '1.6.0', plugins: { table: 0 } },
  ]) {
    expect(checkRequires(bad, registry, '1.6.0').map((e) => e.code)).toEqual(['template.schema']);
  }
});

test('returns the template errors for a template that does not validate', () => {
  const { requires, errors } = computeRequires({ formatVersion: 2 }, registryOf(), '1.0.0');
  expect(requires.plugins).toEqual({});
  expect(errors.length).toBeGreaterThan(0);
  expect(errors.map((e) => e.code)).not.toContain('template.block_type');
});

test('needs no plugin for the blocks the engine expands itself', () => {
  const doc = template([
    {
      id: 'r',
      t: 'repeat',
      binding: 'items',
      children: [{ id: 'p', t: 'paragraph', runs: [] }],
    },
    { id: 'i', t: 'if', when: 'shown', children: [] },
  ]);
  const { requires, errors } = computeRequires(doc, registryOf(plugin('paragraph', 1)), '1.0.0');
  expect(errors).toEqual([]);
  expect(requires.plugins).toEqual({ paragraph: 1 });
});

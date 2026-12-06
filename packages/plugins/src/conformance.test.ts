// What every registered plugin must satisfy (docs/design/model.md, "Plugin compatibility rules").
import { expect, test } from 'bun:test';
import { type BlockPlugin, pluginProblem, type StoredBlock } from '@pageloom/engine';
import { Value } from '@sinclair/typebox/value';
import { PLUGIN_LIST } from './registry';

const plugins = PLUGIN_LIST as readonly BlockPlugin<StoredBlock>[];

test('there are plugins to check', () => {
  expect(plugins.length).toBeGreaterThanOrEqual(13);
});

test('every plugin has a valid name, apiVersion and version', () => {
  const problems = plugins.map((plugin) => pluginProblem(plugin, 'builtin')).filter(Boolean);
  expect(problems).toEqual([]);
});

test('no type is registered twice', () => {
  const types = plugins.map((plugin) => plugin.type);
  expect(types.filter((type, at) => types.indexOf(type) !== at)).toEqual([]);
});

test('every plugin has the methods the lifecycle needs', () => {
  for (const plugin of plugins) {
    for (const method of ['validate', 'dataPaths', 'measure', 'layout', 'draw', 'tags'] as const) {
      expect(typeof plugin[method], `${plugin.type}.${method}`).toBe('function');
    }
    expect(plugin.schema, `${plugin.type}.schema`).toBeDefined();
    expect(plugin.defaults, `${plugin.type}.defaults`).toBeDefined();
  }
});

test('the defaults of a new block satisfy the plugin schema', () => {
  const failures: string[] = [];
  for (const plugin of plugins) {
    const block = { id: 'b', t: plugin.type, ...plugin.defaults };
    const first = [...Value.Errors(plugin.schema, block)][0];
    if (first) failures.push(`${plugin.type}: ${first.path} ${first.message}`);
  }
  expect(failures).toEqual([]);
});

// `pluginProblem` already requires a `migrate` from version 2 on. No built-in plugin has changed its
// props yet, so there are no stored fixtures of old shapes to check; add that test with the first one.

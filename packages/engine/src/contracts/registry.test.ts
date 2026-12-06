import { expect, test } from 'bun:test';
import type { BlockPlugin, StoredBlock } from './plugin';
import { createPluginRegistry } from './registry';

const make = (type: string, extra: object = {}) =>
  ({ apiVersion: 1, type, version: 1, ...extra }) as unknown as BlockPlugin<StoredBlock>;

test('finds built-in and third-party plugins by type', () => {
  const registry = createPluginRegistry([make('paragraph')], [make('x-acme/rating')]);
  expect(registry.get('paragraph')?.type).toBe('paragraph');
  expect(registry.get('x-acme/rating')?.type).toBe('x-acme/rating');
  expect(registry.get('nothing')).toBeUndefined();
});

test('refuses a type used twice', () => {
  expect(() => createPluginRegistry([make('a'), make('a')])).toThrow('twice');
  expect(() => createPluginRegistry([], [make('x-acme/a'), make('x-acme/a')])).toThrow('twice');
});

test('reserves plain names for built-ins', () => {
  expect(() => createPluginRegistry([], [make('table')])).toThrow('x-vendor/name');
  expect(() => createPluginRegistry([], [make('acme/table')])).toThrow('x-vendor/name');
  expect(() => createPluginRegistry([make('x-acme/table')])).toThrow('built-in');
});

test('refuses an unknown apiVersion and a bad version', () => {
  expect(() => createPluginRegistry([make('a', { apiVersion: 2 })])).toThrow('apiVersion');
  expect(() => createPluginRegistry([make('a', { version: 0 })])).toThrow('version');
  expect(() => createPluginRegistry([make('a', { version: 1.5 })])).toThrow('version');
});

test('a version above 1 needs a migrate, and version 1 has none', () => {
  const migrate = () => ({});
  expect(() => createPluginRegistry([make('a', { version: 2 })])).toThrow('migrate');
  expect(() => createPluginRegistry([make('a', { version: 1, migrate })])).toThrow('no older');
  expect(createPluginRegistry([make('a', { version: 2, migrate })]).get('a')?.version).toBe(2);
});

import { expect, test } from 'bun:test';
import { build } from '@pageloom/core';
import { createMemoryResources } from '../resources/memory';
import { engineVersion } from '../version';
import { layoutDocument } from './document';

const resources = await createMemoryResources([]);
const plugins = { get: () => undefined };
const template = build.template([build.section([], {} as never)], {
  fonts: [{ id: 'body', family: 'None', source: 'builtin' }],
});
const lay = (profile?: string) =>
  layoutDocument(template, {}, { plugins, resources, ...(profile && { profile }) });

test('a laid-out document names the engine version and the profile it was made with', async () => {
  expect((await lay()).engine).toEqual({ version: engineVersion, profile: '1' });
  expect((await lay('1')).engine.profile).toBe('1');
});

test('an unknown profile is refused before anything is laid out', async () => {
  await expect(lay('9')).rejects.toThrow('engine.profile');
});

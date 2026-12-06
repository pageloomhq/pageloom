import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { build } from '@pageloom/core';
import { createMemoryResources } from '../resources/memory';
import { generatePdf } from './document';

const harfbuzz = Bun.resolveSync('harfbuzzjs', import.meta.dir);
const subsetter = await Bun.file(join(harfbuzz, '../harfbuzz-subset.wasm')).bytes();
const resources = await createMemoryResources([]);
const plugins = { get: () => undefined };
const template = build.template([build.section([], {} as never)], {
  fonts: [{ id: 'body', family: 'None', source: 'builtin' }],
});
const text = async (options: object) =>
  new TextDecoder('latin1').decode(
    await generatePdf(template, {}, { plugins, resources, subsetter, ...options }),
  );

test('a PDF is given the metadata asked for, and the generation time as its dates', async () => {
  const metadata = { title: 'T', language: 'en' };
  const dated = await text({ metadata, now: new Date('2026-12-06T09:30:00Z') });
  expect(dated).toContain('/CreationDate (D:20261206093000Z)');
  expect(dated).toContain('/ModDate (D:20261206093000Z)');
  expect(dated).toContain('/Lang <FEFF0065006E>');
  // With no time given, the file holds none.
  expect(await text({ metadata })).not.toContain('CreationDate');
});

test('metadata that cannot be held is refused as the render starts', async () => {
  await expect(text({ metadata: { title: 'a\ud800' } })).rejects.toThrow('lone surrogate');
});

test('files given are carried in the PDF, and refused before anything is made if they are not safe', async () => {
  const data = new TextEncoder().encode('<a/>');
  const attachments = [{ name: 'a.xml', mime: 'application/xml', data }];
  const pdf = await text({ attachments });
  expect(pdf).toContain('/Type /EmbeddedFile');
  expect(pdf).toContain('/AF [');
  await expect(
    text({ attachments: [{ name: '../a.xml', mime: 'application/xml', data }] }),
  ).rejects.toThrow('file name');
});

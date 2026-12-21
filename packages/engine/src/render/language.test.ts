import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { build, type JsonObject, type TemplateDocument } from '@pageloom/core';
import type { GlyphRun } from '@pageloom/display-list';
import { createMemoryResources } from '../resources/memory';
import { testPlugins } from '../testing/plugins';
import { layoutDocument, writeDocument } from './document';

const assets = join(import.meta.dir, '../../../../assets/fonts');
const resources = await createMemoryResources([
  {
    id: 'latin',
    family: 'Noto Sans',
    weight: 400,
    style: 'normal',
    scripts: ['Latn'],
    data: await Bun.file(join(assets, 'NotoSans-Regular.ttf')).bytes(),
  },
]);
const options = { resources, plugins: testPlugins };

const template = (): TemplateDocument => ({
  ...build.template(
    [
      build.section([
        build.paragraph([build.text('Thank you')], { id: 'title' }),
        build.paragraph([build.text('Total: '), build.field('total')], { id: 'total' }),
      ]),
    ],
    { fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }] },
  ),
  language: 'en',
  languageFrom: 'customer.language',
  translations: {
    de: { title: [build.text('Danke')], total: [build.text('Summe: '), build.field('total')] },
  },
});

const shown = async (data: JsonObject, language?: string) => {
  const result = await layoutDocument(template(), data, {
    ...options,
    ...(language !== undefined && { language }),
  });
  const runs = result.displayLists.flatMap((list) =>
    list.commands.flatMap((command) => (command.op === 'text' ? [command.run] : [])),
  );
  return { text: runs.map((run: GlyphRun) => run.text).join(''), report: result.report };
};

describe('languages (adr/0173)', () => {
  test('the language asked for wins over the data', async () => {
    const { text, report } = await shown({ total: '9', customer: { language: 'en' } }, 'de-DE');
    expect(text).toBe('DankeSumme: 9');
    expect(report.language).toBe('de');
  });

  test('the data picks the language when none is asked for', async () => {
    expect((await shown({ total: '9', customer: { language: 'de' } })).text).toBe('DankeSumme: 9');
    expect((await shown({ total: '9', customer: { language: 'en' } })).text).toBe(
      'Thank youTotal: 9',
    );
  });

  test('a language the template lacks shows its own text, with a warning', async () => {
    const { text, report } = await shown({ total: '9' }, 'fr');
    expect(text).toBe('Thank youTotal: 9');
    expect(report.language).toBe('en');
    expect(report.warnings.map((warning) => warning.code)).toContain('render.language_unavailable');
  });

  test('an accessible PDF takes its language from the template, and needs a title (adr/0174)', async () => {
    const subsetter = await Bun.file(
      Bun.resolveSync('harfbuzzjs/dist/harfbuzz-subset.wasm', import.meta.dir),
    ).bytes();
    const chunks: Uint8Array[] = [];
    const sink = (chunk: Uint8Array) => void chunks.push(chunk.slice());
    const pdf = { ...options, subsetter, pdfUA: '1' as const };
    const data = { total: '5' };
    await writeDocument(sink, template(), data, { ...pdf, metadata: { title: 'Invoice' } });
    const text = new TextDecoder('latin1').decode(Buffer.concat(chunks));
    expect(text).toContain('<pdfuaid:part>1</pdfuaid:part>');
    expect(text).toContain('/Lang <FEFF0065006E>');
    await expect(writeDocument(sink, template(), data, pdf)).rejects.toThrow('Missing: title.');
    const { language: _, ...unnamed } = template();
    await expect(
      writeDocument(sink, unnamed, data, { ...pdf, metadata: { title: 'Invoice' } }),
    ).rejects.toThrow('Missing: language.');
  });
  test('the template can ask for PDF/UA and name its title (adr/0228)', async () => {
    const subsetter = await Bun.file(
      Bun.resolveSync('harfbuzzjs/dist/harfbuzz-subset.wasm', import.meta.dir),
    ).bytes();
    const write = async (tpl: TemplateDocument, extra: object = {}) => {
      const chunks: Uint8Array[] = [];
      await writeDocument(
        (chunk) => void chunks.push(chunk.slice()),
        tpl,
        { total: '5' },
        {
          ...options,
          subsetter,
          ...extra,
        },
      );
      return new TextDecoder('latin1').decode(Buffer.concat(chunks));
    };
    const accessible = { ...template(), title: 'Receipt', pdfUA: '1' as const };
    const text = await write(accessible);
    expect(text).toContain('<pdfuaid:part>1</pdfuaid:part>');
    expect(text).toContain('Receipt');
    // A request's own title wins; tagged: false leaves the template's switch out.
    expect(await write(accessible, { metadata: { title: 'Paid' } })).toContain('Paid');
    expect(await write(accessible, { tagged: false })).not.toContain('pdfuaid');
    const { language: _, ...unnamed } = accessible;
    await expect(write(unnamed)).rejects.toThrow('Missing: language.');
  });
});

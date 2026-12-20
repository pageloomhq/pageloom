import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { build, type JsonObject, type TemplateDocument } from '@pageloom/core';
import type { GlyphRun } from '@pageloom/display-list';
import { createMemoryResources } from '../resources/memory';
import { testPlugins } from '../testing/plugins';
import { layoutDocument } from './document';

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
});

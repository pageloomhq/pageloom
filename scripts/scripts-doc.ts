// A line of every corpus sample that can be set, to look at the shapes of all scripts.
import { join } from 'node:path';
import { build } from '../packages/core/src/index';
import { allFontOptions } from './all-fonts';
import { renderDocument } from './slice-doc';

const corpus = join(import.meta.dir, '../tests/corpus');

export async function renderScripts() {
  const failures = await Bun.file(join(corpus, 'expected-failures.json')).json();
  const names = [...new Bun.Glob('*.txt').scanSync(join(corpus, 'text'))]
    .map((file) => file.slice(0, -'.txt'.length))
    .filter((name) => !Object.hasOwn(failures, name))
    .sort();
  const body = await Promise.all(
    names.map(async (name) => {
      const text = (await Bun.file(join(corpus, 'text', `${name}.txt`)).text()).trimEnd();
      return [
        build.paragraph(name, { id: `${name}-label`, style: 'label' }),
        build.paragraph(text, { id: name, style: 'sample' }),
      ];
    }),
  );
  const template = build.template([build.section(body.flat(), { id: 'scripts' })], {
    fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }],
    styles: {
      label: { size: 7, color: '#666666' },
      sample: { size: 13, direction: 'auto' },
    },
  });
  return renderDocument(await allFontOptions(), template, {});
}

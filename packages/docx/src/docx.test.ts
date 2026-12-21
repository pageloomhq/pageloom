import { describe, expect, test } from 'bun:test';
import { type Block, build, type TemplateDocument } from '@pageloom/core';
import { builtinPlugins } from '@pageloom/plugins';
import { strFromU8, unzipSync } from 'fflate';
import { templateToDocx } from './index';
import { resources } from './testing';

const table = build.block({
  t: 'table',
  id: 'lines',
  binding: 'lines',
  columns: [
    { header: [build.text('Item')], path: 'name' },
    { header: [build.text('Amount')], path: 'amount', width: 80, align: 'end' },
  ],
} as never) as Block;

const template: TemplateDocument = build.template(
  [
    build.section(
      [
        build.heading(1, [build.text('Invoice '), build.field('number')], { id: 'title' }),
        build.paragraph(
          [
            build.text('Dear '),
            build.field('name', { marks: { bold: true } }),
            build.text(', see '),
            build.text('our site', { link: 'https://example.com' }),
            build.text(' & terms <below>.'),
          ],
          { id: 'intro' },
        ),
        table,
        build.block({ t: 'pageBreak', id: 'br' }) as Block,
        build.paragraph(
          [build.text('Account: '), build.field('acct', { marks: { redact: 'pii' } })],
          {
            id: 'acct',
          },
        ),
      ],
      {
        page: { size: 'A4', margins: { top: 40, right: 40, bottom: 40, left: 40 } },
        footer: {
          default: [
            build.paragraph(
              [build.text('Page '), { r: 'pageNumber' }, build.text(' of '), { r: 'pageCount' }],
              {
                id: 'foot',
              },
            ),
          ],
        },
      },
    ),
  ],
  { fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }] },
);
const data = {
  number: 'A-17',
  name: 'Asha',
  acct: '4321-9999',
  lines: [
    { name: 'Design', amount: '1,200.00' },
    { name: 'Print', amount: '300.00' },
  ],
};
const options = { resources, plugins: builtinPlugins };

const parts = (bytes: Uint8Array) =>
  Object.fromEntries(
    Object.entries(unzipSync(bytes)).map(([name, data]) => [name, strFromU8(data)]),
  );

describe('Word export (adr/0217)', () => {
  test('writes a package Word opens, with the filled text, table and footer', async () => {
    const result = await templateToDocx(template, data, options);
    const files = parts(result.bytes);
    expect(Object.keys(files)[0]).toBe('[Content_Types].xml');
    for (const name of [
      'word/document.xml',
      'word/styles.xml',
      'word/_rels/document.xml.rels',
      '_rels/.rels',
    ]) {
      expect(files[name]).toBeDefined();
    }
    const doc = files['word/document.xml'] as string;
    expect(doc).toContain('Invoice </w:t>');
    expect(doc).toContain('A-17');
    expect(doc).toContain('<w:pStyle w:val="Heading1"/>');
    expect(doc).toContain('&amp; terms &lt;below&gt;.');
    // The bound table: header row repeated, then one row for each item.
    expect(doc).toContain('<w:tblHeader/>');
    expect(doc).toContain('Design');
    expect(doc).toContain('1,200.00');
    expect(doc).toContain('<w:br w:type="page"/>');
    // The link is a relationship.
    expect(files['word/_rels/document.xml.rels']).toContain(
      'Target="https://example.com" TargetMode="External"',
    );
    // The footer counts Word's own pages.
    const footer = Object.entries(files).find(([name]) => name.startsWith('word/footer'))?.[1];
    expect(footer).toContain('PAGE');
    expect(footer).toContain('NUMPAGES');
    expect(result.pages).toBe(2);
  });

  test('marked text is redacted in Word too', async () => {
    const shown = parts((await templateToDocx(template, data, options)).bytes)['word/document.xml'];
    expect(shown).toContain('4321-9999');
    const hidden = parts(
      (await templateToDocx(template, data, { ...options, redact: ['pii'] })).bytes,
    )['word/document.xml'];
    expect(hidden).not.toContain('4321');
    expect(hidden).toContain('w:fill="000000"');
  });

  test('ruby is written as Word ruby (adr/0226)', async () => {
    const withRuby = build.template(
      [
        build.section([
          build.paragraph(
            [
              build.text('Visit '),
              { r: 'ruby', base: 'Tokyo', text: 'to-kyo', marks: { size: 20 } },
            ],
            { id: 'r' },
          ),
        ]),
      ],
      { fonts: template.fonts ?? [] },
    );
    const xml =
      parts((await templateToDocx(withRuby, {}, options)).bytes)['word/document.xml'] ?? '';
    expect(xml).toContain('<w:ruby>');
    expect(xml).toContain('<w:hps w:val="20"/>');
    expect(xml).toMatch(/<w:rt>.*to-kyo.*<\/w:rt>/);
    expect(xml).toMatch(/<w:rubyBase>.*Tokyo.*<\/w:rubyBase>/);
    expect(xml.match(/<w:rt>.*?<\/w:rt>/)?.[0]).not.toContain('w:val="40"');
  });

  test('gives the same bytes for the same inputs', async () => {
    const a = await templateToDocx(template, data, options);
    const b = await templateToDocx(template, data, options);
    expect(Buffer.from(a.bytes).equals(Buffer.from(b.bytes))).toBe(true);
  });
});

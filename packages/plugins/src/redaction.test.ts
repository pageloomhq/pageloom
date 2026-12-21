// Redaction (adr/0216): marked text asked for is a black bar, with none of its text written, and
// the page is laid out as it would be without redaction.
import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { build, type TemplateDocument } from '@pageloom/core';
import type { DisplayList } from '@pageloom/display-list';
import { generatePdf, layoutDocument } from '@pageloom/engine';
import { builtinPlugins } from './registry';
import { resources } from './testing';

const options = { resources, plugins: builtinPlugins };

const template: TemplateDocument = build.template(
  [
    build.section([
      build.heading(
        1,
        [build.text('Report for '), build.field('name', { marks: { redact: 'pii' } })],
        { id: 'h', bookmark: true },
      ),
      build.paragraph(
        [
          build.text('Name: '),
          build.field('name', { marks: { redact: 'pii', link: 'https://example.com' } }),
          build.text(' earns '),
          build.field('salary', { marks: { redact: 'pay' } }),
          build.text(' a year.'),
        ],
        { id: 'p' },
      ),
    ]),
  ],
  { fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }] },
);
const data = { name: 'Asha Rao', salary: '90,000' };

const texts = (lists: DisplayList[]) =>
  lists
    .flatMap((list) => list.commands.flatMap((c) => (c.op === 'text' ? [c.run.text] : [])))
    .join('');
const bars = (lists: DisplayList[]) =>
  lists.flatMap((list) =>
    list.commands.filter(
      (c) =>
        c.op === 'path' &&
        c.stroke?.paint.kind === 'solid' &&
        c.stroke.paint.color.join() === '0,0,0' &&
        c.stroke.width > 5,
    ),
  );
const links = (lists: DisplayList[]) =>
  lists.flatMap((list) => list.commands.filter((c) => c.op === 'link'));

describe('redaction (adr/0216)', () => {
  test('without labels, marked text shows as it is', async () => {
    const plain = await layoutDocument(template, data, options);
    expect(texts(plain.displayLists)).toContain('Asha Rao');
    expect(texts(plain.displayLists)).toContain('90,000');
    expect(bars(plain.displayLists)).toHaveLength(0);
  });

  test('a label hides its text only, keeping the layout', async () => {
    const plain = await layoutDocument(template, data, options);
    const hidden = await layoutDocument(template, data, { ...options, redact: ['pii'] });
    const text = texts(hidden.displayLists);
    expect(text).not.toContain('Asha');
    expect(text).toContain('90,000');
    expect(text).toContain(' earns ');
    // A bar in the heading and one in the paragraph, and the link goes with the text.
    expect(bars(hidden.displayLists)).toHaveLength(2);
    expect(links(plain.displayLists).length).toBeGreaterThan(links(hidden.displayLists).length);
    // The bookmark does not show the name either.
    expect(hidden.outline[0]?.title).toBe('Report for [redacted]');
    // Text after the bar stands where it stood.
    const place = (lists: DisplayList[]) =>
      lists[0]?.commands.flatMap((c) =>
        c.op === 'text' && c.run.text.includes('earns') ? [c.run.x] : [],
      );
    expect(place(hidden.displayLists)).toEqual(place(plain.displayLists));
  });

  test('running titles show no hidden text', async () => {
    const withHeader: TemplateDocument = {
      ...template,
      sections: template.sections.map((section) => ({
        ...section,
        header: {
          default: [build.paragraph([{ r: 'runningTitle', level: 1 }], { id: 'head' })],
        },
      })),
    };
    const hidden = await layoutDocument(withHeader, data, { ...options, redact: ['pii'] });
    const text = texts(hidden.displayLists);
    expect(text).toContain('[redacted]');
    expect(text).not.toContain('Asha');
  });

  test('a link says its visible text, never the redacted part (adr/0233)', async () => {
    const said = (lists: DisplayList[]) =>
      links(lists).flatMap((c) => (c.op === 'link' && c.text ? [c.text] : []));
    expect(said((await layoutDocument(template, data, options)).displayLists)).toContain(
      'Asha Rao',
    );
    const link = 'https://example.com/team';
    const mixed = build.template(
      [
        build.section([
          build.paragraph(
            [
              build.text('Ask ', { link }),
              build.field('name', { marks: { redact: 'pii', link } }),
              build.text(' today', { link }),
            ],
            { id: 'p' },
          ),
        ]),
      ],
      { fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }] },
    );
    const hidden = await layoutDocument(mixed, data, { ...options, redact: ['pii'] });
    // The hidden name takes its link with it, so each side reads only its own words.
    expect([...new Set(said(hidden.displayLists))]).toEqual(['Ask', 'today']);
  });

  test('* hides every label, and the PDF holds no link of it', async () => {
    const all = await layoutDocument(template, data, { ...options, redact: ['*'] });
    expect(texts(all.displayLists)).not.toMatch(/Asha|90,000/);
    expect(bars(all.displayLists)).toHaveLength(3);
    const harfbuzz = Bun.resolveSync('harfbuzzjs', import.meta.dir);
    const subsetter = await Bun.file(join(harfbuzz, '../harfbuzz-subset.wasm')).bytes();
    const pdf = new TextDecoder('latin1').decode(
      await generatePdf(template, data, { ...options, subsetter, redact: ['*'] }),
    );
    expect(pdf).toStartWith('%PDF-');
    // The link of the hidden name is not written either.
    expect(pdf).not.toContain('example.com');
  });
});

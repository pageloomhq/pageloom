import { describe, expect, test } from 'bun:test';
import type { DisplayList } from '@pageloom/display-list';
import { checkMetadata, textString } from './metadata';
import { concat, latin1, readPdf } from './test-pdf';
import { createPdfWriter, type PdfResources } from './writer';

const page: DisplayList = {
  pageSize: { width: 200, height: 100 },
  commands: [
    {
      op: 'path',
      path: { segments: [['M', 0, 0], ['L', 10, 0], ['L', 10, 10], ['Z']] },
      fill: { kind: 'solid', color: [0, 0, 0] },
    },
  ],
  resources: { fonts: [], images: [] },
};

async function write(resources: Partial<PdfResources> = {}) {
  const chunks: Uint8Array[] = [];
  const writer = createPdfWriter((chunk) => void chunks.push(chunk), {
    fonts: [],
    subsetter: new Uint8Array(),
    ...resources,
  });
  await writer.addPage(page);
  await writer.finish();
  const bytes = concat(chunks);
  const { objects, trailer } = readPdf(bytes);
  return { bytes, trailer, objects: [...objects.values()] };
}
const dictOf = (objects: { dict: string }[], key: string) =>
  objects.find((object) => object.dict.includes(key))?.dict ?? '';

const full = {
  title: 'Invoice INV-2041',
  author: 'Asha & Ben <ops>',
  subject: 'Q4',
  keywords: ['tax', 'paid'],
  creator: 'Billing',
  language: 'pt-BR',
  created: new Date('2026-12-06T09:30:00Z'),
  modified: new Date('2026-12-06T09:31:02Z'),
};

describe('metadata of a PDF', () => {
  test('is in the Info dictionary, which the trailer names', async () => {
    const { objects, trailer } = await write({ metadata: full });
    const info = dictOf(objects, '/Producer');
    expect(trailer).toMatch(/\/Info \d+ 0 R/);
    expect(info).toContain(`/Title ${textString('Invoice INV-2041')}`);
    expect(info).toContain(`/Author ${textString('Asha & Ben <ops>')}`);
    expect(info).toContain(`/Keywords ${textString('tax, paid')}`);
    expect(info).toContain(`/Producer ${textString('Pageloom')}`);
    expect(info).toContain('/CreationDate (D:20261206093000Z)');
    expect(info).toContain('/ModDate (D:20261206093102Z)');
  });

  test('is in an XMP packet that says the same, and is not compressed', async () => {
    const { objects } = await write({ metadata: full });
    const xmp = objects.find((object) => object.dict.includes('/Subtype /XML'));
    expect(xmp?.dict).not.toContain('/Filter');
    const text = new TextDecoder().decode(xmp?.stream);
    expect(text).toContain('<rdf:li xml:lang="x-default">Invoice INV-2041</rdf:li>');
    // Characters XML reserves are escaped.
    expect(text).toContain('<rdf:li>Asha &amp; Ben &lt;ops&gt;</rdf:li>');
    expect(text).toContain('<pdf:Keywords>tax, paid</pdf:Keywords>');
    expect(text).toContain('<xmp:CreateDate>2026-12-06T09:30:00Z</xmp:CreateDate>');
    expect(text).toContain('<dc:language><rdf:Bag><rdf:li>pt-BR</rdf:li></rdf:Bag></dc:language>');
    expect(text.startsWith('<?xpacket begin="﻿"')).toBe(true);
  });

  test('names the language and the viewer settings in the catalog', async () => {
    const { objects } = await write({ metadata: full });
    const catalog = dictOf(objects, '/Type /Catalog');
    expect(catalog).toContain(`/Lang ${textString('pt-BR')}`);
    expect(catalog).toContain('/ViewerPreferences << /PrintScaling /None /DisplayDocTitle true >>');
    expect(catalog).toMatch(/\/Metadata \d+ 0 R/);
    const bare = dictOf((await write()).objects, '/Type /Catalog');
    // No title to show, no language to name; printing is still not scaled.
    expect(bare).toContain('/ViewerPreferences << /PrintScaling /None >>');
    expect(bare).not.toContain('/Lang');
  });

  test('leaves dates out where it was given none, and is the same file for the same input', async () => {
    const { objects } = await write({ metadata: { title: 'x' } });
    expect(dictOf(objects, '/Producer')).not.toContain('Date');
    const [a, b] = [await write({ metadata: full }), await write({ metadata: full })];
    expect(a.bytes).toEqual(b.bytes);
    expect(latin1(a.bytes)).not.toBe(latin1((await write()).bytes));
  });

  test('puts the page itself in every page box', async () => {
    const { objects } = await write();
    const dict = dictOf(objects, '/Type /Page ');
    for (const box of ['MediaBox', 'CropBox', 'BleedBox', 'TrimBox']) {
      expect(dict).toContain(`/${box} [0 0 200 100]`);
    }
  });

  test('is refused before anything is written where it cannot be held', () => {
    const bad: Record<string, Parameters<typeof checkMetadata>[0]> = {
      'lone surrogate': { title: 'a\ud800' },
      'cannot hold': { author: 'a\u0001b' },
      longer: { subject: 'x'.repeat(2049) },
      keywords: { keywords: Array.from({ length: 101 }, () => 'k') },
      'language tag': { language: 'en_US' },
      comma: { keywords: ['tax, paid'] },
      'subject has a character': { subject: 'a\rb' },
      'not a date': { created: new Date('nothing') },
    };
    for (const [said, metadata] of Object.entries(bad)) {
      expect(() => checkMetadata(metadata)).toThrow(said === 'keywords' ? 'keywords' : said);
    }
    for (const language of ['', '1x', 'en-', 'abcdefghi', 'a'.repeat(36)]) {
      expect(() => checkMetadata({ language })).toThrow('language');
    }
    const chunks: Uint8Array[] = [];
    expect(() =>
      createPdfWriter((chunk) => void chunks.push(chunk), {
        fonts: [],
        subsetter: new Uint8Array(),
        metadata: { title: 'a\ud800' },
      }),
    ).toThrow('lone surrogate');
    expect(chunks).toHaveLength(0);
  });
});

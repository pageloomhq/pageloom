import { describe, expect, test } from 'bun:test';
import type { DisplayList } from '@pageloom/display-list';
import {
  checkAttachments,
  LARGEST_ATTACHMENT,
  MOST_ATTACHED,
  MOST_ATTACHMENTS,
  type PdfAttachment,
} from './attachments';
import { textString } from './metadata';
import { concat, latin1, readPdf } from './test-pdf';
import { createPdfWriter } from './writer';

const page: DisplayList = {
  pageSize: { width: 100, height: 100 },
  commands: [{ op: 'anchor', blockId: 'top', x: 0, y: 0 }],
  resources: { fonts: [], images: [] },
};
const xml = new TextEncoder().encode('<invoice id="INV-1"/>');
const file = (name: string, change: Partial<PdfAttachment> = {}): PdfAttachment => ({
  name,
  data: xml,
  mime: 'application/xml',
  ...change,
});

async function write(attachments: PdfAttachment[]) {
  const chunks: Uint8Array[] = [];
  const writer = createPdfWriter((chunk) => void chunks.push(chunk), {
    fonts: [],
    subsetter: new Uint8Array(),
    attachments,
  });
  await writer.addPage(page);
  await writer.finish();
  const bytes = concat(chunks);
  return { bytes, objects: [...readPdf(bytes).objects.values()] };
}
const catalog = (objects: { dict: string }[]) =>
  objects.find((o) => o.dict.includes('/Type /Catalog'))?.dict ?? '';

describe('attachments of a PDF', () => {
  test('are embedded as they are, with a specification that names them', async () => {
    const { objects } = await write([
      file('invoice.xml', { description: 'Facture', relationship: 'Data' }),
    ]);
    const embedded = objects.find((o) => o.dict.includes('/Type /EmbeddedFile'));
    expect(embedded?.dict).toContain('/Subtype /application#2Fxml');
    expect(embedded?.dict).toContain(`/Size ${xml.length}`);
    expect(embedded?.dict).not.toContain('ModDate');
    expect(embedded?.stream).toEqual(xml);
    const specification = objects.find((o) => o.dict.includes('/Type /Filespec'))?.dict ?? '';
    expect(specification).toContain(`/UF ${textString('invoice.xml')}`);
    expect(specification).toContain('/AFRelationship /Data');
    expect(specification).toContain(`/Desc ${textString('Facture')}`);
    expect(specification).toMatch(/\/EF << \/F \d+ 0 R \/UF \d+ 0 R >>/);
  });

  test('are listed in the catalog, beside the destinations links lead to', async () => {
    const { objects } = await write([file('b.xml'), file('A.xml')]);
    const dict = catalog(objects);
    expect(dict).toMatch(/\/Names << \/Dests \d+ 0 R \/EmbeddedFiles \d+ 0 R >>/);
    expect(dict).toMatch(/\/AF \[\d+ 0 R \d+ 0 R\]/);
    // In the order of their names as written, whatever order they were given.
    const list =
      objects.find(
        (o) =>
          o.dict.startsWith('/Names') ||
          (o.dict.includes('/Names [') && o.dict.includes(textString('A.xml'))),
      )?.dict ?? '';
    expect(list.indexOf(textString('A.xml'))).toBeLessThan(list.indexOf(textString('b.xml')));
  });

  test('hold a date only where one was given, and are the same file for the same input', async () => {
    const dated = file('a.xml', { modified: new Date('2026-12-06T09:30:00Z') });
    const { objects } = await write([dated]);
    expect(objects.find((o) => o.dict.includes('/Type /EmbeddedFile'))?.dict).toContain(
      '/ModDate (D:20261206093000Z)',
    );
    expect((await write([dated])).bytes).toEqual((await write([dated])).bytes);
    expect(latin1((await write([])).bytes)).not.toContain('EmbeddedFile');
    expect(catalog((await write([])).objects)).not.toContain('/AF');
  });

  test('give old readers a plain name, and the whole name in Unicode', async () => {
    const { objects } = await write([file('café.xml')]);
    const specification = objects.find((o) => o.dict.includes('/Type /Filespec'))?.dict ?? '';
    // `caf_.xml`, with the `_` for the letter beyond ASCII.
    expect(specification).toContain('/F <6361665F2E786D6C>');
    expect(specification).toContain(`/UF ${textString('café.xml')}`);
  });

  test('are refused before anything is written where they are not safe to carry', () => {
    const bad: [PdfAttachment[], string][] = [
      [[file('')], 'from 1 to'],
      [[file('x'.repeat(256))], 'from 1 to'],
      [[file('a/b.xml')], 'file name cannot hold'],
      [[file('a\\b.xml')], 'file name cannot hold'],
      [[file('a\u0001.xml')], 'file name cannot hold'],
      [[file('..')], 'name of its own'],
      [[file('a\ud800.xml')], 'lone surrogate'],
      [[file('a.xml'), file('A.XML')], 'same name'],
      [[file('caf\u00e9'), file('cafe\u0301')], 'same name'],
      [[file('CON')], 'device'],
      [[file('con.txt')], 'device'],
      [[file('Lpt1.log')], 'device'],
      [[file('x.')], 'ends in a dot'],
      [[file('y ')], 'ends in a dot or a space'],
      [[file('a\u202ecod.exe')], 'file name cannot hold'],
      [[file('a\u200bb')], 'file name cannot hold'],
      [[file('a\u2028b')], 'file name cannot hold'],
      [[file('a', { mime: 'application/.x' })], 'media type'],
      [[file('a', { mime: '+x/y' })], 'media type'],
      [[file('a', { modified: new Date(8.64e15) })], 'not a date'],
      [[file('a', { mime: 'xml' })], 'media type'],
      [[file('a', { mime: 'a/b/c' })], 'media type'],
      [[file('a', { mime: 'text/x y' })], 'media type'],
      [[file('a', { relationship: 'Other' as never })], 'relationship'],
      [[file('a', { description: 'x'.repeat(2049) })], 'description is too long'],
      [[file('a', { modified: new Date('nothing') })], 'not a date'],
      [Array.from({ length: MOST_ATTACHMENTS + 1 }, (_, i) => file(`f${i}`)), 'more than'],
    ];
    for (const [files, said] of bad) expect(() => checkAttachments(files)).toThrow(said);
    const big = (size: number) => file('big', { data: { length: size } as Uint8Array });
    expect(() => checkAttachments([big(LARGEST_ATTACHMENT + 1)])).toThrow('larger than');
    const many = Array.from({ length: 6 }, (_, i) => ({
      ...big(LARGEST_ATTACHMENT),
      name: `f${i}`,
    }));
    expect(MOST_ATTACHED).toBeLessThan(6 * LARGEST_ATTACHMENT);
    expect(() => checkAttachments(many)).toThrow('attachments are larger');
    const chunks: Uint8Array[] = [];
    expect(() =>
      createPdfWriter((chunk) => void chunks.push(chunk), {
        fonts: [],
        subsetter: new Uint8Array(),
        attachments: [file('a/b')],
      }),
    ).toThrow('file name');
    expect(chunks).toHaveLength(0);
  });

  test('are listed by the bytes of their names, a name before those it begins', async () => {
    const { objects } = await write([file('ab'), file('a b'), file('B'), file('a')]);
    const list =
      objects.find((o) => o.dict.includes('/Names [') && o.dict.includes(textString('B')))?.dict ??
      '';
    const keys = [...list.matchAll(/<FEFF([0-9A-F]+)>/g)].map(([, hex]) => hex as string);
    expect(keys).toEqual(['0042', '0061', '006100200062', '00610062'].sort());
    expect(keys[1]).toBe('0061');
    expect(keys.indexOf('0061')).toBeLessThan(keys.indexOf('00610062'));
  });

  test('are listed as they were when the writer was made, and checked again at the end', async () => {
    const files = [file('a.xml')];
    const chunks: Uint8Array[] = [];
    const writer = createPdfWriter((chunk) => void chunks.push(chunk), {
      fonts: [],
      subsetter: new Uint8Array(),
      attachments: files,
    });
    files.push(file('b.xml'));
    await writer.addPage(page);
    await writer.finish();
    const objects = [...readPdf(concat(chunks)).objects.values()];
    expect(objects.filter((o) => o.dict.includes('/Type /Filespec'))).toHaveLength(1);
  });
});

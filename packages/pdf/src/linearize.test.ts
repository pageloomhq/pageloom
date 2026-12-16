import { describe, expect, test } from 'bun:test';
import { linearizePdf } from './linearize';
import { parsePdf } from './parse';
import { latin1 } from './test-pdf';
import { createPdfWriter, type PdfResources } from './writer';

async function document(pages: number, extra: Partial<PdfResources> = {}): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  const writer = createPdfWriter((chunk) => void chunks.push(new Uint8Array(chunk)), {
    fonts: [],
    subsetter: new Uint8Array(0),
    ...extra,
  });
  for (let i = 0; i < pages; i++) {
    await writer.addPage({
      pageSize: { width: 100 + i, height: 100 },
      commands: [],
      resources: { fonts: [], images: [] },
    } as never);
  }
  await writer.finish();
  return new Uint8Array(Buffer.concat(chunks));
}

/** Reads bits as the hint tables store them. */
class BitReader {
  private bit = 0;
  constructor(
    private readonly bytes: Uint8Array,
    from: number,
  ) {
    this.bit = from * 8;
  }
  read(bits: number): number {
    let value = 0;
    for (let i = 0; i < bits; i++, this.bit++) {
      value = value * 2 + (((this.bytes[this.bit >> 3] as number) >> (7 - (this.bit & 7))) & 1);
    }
    return value;
  }
  align(): void {
    this.bit = Math.ceil(this.bit / 8) * 8;
  }
}

/** The checks `qpdf --check-linearization` makes on the parameters and page offset hints. */
function check(pdf: Uint8Array) {
  const text = latin1(pdf);
  const number = (key: string) =>
    Number(new RegExp(`/${key} (\\d+)`).exec(text.slice(0, 1024))?.[1]);
  const [hintAt, hintLength] = (/\/H \[ (\d+) (\d+) \]/.exec(text)?.slice(1) ?? []).map(Number) as [
    number,
    number,
  ];
  expect(number('L')).toBe(pdf.length);
  const doc = parsePdf(pdf);
  expect(number('N')).toBe(doc.pageCount);
  expect(number('O')).toBe(doc.page(1).ref.num);
  // /T is the white space before the main table's first entry.
  const t = number('T');
  expect(text.slice(t).trimStart().startsWith('0000000000 65535 f')).toBe(true);
  expect(text.slice(hintAt, hintAt + 20)).toMatch(/^\d+ 0 obj\n<< \/S \d+/);
  const hint = text.slice(hintAt, hintAt + hintLength);
  const streamAt = hintAt + hint.indexOf('stream\n') + 7;
  // Offsets in the hint tables leave the hint stream out.
  const real = (offset: number) => (offset >= hintAt ? offset + hintLength : offset);
  const objectAt = (num: number) =>
    text.search(new RegExp(`(^|\\n)${num} 0 obj\\n`)) + (num === 0 ? 0 : 1);
  const r = new BitReader(pdf, streamAt);
  const minObjects = r.read(32);
  const firstPage = r.read(32);
  expect(real(firstPage)).toBe(objectAt(doc.page(1).ref.num));
  const bitsObjects = r.read(16);
  const minLength = r.read(32);
  const bitsLength = r.read(16);
  r.read(32 + 16 + 32 + 16);
  const bitsShared = r.read(16);
  r.read(16 + 16 + 16);
  const counts = Array.from({ length: doc.pageCount }, () => r.read(bitsObjects) + minObjects);
  r.align();
  const lengths = Array.from({ length: doc.pageCount }, () => r.read(bitsLength) + minLength);
  r.align();
  void bitsShared;
  for (let i = 0; i < doc.pageCount; i++) {
    // A page's objects are numbered in a row from its page object, and fill its length.
    const start = doc.page(i + 1).ref.num;
    const from = objectAt(start);
    const end = objectAt(start + (counts[i] as number));
    const after = end > from ? end : from + (lengths[i] as number);
    expect(after - from).toBe(lengths[i] as number);
  }
  return { doc, counts, lengths };
}

describe('linearizePdf', () => {
  test('puts the linearization dictionary first and keeps every page', async () => {
    const original = await document(3, { metadata: { title: 'Kept' } });
    const pdf = linearizePdf(original);
    const text = latin1(pdf);
    expect(text.indexOf('/Linearized 1')).toBeLessThan(1024);
    const { doc } = check(pdf);
    expect(doc.pageCount).toBe(3);
    expect([1, 2, 3].map((n) => doc.page(n).width)).toEqual([100, 101, 102]);
    expect(text).toContain('/Title <');
  });

  test('a one-page file and a PDF/A file linearize too', async () => {
    check(linearizePdf(await document(1)));
    check(linearizePdf(await document(2, { pdfA: '2b' })));
  });

  test('the same file gives the same bytes', async () => {
    const original = await document(4);
    expect(linearizePdf(original)).toEqual(linearizePdf(original));
  });
});

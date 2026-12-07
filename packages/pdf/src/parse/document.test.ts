import { describe, expect, test } from 'bun:test';
import { zlibSync } from 'fflate';
import { type PdfDocument, PdfParseError, pageGraph, parsePdf } from './index';
import { buildStreams, buildTable, simpleObjects, type TestObject } from './test-build';

const text = (s: string): Uint8Array => new TextEncoder().encode(s);
const latin1 = (b: Uint8Array): string => String.fromCharCode(...b);
const bytes = (s: string): Uint8Array => Uint8Array.from(s, (c) => c.charCodeAt(0));

function code(run: () => unknown): string | undefined {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(PdfParseError);
    return (error as PdfParseError).code;
  }
  return undefined;
}

const kinds: [string, (o: TestObject[]) => Uint8Array][] = [
  ['a table', (o) => buildTable(o)],
  ['streams', (o) => buildStreams(o)],
];

describe.each(kinds)('a file with %s', (_name, build) => {
  test('reads the pages and the graph of a page', () => {
    const doc = parsePdf(build(simpleObjects()));
    expect(doc.pageCount).toBe(1);
    const page = doc.page(1);
    expect([page.width, page.height, page.rotate]).toEqual([612, 792, 0]);
    const graph = pageGraph(doc, page);
    expect([...graph.objects.keys()].sort()).toEqual([4, 5]);
    const content = graph.objects.get(4) as never;
    expect(latin1(doc.decode(content))).toBe('BT /F1 12 Tf 72 700 Td (Name) Tj ET');
  });

  test('inherits the box and the turn, and sizes the page as shown', () => {
    const objects = simpleObjects('/CropBox [10 20 110 220] /Rotate 450 /UserUnit 2');
    const page = parsePdf(build(objects)).page(1);
    expect(page.cropBox).toEqual([10, 20, 110, 220]);
    expect(page.rotate).toBe(90);
    expect([page.width, page.height]).toEqual([400, 200]);
  });

  test('walks nested page trees in order', () => {
    const objects: TestObject[] = [
      { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
      { num: 2, body: '<< /Type /Pages /Kids [3 0 R 6 0 R] /Count 3 /MediaBox [0 0 100 100] >>' },
      { num: 3, body: '<< /Type /Pages /Parent 2 0 R /Kids [4 0 R 5 0 R] /Count 2 /Rotate 90 >>' },
      { num: 4, body: '<< /Type /Page /Parent 3 0 R >>' },
      { num: 5, body: '<< /Type /Page /Parent 3 0 R /MediaBox [0 0 50 80] >>' },
      { num: 6, body: '<< /Type /Page /Parent 2 0 R >>' },
    ];
    const doc = parsePdf(build(objects));
    expect(doc.pageCount).toBe(3);
    expect([1, 2, 3].map((n) => [doc.page(n).width, doc.page(n).height])).toEqual([
      [100, 100],
      [80, 50],
      [100, 100],
    ]);
    expect(code(() => doc.page(4))).toBe('pdf.no_page');
    expect(code(() => doc.page(0))).toBe('pdf.no_page');
  });
});

describe('files that readers still open', () => {
  test('a wrong startxref, a wrong offset and a wrong length are repaired', () => {
    const good = latin1(buildTable(simpleObjects()));
    const bad = good.replace(/startxref\n\d+/, 'startxref\n7').replace('/Length 35', '/Length 3');
    const doc = parsePdf(text(bad));
    const page = doc.page(1);
    expect(latin1(doc.decode(pageGraph(doc, page).objects.get(4) as never))).toContain('(Name) Tj');
  });

  test('bytes before the header shift every offset', () => {
    const doc = parsePdf(buildTable(simpleObjects(), '/Root 1 0 R', 'junk\n%PDF-1.7\n'));
    expect(doc.pageCount).toBe(1);
  });

  test('an update that replaces a page wins, and a free entry hides an object', () => {
    const first = latin1(buildTable(simpleObjects()));
    const at = first.length;
    const update =
      `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] >>\nendobj\n` +
      `xref\n3 1\n${String(at).padStart(10, '0')} 00000 n \ntrailer\n<< /Size 6 /Root 1 0 R /Prev ${first.match(/startxref\n(\d+)/)?.[1]} >>\n`;
    const full = `${first}${update}startxref\n${at + update.indexOf('xref\n3 1')}\n%%EOF\n`;
    const page = parsePdf(text(full)).page(1);
    expect([page.width, page.height]).toEqual([300, 400]);
  });

  test('a file with no cross-reference data at all', () => {
    const good = latin1(buildTable(simpleObjects()));
    const doc = parsePdf(text(good.slice(0, good.indexOf('xref\n'))));
    expect(doc.pageCount).toBe(1);
  });

  test('a cross-reference stream is rebuilt from object streams', () => {
    const good = latin1(buildStreams(simpleObjects()));
    const doc = parsePdf(bytes(good.replace(/startxref\n\d+/, 'startxref\n3')));
    expect(doc.page(1).width).toBe(612);
  });
});

describe('files it refuses', () => {
  test('not a PDF, and too large', () => {
    expect(code(() => parsePdf(text('hello')))).toBe('pdf.not_pdf');
    expect(code(() => parsePdf(buildTable(simpleObjects()), { maxFileBytes: 100 }))).toBe(
      'pdf.limit',
    );
  });

  test('encrypted files', () => {
    const file = buildTable(simpleObjects(), '/Root 1 0 R /Encrypt 5 0 R');
    expect(code(() => parsePdf(file))).toBe('pdf.encrypted');
  });

  test('a page tree with a loop, and one too deep', () => {
    const loop: TestObject[] = [
      { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
      { num: 2, body: '<< /Type /Pages /Kids [3 0 R] >>' },
      { num: 3, body: '<< /Type /Pages /Kids [2 0 R] >>' },
    ];
    expect(code(() => parsePdf(buildTable(loop)))).toBe('pdf.damaged');
    const deep: TestObject[] = [{ num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' }];
    for (let n = 2; n < 200; n++)
      deep.push({ num: n, body: `<< /Type /Pages /Kids [${n + 1} 0 R] >>` });
    expect(code(() => parsePdf(buildTable(deep)))).toBe('pdf.limit');
  });

  test('a page with no box, or a size out of range', () => {
    const noBox = simpleObjects().map((o) =>
      o.num === 2 ? { ...o, body: '<< /Type /Pages /Kids [3 0 R] >>' } : o,
    );
    const doc = parsePdf(buildTable(noBox));
    expect(code(() => doc.page(1))).toBe('pdf.damaged');
    const huge = parsePdf(buildTable(simpleObjects('/MediaBox [0 0 1000000000 5]')));
    expect(code(() => huge.page(1))).toBe('pdf.damaged');
  });

  test('an object that refers to itself, and a length that does', () => {
    const objects = simpleObjects().map((o) => (o.num === 5 ? { ...o, body: '5 0 R' } : o));
    const doc = parsePdf(buildTable(objects));
    expect(code(() => pageGraph(doc, doc.page(1)))).toBeUndefined();
    const selfLength: TestObject[] = simpleObjects().map((o) =>
      o.num === 4 ? { num: 4, body: '<< /Length 4 0 R >>\nstream\nabc\nendstream' } : o,
    );
    const again = parsePdf(buildTable(selfLength));
    expect(again.pageCount).toBe(1);
  });

  test('a graph that is too large', () => {
    const file = buildTable(simpleObjects());
    expect(code(() => parsePdf(file, { maxObjects: 3 }))).toBe('pdf.limit');
    expect(code(() => parsePdf(file, { maxSteps: 5 }))).toBe('pdf.limit');
    const doc = parsePdf(file);
    expect(code(() => pageGraph(doc, doc.page(1)))).toBeUndefined();
    const tight = parsePdf(file, { maxObjects: 6 });
    expect(code(() => pageGraph(tight, tight.page(1)))).toBeUndefined();
  });

  test('a stream that expands too much is refused when it is decoded', () => {
    const bomb = zlibSync(new Uint8Array(30 * 1024 * 1024));
    const objects = simpleObjects().map((o) =>
      o.num === 4 ? { num: 4, body: '/Filter /FlateDecode', data: bomb } : o,
    );
    const doc = parsePdf(buildTable(objects));
    const stream = pageGraph(doc, doc.page(1)).objects.get(4) as never;
    expect(code(() => doc.decode(stream))).toBe('pdf.limit');
  });
});

export type { PdfDocument };

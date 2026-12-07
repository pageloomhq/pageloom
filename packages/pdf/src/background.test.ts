import { describe, expect, test } from 'bun:test';
import type { DisplayList } from '@pageloom/display-list';
import { BackgroundError } from './embed';
import { PdfError } from './error';
import { type PdfDict, PdfParseError, type PdfStream, type PdfValue, parsePdf } from './parse';
import { buildTable, simpleObjects, type TestObject } from './parse/test-build';
import { createPdfWriter, type PdfResources } from './writer';

const text = (s: string): string => s;
const latin1 = (b: Uint8Array): string => String.fromCharCode(...b);

function list(ids: string[], size = { width: 612, height: 792 }, at = { x: 0, y: 0 }): DisplayList {
  return {
    pageSize: size,
    commands: ids.map((id) => ({ op: 'pdfPage', id, ...at, ...size })),
    resources: { fonts: [], images: [], pdfPages: ids },
  };
}

async function write(
  pdfPages: PdfResources['pdfPages'],
  pages: DisplayList[],
): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  const writer = createPdfWriter((chunk) => void chunks.push(chunk.slice()), {
    fonts: [],
    subsetter: new Uint8Array(),
    ...(pdfPages && { pdfPages }),
  });
  for (const page of pages) await writer.addPage(page);
  await writer.finish();
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

const dict = (v: PdfValue | undefined): PdfDict => v as PdfDict;
const formOf = (bytes: Uint8Array, pageNumber = 1): { form: PdfStream; content: string } => {
  const doc = parsePdf(bytes);
  const xobjects = dict(dict(doc.resolve(doc.page(pageNumber).resources)).map.get('XObject'));
  const [first] = [...xobjects.map.values()];
  const form = doc.resolve(first) as PdfStream;
  return { form, content: latin1(doc.decode(form)) };
};

const source = (extra = '', objects = simpleObjects(extra)): Uint8Array => buildTable(objects);
const numbersOf = (v: PdfValue | undefined): number[] => v as number[];

describe('a page of another PDF as a background', () => {
  test('becomes a form with the crop box, the resources and the content', async () => {
    const data = source();
    const out = await write([{ id: 'a', data, page: 1 }], [list(['a'])]);
    const { form, content } = formOf(out);
    expect(dict(form.dict).map.get('Subtype')).toEqual({ kind: 'name', value: 'Form' });
    expect(numbersOf(form.dict.map.get('BBox'))).toEqual([0, 0, 612, 792]);
    expect(numbersOf(form.dict.map.get('Matrix'))).toEqual([1, 0, 0, 1, 0, 0]);
    expect(content).toContain('(Name) Tj');
    const fonts = dict(dict(form.dict.map.get('Resources')).map.get('Font'));
    expect(fonts.map.has('F1')).toBe(true);
    expect(latin1(out)).toContain('/BaseFont /Helvetica');
  });

  test('is written once, however many pages show it', async () => {
    const out = await write(
      [{ id: 'a', data: source(), page: 1 }],
      [list(['a']), list(['a']), list(['a'])],
    );
    expect(latin1(out).match(/\/Subtype \/Form/g)?.length).toBe(1);
    expect(parsePdf(out).pageCount).toBe(3);
  });

  test('shares its fonts with other pages of the same file', async () => {
    const objects: TestObject[] = [
      { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
      { num: 2, body: '<< /Type /Pages /Kids [3 0 R 6 0 R] /Count 2 /MediaBox [0 0 100 100] >>' },
      {
        num: 3,
        body: '<< /Type /Page /Parent 2 0 R /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
      },
      { num: 4, body: '', data: new TextEncoder().encode('BT /F1 9 Tf (One) Tj ET') },
      { num: 5, body: '<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>' },
      {
        num: 6,
        body: '<< /Type /Page /Parent 2 0 R /Contents 7 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
      },
      { num: 7, body: '', data: new TextEncoder().encode('BT /F1 9 Tf (Two) Tj ET') },
    ];
    const data = source('', objects);
    const size = { width: 100, height: 100 };
    const out = await write(
      [
        { id: 'a', data, page: 1 },
        { id: 'b', data, page: 2 },
      ],
      [list(['a', 'b'], size)],
    );
    expect(latin1(out).match(/\/BaseFont \/Courier/g)?.length).toBe(1);
    expect(latin1(out).match(/\/Subtype \/Form/g)?.length).toBe(2);
  });

  test.each([
    [0, [1, 0, 0, 1, -10, -20], 100, 200],
    [90, [0, -1, 1, 0, -20, 110], 200, 100],
    [180, [-1, 0, 0, -1, 110, 220], 100, 200],
    [270, [0, 1, -1, 0, 220, -10], 200, 100],
  ])('turns the crop box by %i degrees', async (rotate, expected, width, height) => {
    const data = source(`/MediaBox [0 0 300 300] /CropBox [10 20 110 220] /Rotate ${rotate}`);
    const out = await write([{ id: 'a', data, page: 1 }], [list(['a'], { width, height })]);
    const { form } = formOf(out);
    expect(numbersOf(form.dict.map.get('Matrix'))).toEqual(expected);
    expect(numbersOf(form.dict.map.get('BBox'))).toEqual([10, 20, 110, 220]);
  });

  test('is placed from the top-left corner and scaled to its box', async () => {
    const data = source();
    const page: DisplayList = {
      pageSize: { width: 612, height: 792 },
      commands: [{ op: 'pdfPage', id: 'a', x: 10, y: 20, width: 306, height: 396 }],
      resources: { fonts: [], images: [], pdfPages: ['a'] },
    };
    const out = await write([{ id: 'a', data, page: 1 }], [page]);
    const doc = parsePdf(out);
    const contents = doc
      .page(1)
      .contents.map((c) => latin1(doc.decode(doc.get(c.num) as PdfStream)));
    expect(contents.join('')).toContain('0.5 0 0 0.5 10 376 cm\n/Fm0 Do');
  });

  test('gives the same bytes every time', async () => {
    const run = () => write([{ id: 'a', data: source(), page: 1 }], [list(['a']), list(['a'])]);
    expect(await run()).toEqual(await run());
  });

  test('drops what points back into the source file', async () => {
    const objects = simpleObjects();
    objects[4] = {
      num: 5,
      body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /StructParent 3 /Metadata 4 0 R >>',
    };
    const out = await write([{ id: 'a', data: source('', objects), page: 1 }], [list(['a'])]);
    expect(latin1(out)).not.toContain('StructParent 3');
    expect(latin1(out)).not.toContain('/Metadata 4 0 R');
  });
});

describe('what a copy leaves behind', () => {
  test('does not carry objects that only dropped keys pointed at', async () => {
    const objects = simpleObjects();
    objects[4] = {
      num: 5,
      body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Metadata 6 0 R /PieceInfo 7 0 R >>',
    };
    objects.push(
      {
        num: 6,
        body: '/Type /Metadata /Subtype /XML',
        data: new TextEncoder().encode('SECRET-AUTHOR'),
      },
      { num: 7, body: '<< /Note (SECRET-HISTORY) >>' },
    );
    const out = await write([{ id: 'a', data: source('', objects), page: 1 }], [list(['a'])]);
    const text = latin1(out);
    expect(text).not.toContain('SECRET-HISTORY');
    expect(text).not.toContain('SECRET-AUTHOR');
    expect(text).toContain('/BaseFont /Helvetica');
  });
});

describe('what a copy costs', () => {
  const make = (data: Uint8Array) => () =>
    createPdfWriter(() => {}, {
      fonts: [],
      subsetter: new Uint8Array(),
      pdfPages: [{ id: 'a', data, page: 1 }],
    });

  test('a value used over and over is charged each time, and refused as too large', () => {
    // A string of a megabyte, in an array that names it forty times: 80 million characters from a small file.
    const objects = simpleObjects();
    objects[2] = {
      num: 3,
      body: '<< /Type /Page /Parent 2 0 R /Contents 4 0 R /Resources << /Fonts 7 0 R >> >>',
    };
    objects.push(
      { num: 6, body: `(${'A'.repeat(1_000_000)})` },
      { num: 7, body: `[${Array.from({ length: 40 }, () => '6 0 R').join(' ')}]` },
    );
    let found: unknown;
    try {
      make(source('', objects))();
    } catch (error) {
      found = error;
    }
    expect(found).toBeInstanceOf(BackgroundError);
    expect((found as BackgroundError).kind).toBe('too_large');
    // Built from a megabyte repeated, which takes seconds on a slow runner: more than the default 5.
  }, 30_000);

  test('an object that one page copies and another reads as content is nothing to the other', async () => {
    // Object 7 is a form on page 1 and the content of page 2, which also names it among its resources.
    const objects: TestObject[] = [
      { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
      { num: 2, body: '<< /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 /MediaBox [0 0 100 100] >>' },
      { num: 3, body: '<< /Type /Page /Parent 2 0 R /Resources << /XObject << /X 7 0 R >> >> >>' },
      {
        num: 5,
        body: '<< /Type /Page /Parent 2 0 R /Contents 7 0 R /Resources << /XObject << /X 7 0 R >> >> >>',
      },
      {
        num: 7,
        body: '/Type /XObject /Subtype /Form /BBox [0 0 1 1]',
        data: new TextEncoder().encode('q Q'),
      },
    ];
    const data = source('', objects);
    const size = { width: 100, height: 100 };
    const out = await write(
      [
        { id: 'a', data, page: 1 },
        { id: 'b', data, page: 2 },
      ],
      [list(['a'], size), list(['b'], size)],
    );
    // All pages share one set of resources, which names the forms in the order given: Fm0 is a, Fm1 is b.
    const doc = parsePdf(out);
    const named = dict(dict(doc.resolve(doc.page(1).resources)).map.get('XObject'));
    const form = doc.resolve(named.map.get('Fm1')) as PdfStream;
    const x = dict(dict(form.dict.map.get('Resources')).map.get('XObject')).map.get('X');
    expect(x).toBeNull();
    // Page 1 still has its own copy.
    const first = formOf(out).form;
    const own = dict(dict(first.dict.map.get('Resources')).map.get('XObject')).map.get('X');
    expect(own).toMatchObject({ kind: 'ref' });
  });
});

describe('a background that cannot be used', () => {
  test('a file that is refused fails when the writer is made', () => {
    const encrypted = buildTable(simpleObjects(), '/Root 1 0 R /Encrypt 5 0 R');
    const make = (data: Uint8Array, page = 1) =>
      createPdfWriter(() => {}, {
        fonts: [],
        subsetter: new Uint8Array(),
        pdfPages: [{ id: 'a', data, page }],
      });
    expect(() => make(encrypted)).toThrow(PdfParseError);
    expect(() => make(new Uint8Array(10))).toThrow(PdfParseError);
    expect(() => make(source(), 2)).toThrow(PdfParseError);
    expect(() =>
      createPdfWriter(() => {}, {
        fonts: [],
        subsetter: new Uint8Array(),
        pdfPages: [
          { id: 'a', data: source(), page: 1 },
          { id: 'a', data: source(), page: 1 },
        ],
      }),
    ).toThrow('duplicate PDF page');
  });

  test('an unknown ID is rejected, and the writer goes on', async () => {
    const writer = createPdfWriter(() => {}, { fonts: [], subsetter: new Uint8Array() });
    await expect(writer.addPage(list(['nope']))).rejects.toThrow(PdfError);
    await writer.addPage({
      pageSize: { width: 10, height: 10 },
      commands: [],
      resources: { fonts: [], images: [] },
    });
  });

  test('a stream with its data in another file is refused before anything is written', () => {
    const objects = simpleObjects();
    objects[2] = {
      num: 3,
      body: '<< /Type /Page /Parent 2 0 R /Contents 4 0 R /Resources << /ExtGState << /G 5 0 R >> >> >>',
    };
    objects[4] = { num: 5, body: '/F (other.bin)', data: new Uint8Array() };
    const chunks: Uint8Array[] = [];
    const make = () =>
      createPdfWriter((c) => void chunks.push(c), {
        fonts: [],
        subsetter: new Uint8Array(),
        pdfPages: [{ id: 'a', data: source('', objects), page: 1 }],
      });
    expect(make).toThrow(BackgroundError);
    expect(make).toThrow('another file');
    expect(chunks.length).toBe(0);
  });

  test('an object that refers to itself is refused, not followed for ever', () => {
    const objects = simpleObjects();
    objects[2] = {
      num: 3,
      body: '<< /Type /Page /Parent 2 0 R /Contents 4 0 R /Resources << /Fonts 6 0 R >> >>',
    };
    objects.push({ num: 6, body: '[6 0 R 6 0 R]' });
    const data = source('', objects);
    expect(() =>
      createPdfWriter(() => {}, {
        fonts: [],
        subsetter: new Uint8Array(),
        pdfPages: [{ id: 'a', data, page: 1 }],
      }),
    ).toThrow('too complex');
  });

  test('a page with a damaged content stream is refused before the first page is written', () => {
    const objects = simpleObjects();
    objects[3] = {
      num: 4,
      body: '/Filter /FlateDecode',
      data: new TextEncoder().encode('not flate'),
    };
    const chunks: Uint8Array[] = [];
    const make = () =>
      createPdfWriter((c) => void chunks.push(c), {
        fonts: [],
        subsetter: new Uint8Array(),
        pdfPages: [{ id: 'a', data: source('', objects), page: 1 }],
      });
    expect(make).toThrow(BackgroundError);
    expect(chunks.length).toBe(0);
  });
});

export { text };

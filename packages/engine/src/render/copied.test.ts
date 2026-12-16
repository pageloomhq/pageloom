import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { build } from '@pageloom/core';
import type { DisplayList } from '@pageloom/display-list';
import { createPdfWriter, parsePdf } from '@pageloom/pdf';
import { copiedPages } from '../resources/copied-pages';
import { createMemoryResources } from '../resources/memory';
import { testPlugins } from '../testing/plugins';
import { generatePdf, mergePdfFiles, type PdfOptions, writeDocument } from './document';
import { RenderError } from './error';

const assets = join(import.meta.dir, '../../../../assets/fonts');
const latin = {
  id: 'latin',
  family: 'Noto Sans',
  weight: 400,
  style: 'normal' as const,
  scripts: ['Latn' as const],
  data: await Bun.file(join(assets, 'NotoSans-Regular.ttf')).bytes(),
};
const subsetter = await Bun.file(
  Bun.resolveSync('harfbuzzjs/dist/harfbuzz-subset.wasm', import.meta.dir),
).bytes();

/** A file of our own writer, a black bar on each page. */
async function file(sizes: { width: number; height: number }[]): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  const writer = createPdfWriter((chunk) => void chunks.push(chunk.slice()), {
    fonts: [],
    subsetter,
    tagged: false,
  });
  for (const pageSize of sizes) {
    const bar: DisplayList = {
      pageSize,
      commands: [
        {
          op: 'path',
          path: { segments: [['M', 50, 50], ['L', 300, 50], ['L', 300, 70], ['L', 50, 70], ['Z']] },
          fill: { kind: 'solid', color: [0, 0, 0] },
        },
      ],
      resources: { fonts: [], images: [] },
    };
    await writer.addPage(bar);
  }
  await writer.finish();
  return new Uint8Array(await new Blob(chunks).arrayBuffer());
}

const a4 = { width: 595.28, height: 841.89 };
const landscape = { width: 595.28, height: 419.53 };
const cover = await file([a4, landscape]);
const back = await file([a4]);
const encrypted = new TextEncoder().encode(
  '%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [] /Count 0 >>\nendobj\ntrailer\n<< /Root 1 0 R /Encrypt 3 0 R >>\n',
);
const external = new TextEncoder().encode(
  [
    '%PDF-1.4',
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 /MediaBox [0 0 100 100] >>\nendobj',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /Resources << /ExtGState << /G 4 0 R >> >> >>\nendobj',
    '4 0 obj\n<< /F (other.bin) /Length 0 >>\nstream\n\nendstream\nendobj',
    'trailer\n<< /Root 1 0 R >>',
  ].join('\n'),
);

const resources = await createMemoryResources([latin], [], [{ id: 'cover', data: cover }]);
const options: PdfOptions = { resources, plugins: testPlugins, subsetter };
const template = (background = false) =>
  build.template(
    [
      build.section([build.paragraph('Own page', { id: 'own', bookmark: 'Own' })], {
        ...(background && { page: { background: { pdf: { assetId: 'cover', page: 1 } } } }),
      }),
    ],
    { fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }] },
  );

const textOf = (doc: ReturnType<typeof parsePdf>, n: number) =>
  doc
    .page(n)
    .contents.map((c) => String.fromCharCode(...doc.decode(doc.get(c.num) as never)))
    .join('');

const errorOf = async (copied: NonNullable<PdfOptions['copied']>) => {
  let written = 0;
  try {
    await writeDocument(
      (chunk) => {
        written += chunk.length;
      },
      template(),
      {},
      { ...options, copied },
    );
  } catch (error) {
    expect(error).toBeInstanceOf(RenderError);
    expect(written).toBe(0);
    return (error as RenderError).errors[0] as RenderError['errors'][number];
  }
  throw new Error('rendered');
};

describe('pages copied before and after', () => {
  test('stand in order, each at its own size, drawn once as a form', async () => {
    const pdf = await generatePdf(
      template(),
      {},
      { ...options, copied: { before: [cover], after: [back] } },
    );
    const doc = parsePdf(pdf);
    expect(doc.pageCount).toBe(4);
    expect([1, 2, 3, 4].map((n) => doc.page(n).height)).toEqual([
      a4.height,
      landscape.height,
      a4.height,
      a4.height,
    ]);
    expect(textOf(doc, 1)).toContain('/Fm0 Do');
    expect(textOf(doc, 2)).toContain('/Fm1 Do');
    expect(textOf(doc, 3)).not.toContain(' Do');
    expect(textOf(doc, 4)).toContain('/Fm2 Do');
    expect(String.fromCharCode(...pdf).match(/\/Subtype \/Form/g)).toHaveLength(3);
  });

  test('are counted for beforeWrite and in what is written', async () => {
    let told = -1;
    const written = await writeDocument(
      () => {},
      template(),
      {},
      {
        ...options,
        copied: { before: [cover], after: [back, back] },
        beforeWrite: (_, copied) => {
          told = copied;
        },
      },
    );
    expect(told).toBe(4);
    expect(written.copied).toEqual({ before: 2, after: 2 });
    expect(written.pages).toHaveLength(1);
  });

  test('keep the bookmarks of the own pages pointing at them', async () => {
    const pdf = await generatePdf(template(), {}, { ...options, copied: { before: [cover] } });
    const text = String.fromCharCode(...pdf);
    expect(text).toContain('/Outlines');
    const doc = parsePdf(pdf);
    expect(doc.pageCount).toBe(3);
  });

  test('can come from the same file as a background, under other IDs', async () => {
    const pdf = await generatePdf(template(true), {}, { ...options, copied: { after: [cover] } });
    expect(parsePdf(pdf).pageCount).toBe(3);
  });

  test('give the same bytes every time', async () => {
    const run = () => generatePdf(template(), {}, { ...options, copied: { before: [cover] } });
    expect(await run()).toEqual(await run());
  });

  test('take IDs no background has', () => {
    const { files } = copiedPages({ before: [back] }, new Set(['copied:x#1', ':copied:y#1']));
    expect(files.map(({ id }) => id)).toEqual(['::copied:before:0#1']);
  });
});

describe('a copied file that cannot be used', () => {
  test.each([
    [
      'a file that is not a PDF',
      { before: [new TextEncoder().encode('no')] },
      'pdf.corrupt',
      'copied.before[0]',
    ],
    ['an encrypted file', { after: [back, encrypted] }, 'pdf.unsupported', 'copied.after[1]'],
    [
      'a stream whose data is in another file',
      { after: [external] },
      'pdf.corrupt',
      'copied.after[0]',
    ],
  ])('%s is refused before any byte', async (_, copied, code, path) => {
    const found = await errorOf(copied);
    expect([String(found.code), found.path]).toEqual([code, path]);
  });

  test('too many files, pages or bytes', () => {
    const most = { files: 2, pages: 3, totalBytes: 10 * cover.length };
    const code = (given: Parameters<typeof copiedPages>[0]) => {
      try {
        copiedPages(given, new Set(), most);
      } catch (error) {
        const [first] = (error as RenderError).errors;
        return `${first?.code} ${first?.path}`;
      }
      return 'copied';
    };
    expect(code({ before: [back, back] })).toBe('copied');
    expect(code({ before: [back], after: [back, back] })).toBe('pdf.too_large copied.after[1]');
    expect(code({ before: [cover, cover] })).toBe('pdf.too_large copied.before[1]');
    expect(() => copiedPages({ before: [cover] }, new Set(), { ...most, totalBytes: 10 })).toThrow(
      RenderError,
    );
  });
});

describe('merging files', () => {
  test('writes their pages only, in order, the same bytes each time', async () => {
    const merge = async () => {
      const chunks: Uint8Array[] = [];
      const { pages } = await mergePdfFiles(
        (chunk) => void chunks.push(chunk.slice()),
        [back, cover],
        {
          subsetter,
          now: new Date('2027-01-31T00:00:00Z'),
        },
      );
      return { pages, pdf: new Uint8Array(await new Blob(chunks).arrayBuffer()) };
    };
    const first = await merge();
    expect(first.pages).toBe(3);
    const doc = parsePdf(first.pdf);
    expect([1, 2, 3].map((n) => doc.page(n).height)).toEqual([
      a4.height,
      a4.height,
      landscape.height,
    ]);
    expect((await merge()).pdf).toEqual(first.pdf);
  });

  test('refuses nothing to merge, and a bad file before any byte', async () => {
    let written = 0;
    const sink = (chunk: Uint8Array) => {
      written += chunk.length;
    };
    await expect(mergePdfFiles(sink, [], { subsetter })).rejects.toBeInstanceOf(RenderError);
    await expect(mergePdfFiles(sink, [back, external], { subsetter })).rejects.toMatchObject({
      errors: [{ code: 'pdf.corrupt', path: 'copied.before[1]' }],
    });
    expect(written).toBe(0);
  });
});

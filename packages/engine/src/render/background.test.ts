import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { type Block, build } from '@pageloom/core';
import type { DisplayList } from '@pageloom/display-list';
import { createPdfWriter, parsePdf } from '@pageloom/pdf';
import { createMemoryResources } from '../resources/memory';
import { testPlugins } from '../testing/plugins';
import { generatePdf, layoutDocument, type PdfOptions, writeDocument } from './document';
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

/** A form of two pages, made by our own writer: a grey sheet and a black bar. */
async function form(pages = 2): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  const writer = createPdfWriter((chunk) => void chunks.push(chunk.slice()), {
    fonts: [],
    subsetter,
    tagged: false,
  });
  for (let n = 0; n < pages; n++) {
    const bar: DisplayList = {
      pageSize: { width: 595.28, height: 841.89 },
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
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

const encrypted = new TextEncoder().encode(
  '%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [] /Count 0 >>\nendobj\ntrailer\n<< /Root 1 0 R /Encrypt 3 0 R >>\n',
);

// Its graphics state has its data in another file, which a copy must never follow.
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

const resources = await createMemoryResources(
  [latin],
  [],
  [
    { id: 'form', data: await form() },
    { id: 'locked', data: encrypted },
    { id: 'external', data: external },
    { id: 'noise', data: new TextEncoder().encode('not a pdf at all') },
  ],
);
const options: PdfOptions = { resources, plugins: testPlugins, subsetter };

const rows = (count: number) => Array.from({ length: count }, () => [null]);
const body: Block[] = [
  build.paragraph('Name', { id: 'name' }),
  build.block({ t: 'table', id: 'table', columns: [{}], rows: rows(120) }),
];
const withBackground = (background: unknown) =>
  build.template(
    [
      build.section(body, {
        page: { background: background as never },
      }),
    ],
    { fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }] },
  );
const on = (assetId: string, page = 1, perPage?: 'all' | 'first' | 'rest') =>
  withBackground({ pdf: { assetId, page }, ...(perPage && { perPage }) });

const errorOf = async (template: unknown): Promise<RenderError['errors'][number]> => {
  try {
    await generatePdf(template, {}, options);
  } catch (error) {
    expect(error).toBeInstanceOf(RenderError);
    return (error as RenderError).errors[0] as RenderError['errors'][number];
  }
  throw new Error('rendered');
};

/** How many pages draw a form, and how many forms the file holds. */
async function shown(
  template: unknown,
): Promise<{ pages: number; drawing: number; forms: number }> {
  const file = await generatePdf(template, {}, options);
  const doc = parsePdf(file);
  let drawing = 0;
  for (let n = 1; n <= doc.pageCount; n++) {
    const text = doc
      .page(n)
      .contents.map((c) => String.fromCharCode(...doc.decode(doc.get(c.num) as never)))
      .join('');
    if (text.includes('/Fm0 Do')) drawing++;
  }
  const forms = String.fromCharCode(...file).match(/\/Subtype \/Form/g)?.length ?? 0;
  return { pages: doc.pageCount, drawing, forms };
}

describe('a PDF page under the content', () => {
  test('is drawn first, on each page, and written once', async () => {
    const result = await shown(on('form'));
    expect(result.pages).toBeGreaterThan(2);
    expect(result.drawing).toBe(result.pages);
    expect(result.forms).toBe(1);
  });

  test('is drawn as the page says, on the first page or the rest', async () => {
    const all = await shown(on('form'));
    expect((await shown(on('form', 1, 'first'))).drawing).toBe(1);
    expect((await shown(on('form', 2, 'rest'))).drawing).toBe(all.pages - 1);
  });

  test('is an artifact in the display list, before anything else', async () => {
    const { displayLists } = await layoutDocument(on('form'), {}, options);
    const [first] = displayLists;
    expect(first?.commands.slice(0, 3)).toEqual([
      { op: 'beginTag', role: 'Artifact' },
      { op: 'pdfPage', id: 'form#1', x: 0, y: 0, width: 595.28, height: 841.89 },
      { op: 'endTag' },
    ]);
    expect(first?.resources.pdfPages).toEqual(['form#1']);
  });

  test('gives the same bytes every time', async () => {
    const run = () => generatePdf(on('form'), {}, options);
    expect(await run()).toEqual(await run());
  });
});

describe('a background that cannot be used', () => {
  const path = 'sections[0].page.background.pdf';

  test.each([
    ['a PDF that is not there', on('missing'), 'pdf.not_found'],
    ['a file that is not a PDF', on('noise'), 'pdf.corrupt'],
    ['an encrypted file', on('locked'), 'pdf.unsupported'],
    ['a page the file does not have', on('form', 3), 'pdf.no_page'],
    ['a stream whose data is in another file', on('external'), 'pdf.corrupt'],
  ])('%s', async (_, template, code) => {
    const found = await errorOf(template);
    expect(String(found.code)).toBe(code);
    expect(found.path).toBe(path);
    expect(found.stage).toBe('resources');
  });

  test('a form that fails is refused before the first page is written, whichever pages show it', async () => {
    let written = 0;
    const sink = (chunk: Uint8Array) => {
      written += chunk.length;
    };
    for (const perPage of ['all', 'first', 'rest'] as const) {
      const template = on('external', 1, perPage);
      await expect(writeDocument(sink, template, {}, options)).rejects.toBeInstanceOf(RenderError);
    }
    expect(written).toBe(0);
  });

  test('a colour or an image is not drawn yet', async () => {
    const color = await errorOf(withBackground({ color: '#ffffff' }));
    expect([color.code, color.path]).toEqual([
      'render.unsupported',
      'sections[0].page.background.color',
    ]);
  });
});

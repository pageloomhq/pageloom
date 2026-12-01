import { beforeAll, describe, expect, test } from 'bun:test';
import { concat, latin1, readPdf } from './test-pdf';
import { createPdfWriter, type PdfGlyph, type PdfPage, type PdfResources } from './writer';

const root = `${import.meta.dir}/../../..`;
let resources: PdfResources;

beforeAll(async () => {
  resources = {
    fonts: [
      { id: 'sans', data: await Bun.file(`${root}/assets/fonts/NotoSans-Regular.ttf`).bytes() },
    ],
    subsetter: await Bun.file(
      Bun.resolveSync('harfbuzzjs/dist/harfbuzz-subset.wasm', import.meta.dir),
    ).bytes(),
  };
});

const page: PdfPage = {
  width: 200,
  height: 100,
  items: [
    { type: 'rect', x: 10, y: 20, width: 30, height: 40, fill: [1, 0, 0] },
    {
      type: 'text',
      fontId: 'sans',
      size: 10,
      fill: [0, 0, 0],
      glyphs: [
        { id: 36, x: 10, y: 80, text: 'A' },
        { id: 37, x: 30, y: 80, text: 'B' },
        { id: 36, x: 10, y: 90, text: 'A' },
      ],
    },
  ],
};

async function write(pages: PdfPage[]): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  const writer = createPdfWriter((chunk) => void chunks.push(chunk), resources);
  for (const p of pages) await writer.addPage(p);
  await writer.finish();
  return concat(chunks);
}

const dicts = (pdf: Uint8Array) => [...readPdf(pdf).objects.values()];

describe('createPdfWriter', () => {
  test('writes a PDF 1.7 file whose xref and stream lengths are right', async () => {
    const pdf = await write([page, page]);
    expect(latin1(pdf).startsWith('%PDF-1.7\n')).toBe(true);
    const { trailer } = readPdf(pdf);
    expect(trailer).toContain('/Root 1 0 R');
    expect(trailer).toMatch(/\/ID \[<([0-9A-F]{32})> <\1>\]/);
    const all = dicts(pdf).map((o) => o.dict);
    expect(all.some((d) => d.includes('/Type /Pages') && d.includes('/Count 2'))).toBe(true);
    expect(all.filter((d) => /\/Type \/Page\b/.test(d))).toHaveLength(2);
  });

  test('converts to the bottom-left origin', async () => {
    const content = latin1(dicts(await write([page])).find((o) => o.stream)?.stream as Uint8Array);
    expect(content).toContain('1 0 0 rg\n10 40 30 40 re\nf\n');
    expect(content).toContain('/F0 10 Tf\n1 0 0 1 10 20 Tm\n');
    expect(content).toContain('1 0 0 1 10 10 Tm\n');
  });

  test('places glyphs with adjustments from the declared widths', async () => {
    const pdf = await write([page]);
    const objects = dicts(pdf);
    const widths = /\/W \[36 \[([\d.]+) ([\d.]+)\]\]/.exec(
      objects.find((o) => o.dict.includes('/CIDFontType2'))?.dict ?? '',
    );
    const content = latin1(objects.find((o) => o.stream)?.stream as Uint8Array);
    const shown = /\[<0024> (-?[\d.]+) <0025>\] TJ/.exec(content);
    // Pen after A is 10 + width; the adjustment moves it to x = 30 (in thousandths of the size).
    expect(Number(shown?.[1])).toBeCloseTo(Number(widths?.[1]) - 2000, 3);
  });

  test('embeds a subset CID font with a ToUnicode map', async () => {
    const objects = dicts(await write([page]));
    const type0 = objects.find((o) => o.dict.includes('/Type0'))?.dict;
    expect(type0).toMatch(/\/BaseFont \/[A-Z]{6}\+NotoSans-Regular/);
    expect(type0).toContain('/Encoding /Identity-H');
    expect(type0).toContain('/ToUnicode ');
    expect(objects.some((o) => o.dict.includes('/CIDToGIDMap /Identity'))).toBe(true);
    const file = objects.find((o) => o.dict.includes('/Length1 '));
    expect(file?.dict).toContain(`/Length1 ${file?.stream?.length}`);
    const cmaps = objects.filter((o) => o.stream && latin1(o.stream).includes('beginbfchar'));
    expect(latin1(cmaps[0]?.stream as Uint8Array)).toContain('<0024> <0041>\n<0025> <0042>');
  });

  describe('text extraction', () => {
    const run = (glyphs: PdfGlyph[]): PdfPage => ({
      width: 100,
      height: 100,
      items: [{ type: 'text', fontId: 'sans', size: 10, fill: [0, 0, 0], glyphs }],
    });
    const parts = async (pages: PdfPage[]) => {
      const streams = dicts(await write(pages)).flatMap((o) =>
        o.stream && !o.dict.includes('/Length1') ? [latin1(o.stream)] : [],
      );
      return {
        contents: streams.filter((s) => !s.includes('begincmap')),
        cmap: streams.find((s) => s.includes('begincmap')) ?? '',
      };
    };

    test('marks a cluster of several glyphs and keeps its text out of the shared map', async () => {
      const { contents, cmap } = await parts([
        run([
          { id: 84, x: 10, y: 10, text: 'q\u0302' },
          { id: 700, x: 14, y: 10 },
        ]),
        run([{ id: 84, x: 10, y: 10, text: 'q' }]),
      ]);
      expect(contents[0]).toMatch(
        /\/Span << \/ActualText <FEFF00710302> >> BDC\n1 0 0 1 10 90 Tm\n\[<0054>[^\n]*<02BC>\] TJ\nEMC\n/,
      );
      expect(contents[1]).not.toContain('ActualText');
      expect(cmap).toContain('<0054> <0071>');
      expect(cmap).not.toContain('<00710302>');
    });

    test('falls back to the cluster text for a glyph never seen alone', async () => {
      const { cmap } = await parts([
        run([
          { id: 84, x: 10, y: 10, text: 'q\u0302' },
          { id: 700, x: 14, y: 10 },
        ]),
      ]);
      expect(cmap).toContain('<0054> <00710302>');
    });

    test('marks a glyph that stands for other text than before, across pages', async () => {
      const { contents, cmap } = await parts([
        run([{ id: 3, x: 10, y: 10, text: ' ' }]),
        run([
          { id: 36, x: 10, y: 10, text: 'A' },
          { id: 3, x: 20, y: 10, text: '\u00a0' },
          { id: 37, x: 30, y: 10, text: 'B' },
        ]),
      ]);
      expect(contents[1]).toMatch(
        /<0024>\] TJ\n\/Span << \/ActualText <FEFF00A0> >> BDC\n\[[^\n]*<0003>\] TJ\nEMC\n\[[^\n]*<0025>\] TJ/,
      );
      expect(cmap).toContain('<0003> <0020>');
    });

    test('keeps invisible characters out of what a glyph usually stands for', async () => {
      const { contents, cmap } = await parts([
        run([{ id: 36, x: 10, y: 10, text: '­A' }]),
        run([{ id: 36, x: 10, y: 10, text: 'A' }]),
      ]);
      expect(contents[0]).toContain('/ActualText <FEFF00AD0041>');
      expect(contents[1]).not.toContain('ActualText');
      expect(cmap).toContain('<0024> <0041>');
    });
  });

  test('leaves unused fonts out', async () => {
    const pdf = await write([{ width: 10, height: 10, items: [] }]);
    expect(latin1(pdf)).not.toContain('/Type0');
  });

  test('streams each page to the sink before the document is finished', async () => {
    let received = 0;
    const writer = createPdfWriter((chunk) => {
      received += chunk.length;
    }, resources);
    await writer.addPage(page);
    const afterFirst = received;
    expect(afterFirst).toBeGreaterThan(0);
    await writer.addPage(page);
    expect(received).toBeGreaterThan(afterFirst);
    await writer.finish();
  });

  test('waits for a slow sink and gives identical bytes', async () => {
    const chunks: Uint8Array[] = [];
    const writer = createPdfWriter(async (chunk) => {
      await Promise.resolve();
      chunks.push(chunk);
    }, resources);
    await writer.addPage(page);
    await writer.finish();
    expect(concat(chunks)).toEqual(await write([page]));
  });

  test('gives a different ID to different content', async () => {
    const id = (pdf: Uint8Array) => /\/ID \[<(\w+)>/.exec(readPdf(pdf).trailer)?.[1];
    expect(id(await write([page]))).not.toBe(id(await write([{ ...page, width: 201 }])));
  });

  test('rejects a bad page without writing it, and stays usable', async () => {
    const chunks: Uint8Array[] = [];
    const writer = createPdfWriter((chunk) => void chunks.push(chunk), resources);
    const text = (change: object): PdfPage => ({
      width: 10,
      height: 10,
      items: [
        {
          type: 'text',
          fontId: 'sans',
          size: 10,
          fill: [0, 0, 0],
          glyphs: [{ id: 36, x: 0, y: 0, text: 'A' }],
          ...change,
        },
      ],
    });
    const bad: PdfPage[] = [
      { width: 0, height: 10, items: [] },
      { width: 10, height: 20000, items: [] },
      text({ fontId: 'missing' }),
      text({ size: 0 }),
      text({ fill: [0, 2, 0] }),
      text({ glyphs: [{ id: 65535, x: 0, y: 0 }] }),
      text({ glyphs: [{ id: 1.5, x: 0, y: 0 }] }),
      text({ glyphs: [{ id: 36, x: Number.NaN, y: 0 }] }),
      text({ glyphs: [{ id: 36, x: 0, y: 0, text: '\ud800' }] }),
    ];
    for (const p of bad) await expect(writer.addPage(p)).rejects.toThrow();
    expect(chunks).toHaveLength(0);
    await writer.addPage(page);
    await writer.finish();
    expect(concat(chunks)).toEqual(await write([page]));
  });

  test('refuses overlapping calls, empty documents and use after finish', async () => {
    const writer = createPdfWriter(() => {}, resources);
    await expect(writer.finish()).rejects.toThrow('no pages');
    const first = writer.addPage(page);
    await expect(writer.addPage(page)).rejects.toThrow('in progress');
    await first;
    await writer.finish();
    await expect(writer.addPage(page)).rejects.toThrow('finished');
    await expect(writer.finish()).rejects.toThrow('finished');
  });

  test('cannot continue after the sink fails', async () => {
    const writer = createPdfWriter(() => {
      throw new Error('disk full');
    }, resources);
    await expect(writer.addPage(page)).rejects.toThrow('disk full');
    await expect(writer.addPage(page)).rejects.toThrow('failed');
  });

  test('rejects duplicate font IDs', () => {
    const font = resources.fonts[0] as PdfResources['fonts'][number];
    expect(() => createPdfWriter(() => {}, { ...resources, fonts: [font, font] })).toThrow();
  });
});

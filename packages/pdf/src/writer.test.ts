import { beforeAll, describe, expect, test } from 'bun:test';
import type { DisplayCommand, DisplayList, GlyphRun, Paint } from '@pageloom/display-list';
import { withFlags } from './test-font';
import { concat, latin1, readPdf } from './test-pdf';
import { createPdfWriter, type PdfResources } from './writer';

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

const black: Paint = { kind: 'solid', color: [0, 0, 0] };

interface Glyph {
  id: number;
  x: number;
  y: number;
  /** On the first glyph of a cluster. */
  text?: string;
}

/** A text command from glyphs, with the cluster text joined into the run's text. */
function textCommand(glyphs: Glyph[], change: Partial<GlyphRun> = {}): DisplayCommand {
  let text = '';
  let cluster = 0;
  const clusters = glyphs.map((glyph) => {
    if (glyph.text !== undefined) {
      cluster = text.length;
      text += glyph.text;
    }
    return cluster;
  });
  return {
    op: 'text',
    run: {
      fontId: 'sans',
      size: 10,
      color: black,
      text: text || 'A',
      glyphs: Uint16Array.from(glyphs, (glyph) => glyph.id),
      x: Float32Array.from(glyphs, (glyph) => glyph.x),
      y: Float32Array.from(glyphs, (glyph) => glyph.y),
      clusters: Uint32Array.from(clusters),
      direction: 'ltr',
      script: 'Latn',
      ...change,
    },
  };
}

const sheet = (width: number, height: number, ...commands: DisplayCommand[]): DisplayList => ({
  pageSize: { width, height },
  commands,
  resources: { fonts: ['sans'], images: [] },
});

const rect: DisplayCommand = {
  op: 'path',
  path: { segments: [['M', 10, 20], ['L', 40, 20], ['L', 40, 60], ['L', 10, 60], ['Z']] },
  fill: { kind: 'solid', color: [1, 0, 0] },
};

const page = sheet(
  200,
  100,
  rect,
  textCommand([
    { id: 36, x: 10, y: 80, text: 'A' },
    { id: 37, x: 30, y: 80, text: 'B' },
    { id: 36, x: 10, y: 90, text: 'A' },
  ]),
);

async function write(
  pages: DisplayList[],
  change: Partial<PdfResources> = {},
): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  const writer = createPdfWriter((chunk) => void chunks.push(chunk), { ...resources, ...change });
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
    expect(content).toContain('1 0 0 rg\n10 80 m\n40 80 l\n40 40 l\n10 40 l\nh\nf\n');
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
    const run = (glyphs: Glyph[]) => sheet(100, 100, textCommand(glyphs));
    const parts = async (pages: DisplayList[]) => {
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

    test('maps every later glyph of a cluster, to its mark or to the one character', async () => {
      const { cmap } = await parts([
        run([
          { id: 84, x: 10, y: 10, text: 'q\u0302' },
          { id: 700, x: 14, y: 10 },
        ]),
        run([
          { id: 90, x: 10, y: 10, text: '(' },
          { id: 91, x: 10, y: 14 },
          { id: 92, x: 10, y: 18 },
        ]),
        run([
          { id: 93, x: 10, y: 10, text: 'a\u200d' },
          { id: 94, x: 14, y: 10 },
        ]),
      ]);
      expect(cmap).toContain('<02BC> <0302>');
      expect(cmap).toContain('<005B> <0028>');
      expect(cmap).toContain('<005C> <0028>');
      expect(cmap).toContain('<005E> <0061>');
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

  test('strokes paths without changing the state of later ones', async () => {
    const stroked: DisplayCommand = {
      op: 'path',
      path: {
        segments: [
          ['M', 0, 0],
          ['C', 1, 1, 2, 2, 3, 3],
        ],
        rule: 'evenodd',
      },
      fill: { kind: 'solid', color: [0, 1, 0] },
      stroke: { paint: black, width: 2, dash: [3, 1], cap: 'round', join: 'bevel' },
    };
    const pdf = await write([sheet(10, 10, { op: 'save' }, stroked, { op: 'restore' })], {
      tagged: false,
    });
    const content = latin1(dicts(pdf).find((o) => o.stream)?.stream as Uint8Array);
    expect(content).toBe(
      'q\n0 1 0 rg\nq\n0 0 0 RG\n2 w 1 J 2 j [3 1] 0 d\n0 10 m\n1 9 2 8 3 7 c\nB*\nQ\nQ\n',
    );
  });

  test('turns a transform into page space: what the list draws at (x, y) lands at (x, height − y)', async () => {
    // A quarter turn clockwise about (5, 5), then a dot at (8, 5): it lands at (5, 8), so PDF y = 2.
    const turn: DisplayCommand = { op: 'transform', m: [0, 1, -1, 0, 10, 0] };
    const dot: DisplayCommand = {
      op: 'path',
      path: { segments: [['M', 8, 5]] },
      fill: black,
    };
    const pdf = await write([sheet(10, 10, { op: 'save' }, turn, dot, { op: 'restore' })], {
      tagged: false,
    });
    const content = latin1(dicts(pdf).find((o) => o.stream)?.stream as Uint8Array);
    expect(content).toContain('0 -1 1 0 0 10 cm\n');
    // The PDF matrix maps the written point (8, 10 − 5) to (5, 2).
    const [a, b, c, d, e, f] = [0, -1, 1, 0, 0, 10];
    expect([a * 8 + c * 5 + e, b * 8 + d * 5 + f]).toEqual([5, 2]);
  });

  test('refuses a link or anchor under a transform, and a matrix that cannot be undone', async () => {
    const turn: DisplayCommand = { op: 'transform', m: [0, 1, -1, 0, 10, 0] };
    const linked = sheet(10, 10, { op: 'save' }, turn, link('https://a.test'), { op: 'restore' });
    await expect(write([linked])).rejects.toThrow('a link cannot stand under a transform');
    const flat: DisplayCommand = { op: 'transform', m: [1, 0, 2, 0, 0, 0] };
    await expect(write([sheet(10, 10, { op: 'save' }, flat, { op: 'restore' })])).rejects.toThrow(
      'invertible',
    );
    const after = sheet(10, 10, { op: 'save' }, turn, { op: 'restore' }, link('https://a.test'));
    await expect(write([after])).resolves.toBeDefined();
  });

  test('fills with gradients as shading patterns, each defined once in the resources', async () => {
    const shaded = (fill: Paint): DisplayCommand => ({ ...rect, fill }) as DisplayCommand;
    const linear: Paint = {
      kind: 'linear',
      from: { x: 10, y: 20 },
      to: { x: 40, y: 20 },
      stops: [
        { at: 0.25, color: [1, 1, 1] },
        { at: 0.5, color: [0, 0, 1] },
        { at: 1, color: [1, 0, 0] },
      ],
    };
    const radial: Paint = {
      kind: 'radial',
      center: { x: 25, y: 40 },
      radius: 20,
      stops: [
        { at: 0, color: [0, 0, 0] },
        { at: 1, color: [1, 1, 1] },
      ],
    };
    const pdf = await write(
      [sheet(200, 100, shaded(linear), shaded(radial)), sheet(200, 100, shaded(linear))],
      { tagged: false },
    );
    const streams = dicts(pdf).filter((o) => o.stream);
    const first = latin1(streams[0]?.stream as Uint8Array);
    expect(first).toContain('/Pattern cs /G1 scn\n10 80 m');
    expect(first).toContain('/Pattern cs /G2 scn\n');
    expect(latin1(streams[1]?.stream as Uint8Array)).toContain('/Pattern cs /G1 scn\n');
    const resources = dicts(pdf).find((o) => o.dict.includes('/Pattern <<'))?.dict ?? '';
    expect(resources).toContain(
      '/G1 << /PatternType 2 /Shading << /ShadingType 2 /Coords [10 80 40 80] /ColorSpace /DeviceRGB /Function << /FunctionType 3 /Domain [0 1] /Functions [',
    );
    expect(resources).toContain(
      '/Bounds [0.25 0.5] /Encode [0 1 0 1 0 1] >> /Extend [true true] >> >>',
    );
    expect(resources).toContain(
      '/G2 << /PatternType 2 /Shading << /ShadingType 3 /Coords [25 60 0 25 60 20] /ColorSpace /DeviceRGB /Function << /FunctionType 2 /Domain [0 1] /C0 [0 0 0] /C1 [1 1 1] /N 1 >>',
    );
  });

  test('refuses gradients it cannot draw', async () => {
    const bad = (fill: Paint) => write([sheet(10, 10, { ...rect, fill } as DisplayCommand)]);
    const stops = [
      { at: 0, color: [0, 0, 0] as [number, number, number] },
      { at: 1, color: [1, 1, 1] as [number, number, number] },
    ];
    const at = { x: 0, y: 0 };
    await expect(bad({ kind: 'linear', from: at, to: at, stops })).rejects.toThrow('a length');
    await expect(bad({ kind: 'radial', center: at, radius: 0, stops })).rejects.toThrow('radius');
    await expect(
      bad({ kind: 'linear', from: at, to: { x: 1, y: 0 }, stops: [...stops].reverse() }),
    ).rejects.toThrow('in order');
    await expect(
      bad({
        kind: 'linear',
        from: at,
        to: { x: 1, y: 0 },
        stops: [{ ...stops[0], opacity: 0.5 } as never, stops[1] as never],
      }),
    ).rejects.toThrow('transparent');
  });

  test('accepts tags without drawing them', async () => {
    const extra = sheet(10, 10, { op: 'beginTag', role: 'P' }, { op: 'endTag' });
    // Without a tree, tags change nothing in the file.
    const untagged = { tagged: false };
    expect(await write([extra], untagged)).toEqual(await write([sheet(10, 10)], untagged));
  });

  const link = (url: string): DisplayCommand => ({
    op: 'link',
    rect: { x: 1, y: 2, width: 3, height: 4 },
    target: { url },
  });

  test('writes a link to an address as an annotation of its page', async () => {
    const pdf = await write([sheet(10, 10, link('https://a.test/(x)'))]);
    const objects = dicts(pdf).map((object) => object.dict);
    const annotation = objects.find((dict) => dict.includes('/Subtype /Link'));
    const address = Buffer.from('https://a.test/(x)').toString('hex').toUpperCase();
    expect(annotation).toContain('/Rect [1 4 4 8]');
    expect(annotation).toContain(`/URI <${address}>`);
    expect(objects.some((dict) => dict.includes('/Annots ['))).toBe(true);
  });

  test('refuses an address it may not write', async () => {
    for (const url of ['javascript:alert(1)', 'file:///x', 'https://a b', 'https://é']) {
      await expect(write([sheet(10, 10, link(url))])).rejects.toThrow('link');
    }
  });

  const anchor = (blockId: string): DisplayCommand => ({ op: 'anchor', blockId, x: 2, y: 3 });
  const jump = (blockId: string): DisplayCommand => ({
    op: 'link',
    rect: { x: 1, y: 2, width: 3, height: 4 },
    target: { blockId },
  });

  test('names the places that links lead to, on later pages too, sorted by name', async () => {
    const pdf = await write([sheet(10, 10, jump('b'), anchor('c')), sheet(10, 10, anchor('b'))]);
    const objects = dicts(pdf).map((object) => object.dict);
    expect(objects.find((dict) => dict.includes('/Subtype /Link'))).toContain('/Dest <62>');
    const tree = objects.find((dict) => dict.includes('/Names [<'));
    expect(tree).toMatch(/\/Names \[<62> \[\d+ 0 R \/XYZ 2 7 null\] <63> /);
    expect(objects.some((dict) => dict.includes('/Names << /Dests '))).toBe(true);
  });

  test('refuses a missing destination, a repeated one and one without a name', async () => {
    await expect(write([sheet(10, 10, jump('a'))])).rejects.toThrow('no page has');
    const twice = [sheet(10, 10, anchor('a')), sheet(10, 10, anchor('a'))];
    await expect(write(twice)).rejects.toThrow('same destination');
    await expect(write([sheet(10, 10, anchor(''))])).rejects.toThrow('name');
    await expect(write([sheet(10, 10, jump('\ud800'))])).rejects.toThrow('name');
  });

  test('names places with characters outside the first plane', async () => {
    const pdf = await write([sheet(10, 10, jump('😀𠀀'), anchor('😀𠀀'))]);
    const name = Buffer.from('😀𠀀').toString('hex').toUpperCase();
    expect(dicts(pdf).some((object) => object.dict.includes(`/Dest <${name}>`))).toBe(true);
  });

  const withFont = async (flags: number, list: DisplayList) => {
    const [font] = resources.fonts;
    if (!font) throw new Error('no font');
    const chunks: Uint8Array[] = [];
    const writer = createPdfWriter((chunk) => void chunks.push(chunk), {
      ...resources,
      fonts: [{ id: font.id, data: withFlags(font.data, flags) }],
    });
    await writer.addPage(list);
    await writer.finish();
    return { pdf: concat(chunks), data: withFlags(font.data, flags) };
  };

  test('embeds a font that may not be subset whole, under its own name', async () => {
    const { pdf, data } = await withFont(0x100, page);
    const objects = dicts(pdf);
    const file = objects.find((o) => o.dict.includes('/Length1 '));
    expect(file?.stream).toEqual(data);
    const type0 = objects.find((o) => o.dict.includes('/Type0'))?.dict;
    expect(type0).toContain('/BaseFont /NotoSans-Regular ');
  });

  test('refuses a font that may not be embedded, before writing anything', async () => {
    const [font] = resources.fonts;
    if (!font) throw new Error('no font');
    for (const flags of [0x2, 0x200]) {
      const chunks: Uint8Array[] = [];
      const writer = createPdfWriter((chunk) => void chunks.push(chunk), {
        ...resources,
        fonts: [{ id: font.id, data: withFlags(font.data, flags) }],
      });
      await expect(writer.addPage(page)).rejects.toThrow('does not allow embedding');
      expect(chunks).toHaveLength(0);
      // A page that sets nothing in it can still be written.
      await writer.addPage(sheet(10, 10));
      await writer.finish();
      expect(latin1(concat(chunks))).not.toContain('/Type0');
    }
  });

  test('leaves unused fonts out', async () => {
    const pdf = await write([sheet(10, 10)]);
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
    expect(id(await write([page]))).not.toBe(
      id(await write([{ ...page, pageSize: { width: 201, height: 100 } }])),
    );
  });

  test('rejects a bad page without writing it, and stays usable', async () => {
    const chunks: Uint8Array[] = [];
    const writer = createPdfWriter((chunk) => void chunks.push(chunk), resources);
    const text = (change: Partial<GlyphRun>, glyph: Partial<Glyph> = {}) =>
      sheet(10, 10, textCommand([{ id: 36, x: 0, y: 0, text: 'A', ...glyph }], change));
    const line = (change: object) => sheet(10, 10, { ...rect, ...change } as DisplayCommand);
    const bad: DisplayList[] = [
      sheet(0, 10),
      sheet(10, 20000),
      text({ fontId: 'missing' }),
      text({ size: 0 }),
      text({ color: { kind: 'solid', color: [0, 2, 0] } }),
      text({ color: { kind: 'solid', color: [0, 0, 0], opacity: 0.5 } }),
      text({}, { id: 65535 }),
      text({}, { x: Number.NaN }),
      text({}, { text: '\ud800' }),
      text({ clusters: Uint32Array.of(1) }),
      text({ clusters: Uint32Array.of(0, 0) }),
      text({}, { text: 'a'.repeat(257) }),
      text({ size: 1e-6 }),
      sheet(
        10,
        10,
        textCommand(
          [
            { id: 36, x: 0, y: 0, text: 'A' },
            { id: 36, x: 1, y: 0, text: 'B' },
            { id: 36, x: 2, y: 0 },
          ],
          { clusters: Uint32Array.of(0, 1, 0) },
        ),
      ),
      line({ stroke: { paint: black, width: 1e-6 } }),
      line({ stroke: { paint: black, width: 1, dash: [1e-6] } }),
      text({ text: '\u{1f600}x', clusters: Uint32Array.of(1) }),
      line({ fill: undefined }),
      line({ path: { segments: [['L', 1, 1]] } }),
      line({ stroke: { paint: black, width: 0 } }),
      line({ stroke: { paint: black, width: 1, dash: [0] } }),
      sheet(10, 10, { op: 'save' }),
      sheet(10, 10, { op: 'restore' }),
      sheet(10, 10, { op: 'transform', m: [1, 0, 0, 1, Number.NaN, 0] }),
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

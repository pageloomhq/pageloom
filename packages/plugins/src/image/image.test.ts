import { describe, expect, test } from 'bun:test';
import { type Block, build } from '@pageloom/core';
import type { DisplayCommand } from '@pageloom/display-list';
import {
  createMemoryResources,
  generatePdf,
  type LayoutBox,
  layoutDocument,
} from '@pageloom/engine';
import { builtinPlugins } from '../registry';
import { inFlow, inFrame, rounded } from './place';

/** A grey PNG of the size given. */
async function png(width: number, height: number): Promise<Uint8Array> {
  const word = (v: number) => [v >>> 24, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
  const chunk = (name: string, body: ArrayLike<number>) => [
    ...word(body.length),
    ...Array.from(name, (c) => c.charCodeAt(0)),
    ...Array.from(body),
    ...word(0),
  ];
  const raw = new Blob([new Uint8Array(height * (width + 1))]);
  const packed = raw.stream().pipeThrough(new CompressionStream('deflate'));
  return Uint8Array.from([
    ...[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    ...chunk('IHDR', [...word(width), ...word(height), 8, 0, 0, 0, 0]),
    ...chunk('IDAT', new Uint8Array(await new Response(packed).arrayBuffer())),
    ...chunk('IEND', []),
  ]);
}

// 160 by 80 pixels, so 120 by 60 pt; and 800 by 400, wider than the page's 200 pt.
const resources = await createMemoryResources(
  [],
  [
    { id: 'small', data: await png(160, 80) },
    { id: 'wide', data: await png(800, 400) },
    { id: 'tall', data: await png(40, 2000) },
  ],
);

const image = (assetId: string, extra: object = {}, id = 'i') =>
  ({ id, t: 'image', source: { kind: 'asset', assetId }, ...extra }) as never as Block;
const canvas = (block: Block, w: number, h: number) =>
  ({
    id: 'c',
    t: 'canvas',
    height: 300,
    children: [{ frame: { x: 0, y: 0, w, h }, block }],
  }) as never as Block;

const template = (body: Block[]) =>
  build.template(
    [
      build.section(body, {
        page: {
          size: { width: 220, height: 320 },
          margins: { top: 10, right: 10, bottom: 10, left: 10 },
        },
      } as never),
    ],
    { fonts: [{ id: 'body', family: 'None', source: 'builtin' }] },
  );
const lay = async (body: Block[], data = {}) => {
  const result = await layoutDocument(template(body), data, {
    plugins: builtinPlugins,
    resources,
  });
  const box = result.pages[0]?.content[0]?.box;
  const commands = result.displayLists[0]?.commands.filter((c) => c.op !== 'beginTag') ?? [];
  return { result, box, commands: commands.filter((c) => c.op !== 'endTag') };
};
const content = (box: LayoutBox | undefined) => box?.content as { picture: object; shown: object };

describe('image', () => {
  test('stands in flow at its own size, centred, and is never enlarged', async () => {
    const { box, commands } = await lay([image('small')]);
    expect(box?.height).toBe(60);
    // The page has margins of 10 and 200 pt for content.
    expect(commands).toEqual([
      { op: 'image', assetId: 'small', x: 50, y: 10, width: 120, height: 60 },
    ]);
    const right = await lay([image('small', { align: { x: 'end', y: 'start' } })]);
    expect(right.commands[0]).toMatchObject({ x: 90 });
  });

  test('is made smaller to fit the width of the page, or its height', async () => {
    const wide = await lay([image('wide')]);
    expect(wide.commands[0]).toMatchObject({ width: 200, height: 100 });
    const tall = await lay([image('tall')]);
    expect(tall.commands[0]).toMatchObject({ height: 300, width: 6 });
    expect(tall.result.pages).toHaveLength(1);
  });

  test('takes the width asked for in the flow, larger or smaller, within the column (adr/0153)', async () => {
    const larger = await lay([image('small', { width: 180 })]);
    expect(larger.commands[0]).toMatchObject({ x: 20, width: 180, height: 90 });
    const smaller = await lay([image('wide', { width: 50 })]);
    expect(smaller.commands[0]).toMatchObject({ width: 50, height: 25 });
    const capped = await lay([image('small', { width: 500 })]);
    expect(capped.commands[0]).toMatchObject({ width: 200, height: 100 });
    // A frame decides the size: the width is not used there.
    const framed = await lay([canvas(image('small', { width: 30 }), 120, 60)]);
    expect(framed.commands[0]).toMatchObject({ width: 120, height: 60 });
  });

  test('fits a frame as asked', () => {
    const natural = { width: 120, height: 60 };
    const frame = { width: 100, height: 100 };
    const centre = { x: 'center', y: 'center' } as const;
    expect(inFrame(natural, frame, 'contain', centre)).toEqual({
      x: 0,
      y: 25,
      width: 100,
      height: 50,
    });
    expect(inFrame(natural, frame, 'cover', centre)).toEqual({
      x: -50,
      y: 0,
      width: 200,
      height: 100,
    });
    expect(inFrame(natural, frame, 'stretch', centre)).toEqual({ x: 0, y: 0, ...frame });
    expect(inFrame(natural, frame, 'none', { x: 'start', y: 'end' })).toEqual({
      x: 0,
      y: 40,
      ...natural,
    });
    // Enlarged where a frame asks for it.
    expect(inFrame(natural, { width: 240, height: 240 }, 'contain', centre).width).toBe(240);
    expect(inFlow(natural, 0, 100, centre)).toMatchObject({ width: 0, height: 0 });
  });

  test('is cut off at its frame, and only then', async () => {
    const covered = await lay([canvas(image('small', { fit: 'cover' }), 100, 100)]);
    expect(covered.commands.map((c) => c.op)).toEqual(['save', 'clip', 'image', 'restore']);
    expect(content(covered.box?.children[0]).shown).toEqual({
      x: 0,
      y: 0,
      width: 100,
      height: 100,
    });
    const held = await lay([canvas(image('small'), 100, 100)]);
    expect(held.commands.map((c) => c.op)).toEqual(['image']);
  });

  test('rounds its corners and sets its opacity within a state of its own', async () => {
    const { commands } = await lay([image('small', { cornerRadius: 8, opacity: 0.5 })]);
    expect(commands.map((c) => c.op)).toEqual(['save', 'clip', 'opacity', 'image', 'restore']);
    const [, clip] = commands as Extract<DisplayCommand, { op: 'clip' }>[];
    expect(clip?.path.segments[0]).toEqual(['M', 58, 10]);
    expect(rounded({ x: 0, y: 0, width: 10, height: 4 }, 50)[0]).toEqual(['M', 2, 0]);
  });

  test('draws nothing too small to write, and refuses what is too large or has no room', async () => {
    const harfbuzz = Bun.resolveSync('harfbuzzjs', import.meta.dir);
    const subsetter = await Bun.file(new URL('harfbuzz-subset.wasm', `file://${harfbuzz}`)).bytes();
    const options = { plugins: builtinPlugins, resources, subsetter };
    // 40 by 2000 pixels in a frame of half a point: far narrower than the file can say.
    const sliver = canvas(image('tall'), 200, 0.001);
    await expect(generatePdf(template([sliver]), {}, options)).resolves.toBeDefined();
    const huge = canvas(image('tall', { fit: 'cover' }), 100_000, 10);
    await expect(lay([huge])).rejects.toThrow('far larger than any page');
    const spaced = build.template([build.section([image('small', { style: 'apart' })])], {
      fonts: [{ id: 'body', family: 'None', source: 'builtin' }],
      styles: { apart: { spaceBefore: 900 } },
    });
    await expect(layoutDocument(spaced, {}, options)).rejects.toThrow('no room on a page');
  });

  test('shows what the data names for each item, and refuses what is not built', async () => {
    const bound = {
      id: 'b',
      t: 'image',
      source: { kind: 'binding', path: 'photo' },
    } as never as Block;
    const rows = { id: 'r', t: 'repeat', binding: 'rows', children: [bound] } as never as Block;
    const data = { rows: [{ photo: 'asset:wide' }, { photo: 'asset:small' }] };
    const { result } = await lay([rows], data);
    expect(result.images.map((file) => file.id)).toEqual(['wide', 'small']);
    for (const extra of [{ maxDpi: 150 }, { adjust: { greyscale: true } }]) {
      await expect(lay([image('small', extra)])).rejects.toThrow('cannot render this yet');
    }
  });

  test('is held once however many of 50 pages show it', async () => {
    const body = Array.from(
      { length: 50 },
      (_, i) =>
        ({ ...(image('small', {}, `p${i}`) as object), breakBefore: 'page' }) as never as Block,
    );
    const harfbuzz = Bun.resolveSync('harfbuzzjs', import.meta.dir);
    const subsetter = await Bun.file(new URL('harfbuzz-subset.wasm', `file://${harfbuzz}`)).bytes();
    const options = { plugins: builtinPlugins, resources, subsetter };
    const pdf = new TextDecoder('latin1').decode(await generatePdf(template(body), {}, options));
    expect(pdf.match(/\/Type \/Page /g)).toHaveLength(50);
    expect(pdf.match(/\/Subtype \/Image/g)).toHaveLength(1);
  });

  test('takes a share of an auto column, but not less than a little', async () => {
    const row = {
      id: 'w',
      t: 'row',
      widths: ['auto', 'auto'],
      children: [image('wide'), image('small', {}, 'j')],
    } as never as Block;
    const { box } = await lay([row]);
    const [first, second] = box?.children ?? [];
    expect(first?.width).toBeGreaterThan(second?.width ?? 0);
    expect(second?.width).toBeGreaterThanOrEqual(36);
  });

  test('is written to the PDF with its description, and as nothing without one', async () => {
    const harfbuzz = Bun.resolveSync('harfbuzzjs', import.meta.dir);
    const subsetter = await Bun.file(new URL('harfbuzz-subset.wasm', `file://${harfbuzz}`)).bytes();
    const options = { plugins: builtinPlugins, resources, subsetter };
    const body = [image('small', { alt: 'Logo' }, 'a'), image('small', {}, 'b')];
    const pdf = new TextDecoder('latin1').decode(await generatePdf(template(body), {}, options));
    // The one with a description is a figure, and the other an artifact, which makes no element.
    // (Page content is compressed, so the marks themselves are not looked for here.)
    expect(pdf.match(/\/S \/Figure/g)).toHaveLength(1);
    expect(pdf).toContain('/Alt <FEFF004C006F0067006F>');
  });

  test('a picture with no description is a warning in the report, and a described one is not', async () => {
    const withoutText = await layoutDocument(
      template([image('small')]),
      {},
      { plugins: builtinPlugins, resources },
    );
    expect(withoutText.report.warnings.map((w) => [w.code, w.path])).toEqual([
      ['lint.image_alt', 'sections[0].body[0]'],
    ]);
    const described = await layoutDocument(
      template([image('small', { alt: 'A grey box' })]),
      {},
      { plugins: builtinPlugins, resources },
    );
    expect(described.report.warnings).toEqual([]);
  });
});

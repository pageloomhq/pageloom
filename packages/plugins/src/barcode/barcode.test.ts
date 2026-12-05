import { beforeAll, describe, expect, test } from 'bun:test';
import type { Block } from '@pageloom/core';
import type { DisplayCommand } from '@pageloom/display-list';
import type { LayoutBox } from '@pageloom/engine';
import fc from 'fast-check';
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader';
import { render } from '../testing';

const wasm = Bun.resolveSync('zxing-wasm/reader/zxing_reader.wasm', import.meta.dir);

beforeAll(async () => {
  // From the installed file: it would otherwise be fetched from the network.
  const wasmBinary = await Bun.file(wasm).arrayBuffer();
  await prepareZXingModule({ overrides: { wasmBinary }, fireImmediately: true });
});

const barcode = (symbology: string | undefined, value: unknown, id = 'b') =>
  ({ id, t: 'barcode', value, ...(symbology && { symbology }) }) as never as Block;

type Path = Extract<DisplayCommand, { op: 'path' }>;

const drawn = async (block: Block, data = {}) => {
  const result = await render([block], data);
  const [path] = (result.displayLists[0]?.commands ?? []).filter((c): c is Path => c.op === 'path');
  return { box: result.pages[0]?.content[0]?.box, path: path as Path };
};

/** What a reader finds in the rectangles of a path, drawn at `scale` pixels per point. */
async function read({ path }: Path, scale = 4) {
  const [width, height] = [220 * scale, 620 * scale];
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  for (let i = 0; i < path.segments.length; i += 5) {
    const [, left, top] = path.segments[i] as ['M', number, number];
    const [, right, bottom] = path.segments[i + 2] as ['L', number, number];
    for (let y = Math.round(top * scale); y < Math.round(bottom * scale); y++) {
      for (let x = Math.round(left * scale); x < Math.round(right * scale); x++) {
        data.set([0, 0, 0, 255], (y * width + x) * 4);
      }
    }
  }
  const [found] = await readBarcodes({ data, width, height } as never, {});
  const bytes = found && new TextDecoder().decode(found.bytes);
  return found && { format: found.format, text: found.text, marked: found.hasECI, bytes };
}

/** What a reader finds, and whether the symbol says its character set. */
async function readMark(path: Path) {
  const found = await read(path);
  return found && { text: found.text, marked: found.marked };
}

const KINDS = [
  ['datamatrix', 'DataMatrix'],
  ['pdf417', 'PDF417'],
  ['aztec', 'Aztec'],
] as const;

describe('barcode', () => {
  test('holds the text it was given in each kind, whatever its script', async () => {
    for (const [symbology, format] of KINDS) {
      for (const value of ['HELLO 123', 'नमस्ते ₹ شكرا é 😀', 'a^b ^FNC1^065 \\ ()']) {
        const { path } = await drawn(barcode(symbology, value));
        expect(await read(path)).toMatchObject({ format, text: value });
      }
    }
  });

  test('reads any text of the data', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom(...KINDS),
        fc.string({ minLength: 1, maxLength: 80, unit: 'grapheme-ascii' }),
        async ([symbology], v) => {
          const { path } = await drawn(barcode(symbology, { binding: 'v' }), { v });
          expect((await read(path))?.text).toBe(v);
        },
      ),
      { seed: 16, numRuns: 30 },
    );
  }, 30_000);

  test('holds GS1 element strings, and refuses what is not one', async () => {
    const value = '(01)09521234543213(10)AB12';
    const { path } = await drawn(barcode('gs1datamatrix', value));
    expect(await read(path)).toMatchObject({ format: 'DataMatrix', text: value });
    for (const bad of ['plain', '(01)09521234543210']) {
      const failure = render([barcode('gs1datamatrix', bad)]);
      await expect(failure).rejects.toThrow('GS1 element string');
      await expect(failure).rejects.not.toThrow(bad);
    }
  });

  test('leaves the quiet zone of its kind', async () => {
    for (const [symbology, quiet] of [
      ['datamatrix', 1],
      ['pdf417', 2],
      ['aztec', 0],
    ] as const) {
      const { path } = await drawn(barcode(symbology, 'abc'));
      // The page has margins of 10; a module is 1.5 pt.
      expect(Math.min(...path.path.segments.map((s) => (s[1] as number) ?? 1e9))).toBeCloseTo(
        10 + quiet * 1.5,
        6,
      );
    }
  });

  test('draws each row of a PDF417 three modules high', async () => {
    const { box, path } = await drawn(barcode('pdf417', 'abc'));
    const [, , top] = path.path.segments[0] as ['M', number, number];
    const [, , bottom] = path.path.segments[2] as ['L', number, number];
    // Narrower than the page, so a module is 1.5 pt: 103 across and 7 rows, with 2 around them.
    expect(bottom - top).toBeCloseTo(3 * 1.5, 6);
    expect(box?.height).toBeCloseTo((7 * 3 + 4) * 1.5, 6);
  });

  test('refuses a kind it does not know, and values too long for theirs', async () => {
    for (const symbology of [undefined, 'maxicode', 'constructor']) {
      await expect(render([barcode(symbology, 'abc')])).rejects.toMatchObject({
        errors: [expect.objectContaining({ path: 'b.symbology' })],
      });
    }
    // Each beyond what the encoder takes, in the several ways it says so.
    for (const [symbology, length] of [
      ['datamatrix', 2600],
      ['datamatrix', 4000],
      ['pdf417', 2400],
      ['pdf417', 4000],
      ['aztec', 1001],
    ] as const) {
      const failure = render([barcode(symbology, 'a'.repeat(length))]);
      await expect(failure).rejects.toThrow('too long');
    }
    for (const [symbology] of KINDS) {
      await expect(render([barcode(symbology, '')])).rejects.toThrow('empty');
    }
  });

  test('keeps apart the same value in two kinds', async () => {
    const result = await render([barcode('datamatrix', 'x', 'a'), barcode('aztec', 'x', 'c')]);
    const [a, c] =
      result.pages[0]?.content.map(
        (found) => (found.box.content as { modules: unknown }).modules,
      ) ?? [];
    expect(a).not.toEqual(c);
  });

  test('marks text beyond ASCII as UTF-8, and keeps every ^ of it', async () => {
    const value = 'é a^b ^FNC1 ^094 ^^ ^ECI000009 ^';
    for (const [symbology] of KINDS) {
      const { path } = await drawn(barcode(symbology, value));
      expect(await readMark(path)).toEqual({ text: value, marked: true });
      const plain = await drawn(barcode(symbology, 'a^b ^^'));
      expect(await readMark(plain.path)).toEqual({ text: 'a^b ^^', marked: false });
    }
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom(...KINDS),
        fc.array(fc.constantFrom('^', 'é', '0', '9', 'E', 'C', 'I', 'F', ' ', '\\'), {
          minLength: 1,
          maxLength: 24,
        }),
        async ([symbology], parts) => {
          const v = `é${parts.join('')}`;
          const { path } = await drawn(barcode(symbology, { binding: 'v' }), { v });
          expect((await read(path))?.text).toBe(v);
        },
      ),
      { seed: 17, numRuns: 40 },
    );
    // Each reading draws and searches an image, which is slow beside the other tests.
  }, 30_000);

  test('limits Aztec by the bytes of its value', async () => {
    await expect(render([barcode('aztec', 'न'.repeat(333))])).resolves.toBeDefined();
    await expect(render([barcode('aztec', 'न'.repeat(334))])).rejects.toThrow('1000 bytes');
  });

  test('says that a GS1 field is wrong, and refuses what would be cut off', async () => {
    const product = '(01)09521234543213';
    for (const [value, said] of [
      [`${product} `, 'GS1 element string'],
      [`${product}(10)${'A'.repeat(21)}`, 'GS1 element string'],
      [`${product}(10)AB(`, 'middle of a field'],
      [`${product}(`, 'middle of a field'],
    ] as const) {
      await expect(render([barcode('gs1datamatrix', value)])).rejects.toThrow(said);
    }
  });

  const LINEAR = [
    ['ean13', '590123412345', 'EAN13', '5901234123457', '5901234123457'],
    ['ean8', '9638507', 'EAN8', '96385074', '96385074'],
    // A reader gives a UPC-A as the EAN-13 it is with a 0 before it.
    ['upca', '03600029145', 'EAN13', '0036000291452', '036000291452'],
    ['upce', '0123455', 'UPCE', undefined, '01234558'],
    ['itf14', '0001234560001', 'ITF', '00012345600012', '00012345600012'],
    ['code39', 'ABC-123 $/+%.', 'Code39', 'ABC-123 $/+%.', 'ABC-123 $/+%.'],
    ['code128', 'a^b ^FNC1 \\ 42', 'Code128', 'a^b ^FNC1 \\ 42', 'a^b ^FNC1 \\ 42'],
    ['nw7', 'A1234B', 'Codabar', 'A1234B', 'A1234B'],
  ] as const;
  const printed = (box: LayoutBox | undefined) =>
    box?.children[0]?.lines?.flatMap((line) => line.runs.map((run) => run.text)).join('');

  test('holds its value in bars, with the value and any check digit printed under them', async () => {
    for (const [symbology, value, format, text, shown] of LINEAR) {
      const { box, path } = await drawn(barcode(symbology, value));
      const found = await read(path);
      expect(found?.format).toBe(format);
      if (text) expect(found?.text).toBe(text);
      expect(printed(box)).toBe(shown.replaceAll(' ', '\u00a0'));
      // Bars of 36 pt, and the line under them.
      const [, , top] = path.path.segments[0] as ['M', number, number];
      const [, , bottom] = path.path.segments[2] as ['L', number, number];
      expect(bottom - top).toBeCloseTo(36, 6);
      expect(box?.children[0]?.y).toBeCloseTo(36, 6);
      expect(box?.height).toBeCloseTo(36 + (box?.children[0]?.height ?? 0), 6);
    }
  });

  test('refuses what a linear code cannot hold, without repeating it', async () => {
    for (const [symbology, value, said] of [
      ['ean13', '5901234123450', 'check digit'],
      ['ean13', '12345', 'not as long'],
      ['code39', 'abc', 'cannot hold'],
      ['nw7', '1234', 'A, B, C or D'],
      ['code128', 'café', 'ASCII only'],
      ['code128', 'a'.repeat(3000), 'too long'],
      ['japanpost', 'abc', 'postal code'],
    ] as const) {
      const failure = render([barcode(symbology, value)]);
      await expect(failure).rejects.toThrow(said);
      await expect(failure).rejects.not.toThrow(value);
    }
    // 100 characters are over 1,100 modules, too fine for a page of 200 pt.
    await expect(render([barcode('code128', 'a'.repeat(100))])).rejects.toThrow('too small');
  });

  test('prints a control character as a space, and keeps it in the bars', async () => {
    const { box, path } = await drawn(barcode('code128', 'a\nb'));
    expect(printed(box)).toBe('a\u00a0b');
    expect((await read(path))?.bytes).toBe('a\nb');
  });

  test('fills a frame with its bars and the line under them', async () => {
    const canvas = {
      id: 'c',
      t: 'canvas',
      height: 100,
      children: [{ frame: { x: 0, y: 0, w: 190, h: 60 }, block: barcode('ean13', '590123412345') }],
    } as never as Block;
    const result = await render([canvas]);
    const [held] = result.pages[0]?.content[0]?.box.children ?? [];
    expect(held?.height).toBe(60);
    // 95 modules and 11 on each side.
    expect(held?.content).toMatchObject({ module: 190 / 117, top: 0 });
    expect((held?.children[0]?.y ?? 0) + (held?.children[0]?.height ?? 0)).toBeCloseTo(60, 6);
    const flat = {
      ...canvas,
      children: [{ frame: { x: 0, y: 0, w: 190, h: 15 }, block: barcode('ean13', '590123412345') }],
    };
    await expect(render([flat as never as Block])).rejects.toThrow('too small');
  });

  const inCanvas = (block: Block, w: number, h: number) =>
    ({
      id: 'c',
      t: 'canvas',
      height: 200,
      children: [{ frame: { x: 0, y: 0, w, h }, block }],
    }) as never as Block;

  test('takes only digits where the encoder would read a space as something else', async () => {
    for (const [symbology, value] of [
      ['ean13', '590123412345 12'],
      ['upca', '03600029145 12345'],
      ['upce', '0123455 12'],
      ['itf14', ' 0001234560001'],
    ] as const) {
      await expect(render([barcode(symbology, value)])).rejects.toThrow('digits only');
    }
  });

  test('prints every space, and left to right whatever the style', async () => {
    const styles = { rtl: { direction: 'rtl' as const } };
    for (const value of ['ABC-123.', '  A    B  ', '-12 (34)']) {
      const block = { ...(barcode('code128', value) as object), style: 'rtl' } as never as Block;
      const result = await render([block], {}, 600, {}, undefined, undefined, styles);
      const box = result.pages[0]?.content[0]?.box;
      expect(printed(box)).toBe(value.replaceAll(' ', '\u00a0'));
      expect(box?.children[0]?.lines).toHaveLength(1);
    }
  });

  test('makes the text smaller to stand on one line under the bars, down to 5 pt', async () => {
    const digits = '12345678 '.repeat(4).trim();
    for (const block of [
      barcode('code128', '1'.repeat(40)),
      barcode('code128', digits),
      inCanvas(barcode('code128', '1'.repeat(20)), 100, 60),
      inCanvas(barcode('ean13', '590123412345'), 70, 60),
    ]) {
      const { box } = await drawn(block);
      const held = box?.type === 'canvas' ? box.children[0] : box;
      const [line, second] = held?.children[0]?.lines ?? [];
      expect(second).toBeUndefined();
      expect(line?.runs[0]?.size).toBeGreaterThanOrEqual(5);
    }
    // Only spacing the bars cannot make up for asks for less than 5 pt.
    const spaced = { ...(barcode('ean13', '590123412345') as object), style: 'wide' };
    const styles = { wide: { letterSpacing: 30 } };
    const failure = render([spaced as never], {}, 600, {}, undefined, undefined, styles);
    await expect(failure).rejects.toThrow('text under the bars');
  });

  const barsOf = async (value: string, wrap = (block: Block) => block) => {
    const result = await render([wrap(barcode('japanpost', value))]);
    const [path] = (result.displayLists[0]?.commands ?? []).filter(
      (c): c is Path => c.op === 'path',
    );
    const top = result.pages[0]?.content[0]?.box;
    const bars = [];
    const segments = (path as Path).path.segments;
    for (let i = 0; i < segments.length; i += 5) {
      const [, x, y] = segments[i] as ['M', number, number];
      const [, right, bottom] = segments[i + 2] as ['L', number, number];
      bars.push({ x, y, width: right - x, height: bottom - y });
    }
    return { bars, box: top };
  };
  const MM = 72 / 25.4;

  test("draws Japan Post's four bars to its measures, with 2 mm clear around them", async () => {
    const { bars, box } = await barsOf('100-00131-3-2-503');
    expect(box?.children).toEqual([]);
    expect(bars).toHaveLength(67);
    // The page is narrower than the code at its usual size, so it is made smaller, but not below
    // the 8 point size.
    const { module } = (box as NonNullable<typeof box>).content as { module: number };
    expect(module).toBeLessThan(1);
    expect(module).toBeGreaterThanOrEqual(0.8);
    const unit = 1.2 * MM * module;
    // Which way each reaches: full, up, down or neither, from the middle of the code.
    const full = bars[0] as (typeof bars)[number];
    const state = ({ y, height }: (typeof bars)[number]) =>
      `${Math.round((y - full.y) / unit)}${Math.round(height / unit)}`;
    expect(new Set(bars.map(state))).toEqual(new Set(['03', '02', '12', '11']));
    // The start code: a full bar, then one that reaches down only.
    expect(bars.slice(0, 2).map(state)).toEqual(['03', '12']);
    for (const [i, bar] of bars.entries()) {
      expect(bar.width).toBeCloseTo(unit / 2, 6);
      expect(bar.x - full.x).toBeCloseTo(i * unit, 6);
    }
    expect(full.height).toBeCloseTo(3 * unit, 6);
    // The page has margins of 10 pt, and at least 2 mm are left clear above the bars.
    expect(full.y - 10).toBeCloseTo(2.5 * MM * module, 6);
    expect(full.y - 10).toBeGreaterThanOrEqual(2 * MM - 1e-9);
  });

  test('leaves out of a Japan Post code the hyphens its manual leaves out', async () => {
    const plain = (await barsOf('10000131-3-2-503')).bars;
    for (const value of ['100-0013-1-3-2-503', '1000013-1-3-2-503', '100-00131-3-2-503']) {
      expect((await barsOf(value)).bars).toEqual(plain);
    }
    expect((await barsOf('1000013132503')).bars).not.toEqual(plain);
    for (const bad of ['1', 'ABCDEFG', '-------', '123-456', '100-0013a']) {
      await expect(render([barcode('japanpost', bad)])).rejects.toThrow('postal code');
    }
  });

  test('keeps Japan Post within the sizes it allows', async () => {
    const large = await barsOf('1000013', (block) => inCanvas(block, 200, 190));
    // The page is narrower than the largest size allows, so the width decides.
    expect(large.bars[0]?.width).toBeLessThanOrEqual(0.6 * MM * 1.15 + 1e-9);
    await expect(render([inCanvas(barcode('japanpost', '1000013'), 150, 60)])).rejects.toThrow(
      'too small',
    );
  });
});

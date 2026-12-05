import { beforeAll, describe, expect, test } from 'bun:test';
import type { Block } from '@pageloom/core';
import type { DisplayCommand } from '@pageloom/display-list';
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
  return found && { format: found.format, text: found.text, marked: found.hasECI };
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
    for (const symbology of [undefined, 'ean13', 'constructor']) {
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
});

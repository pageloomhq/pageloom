import { beforeAll, describe, expect, test } from 'bun:test';
import { type Block, build } from '@pageloom/core';
import type { DisplayCommand, DisplayList } from '@pageloom/display-list';
import fc from 'fast-check';
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader';
import { toModules } from '../shared/symbol';
import { render } from '../testing';

const wasm = Bun.resolveSync('zxing-wasm/reader/zxing_reader.wasm', import.meta.dir);

beforeAll(async () => {
  // From the installed file: it would otherwise be fetched from the network.
  const wasmBinary = await Bun.file(wasm).arrayBuffer();
  await prepareZXingModule({ overrides: { wasmBinary }, fireImmediately: true });
});

const qr = (value: unknown, extra: object = {}, id = 'q') =>
  ({ id, t: 'qr', value, ...extra }) as never as Block;
const canvas = (block: Block, w: number, h: number) =>
  ({
    id: 'c',
    t: 'canvas',
    height: 300,
    children: [{ frame: { x: 0, y: 0, w, h }, block }],
  }) as never as Block;

type Path = Extract<DisplayCommand, { op: 'path' }>;
const paths = (list?: DisplayList) =>
  (list?.commands ?? []).filter((c): c is Path => c.op === 'path');

/** The text a reader finds in the rectangles of a path, drawn at `scale` pixels per point. */
async function read({ path }: Path, scale = 4) {
  const [width, height] = [220 * scale, 320 * scale];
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
  const [found] = await readBarcodes({ data, width, height } as never, { formats: ['QRCode'] });
  return found?.text;
}

const first = async (body: Block[], data = {}) => {
  const result = await render(body, data);
  return { result, box: result.pages[0]?.content[0]?.box, path: paths(result.displayLists[0])[0] };
};

describe('qr', () => {
  test('holds the text it was given, whatever its script, at both sizes', async () => {
    for (const value of [
      'https://example.com/i/2041',
      'नमस्ते ₹ شكرا 日本 é 😀',
      'a^b ^FNC1^065 \\ ()\nsecond line',
    ]) {
      const { path } = await first([qr(value)]);
      expect(await read(path as Path, 4)).toBe(value);
      expect(await read(path as Path, 2)).toBe(value);
    }
  });

  test('reads any text of the data', async () => {
    await fc.assert(
      fc.asyncProperty(fc.string({ minLength: 1, maxLength: 120, unit: 'grapheme' }), async (v) => {
        const { path } = await first([qr({ binding: 'v' })], { v });
        expect(await read(path as Path)).toBe(v);
      }),
      { seed: 16, numRuns: 25 },
    );
  });

  test('stands at its usual size, with its quiet zone, and shrinks to a narrow page', async () => {
    const { box, path } = await first([qr('abc')]);
    // 21 modules and 4 of quiet zone on each side, 1.5 pt each; the page has margins of 10.
    expect(box?.height).toBeCloseTo(29 * 1.5, 6);
    expect(path?.path.segments[0]).toEqual(['M', 16, 16]);
    const long = await first([qr('a'.repeat(1500))]);
    expect(long.box?.height).toBeCloseTo(200, 6);
  });

  test('fills a frame as a square, in the middle', async () => {
    const { box } = await first([canvas(qr('abc'), 100, 58)]);
    const [held] = box?.children ?? [];
    expect(held?.height).toBe(58);
    expect(held?.content).toMatchObject({ module: 2, left: 29, top: 8 });
  });

  test('takes the colour and spacing of its style', async () => {
    const styles = { blue: { color: '#1f4e8c', spaceBefore: 10, spaceAfter: 2 } };
    const body = [qr('abc', { style: 'blue' })];
    const result = await render(body, {}, 600, {}, undefined, undefined, styles);
    const box = result.pages[0]?.content[0]?.box;
    const [path] = paths(result.displayLists[0]);
    expect(box?.height).toBeCloseTo(29 * 1.5 + 12, 6);
    expect(path?.fill).toEqual({ kind: 'solid', color: [31 / 255, 78 / 255, 140 / 255] });
  });

  test('refuses what it cannot show, without repeating the value', async () => {
    const secret = 'S'.repeat(5000);
    const cases: [Block, object, string][] = [
      [qr(''), {}, 'empty'],
      [qr({ binding: 'v' }), { v: 'x'.repeat(8000) }, 'too long'],
      [qr({ binding: 'v' }), { v: secret }, 'too long'],
      [canvas(qr('abc'), 10, 10), {}, 'too small'],
    ];
    for (const [block, data, said] of cases) {
      const failure = render([block], data as never);
      await expect(failure).rejects.toThrow(said);
      await expect(failure).rejects.not.toThrow('SSSS');
    }
    await expect(render([qr('a', { symbology: 'x' })])).rejects.toMatchObject({
      errors: [expect.objectContaining({ path: 'q.symbology' })],
    });
  });

  test('counts every code before it encodes any', async () => {
    const repeated = (value: string, rows: number) =>
      render([{ id: 'r', t: 'repeat', binding: 'rows', children: [qr(value)] } as never as Block], {
        rows: Array.from({ length: rows }, () => ({})),
      });
    const started = performance.now();
    await expect(repeated('a', 10_001)).rejects.toThrow('more codes');
    await expect(repeated('a'.repeat(2000), 251)).rejects.toThrow('more codes');
    expect(performance.now() - started).toBeLessThan(10_000);
  }, 30_000);

  test('is encoded once for each value, and repeats in a header on every page', async () => {
    const header = { default: [qr({ binding: 'v' })] };
    const body = Array.from(
      { length: 3 },
      (_, i) =>
        ({ ...build.paragraph('x', { id: `p${i}` }), breakBefore: 'page' }) as never as Block,
    );
    const result = await render(body, { v: 'same' }, 600, { header } as never);
    const contents = result.pages.map((page) => page.header?.children[0]?.content);
    expect(contents).toHaveLength(3);
    const modules = contents.map((content) => (content as { modules: unknown }).modules);
    expect(new Set(modules).size).toBe(1);
  });

  test('turns a matrix into runs along its rows', () => {
    expect(toModules([1, 1, 0, 1, 0, 0, 1, 1], 4, 2).runs).toEqual([0, 0, 2, 3, 0, 1, 2, 1, 2]);
  });
});

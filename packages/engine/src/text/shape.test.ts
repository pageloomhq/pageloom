import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { loadFont, shapeRun } from './shape';

const file = join(import.meta.dir, '../../../../assets/fonts/NotoSans-Regular.ttf');
const data = await Bun.file(file).bytes();
const run = { start: 0, end: 3, level: 0, script: 'Latn', fontId: 'f' };
const black = { kind: 'solid' as const, color: [0, 0, 0] as [number, number, number] };

test('reads the number of glyphs', () => {
  expect(loadFont({ id: 'f', data }).glyphCount).toBe(3884);
});

test('reads the first font of a collection', () => {
  // A collection of this one font: a header, then the file with its table offsets moved along.
  const header = 16;
  const collection = new Uint8Array(header + data.length);
  collection.set(data, header);
  const view = new DataView(collection.buffer);
  collection.set(new TextEncoder().encode('ttcf'));
  view.setUint32(4, 0x00010000);
  view.setUint32(8, 1);
  view.setUint32(12, header);
  for (let i = 0; i < view.getUint16(header + 4); i++) {
    const offset = header + 12 + i * 16 + 8;
    view.setUint32(offset, view.getUint32(offset) + header);
  }
  expect(loadFont({ id: 'f', data: collection }).glyphCount).toBe(3884);
});

test('rejects a file cut short before its glyph count', () => {
  expect(() => loadFont({ id: 'f', data: data.slice(0, 100) })).toThrow('not a font file');
});

test('rejects a glyph count table that is too short or outside the file', () => {
  for (const [field, value] of [
    [12, 5],
    [8, data.length - 2],
    [8, 0xffffffff],
  ] as const) {
    const bad = data.slice();
    const view = new DataView(bad.buffer);
    for (let record = 12; record < 12 + view.getUint16(4) * 16; record += 16) {
      if (view.getUint32(record) === 0x6d617870) view.setUint32(record + field, value);
    }
    expect(() => loadFont({ id: 'f', data: bad })).toThrow('not a font file');
  }
});

test('frees the memory of fonts that are no longer used', async () => {
  const collect = async () => {
    for (let i = 0; i < 3; i++) {
      Bun.gc(true);
      // HarfBuzz objects are freed by finalizers, which need a turn of the event loop.
      await Bun.sleep(2);
    }
  };
  const load = async (times: number) => {
    for (let i = 1; i <= times; i++) {
      const font = loadFont({ id: 'f', data });
      shapeRun('abc', run, font, { size: 10, x: 0, y: 0, color: black });
      if (i % 10 === 0) await collect();
    }
    await collect();
    return process.memoryUsage().rss;
  };
  const before = await load(100);
  // Keeping each file would add about 180 MB.
  expect((await load(300)) - before).toBeLessThan(90_000_000);
}, 60_000);

import { describe, expect, test } from 'bun:test';
import { PdfError } from '../error';
import { embeddingPermission, permissionOf } from './permission';

const allowed = { allowed: true, previewOnly: false, subset: true };
const refused = { ...allowed, allowed: false };

test.each([
  [0x0000, allowed],
  [0x0008, allowed],
  [0x0004, { ...allowed, previewOnly: true }],
  [0x0002, refused],
  [0x0100, { ...allowed, subset: false }],
  [0x0200, refused],
  [0x0208, refused],
  [0x0104, { allowed: true, previewOnly: true, subset: false }],
  // Several usage flags, as old fonts set them: the one that allows most.
  [0x000a, allowed],
  [0x000c, allowed],
  [0x0006, { ...allowed, previewOnly: true }],
  // Reserved bits say nothing.
  [0x0001, allowed],
  [0x0010, allowed],
])('flags %i', (flags, expected) => {
  expect(permissionOf(flags)).toEqual(expected);
});

describe('embeddingPermission', () => {
  const path = `${import.meta.dir}/../../../../assets/fonts/NotoSans-Regular.ttf`;

  test('reads the flags of a font', async () => {
    expect(embeddingPermission(await Bun.file(path).bytes())).toEqual(allowed);
  });

  test('allows a font that says nothing', () => {
    // A table directory without tables.
    const data = new Uint8Array(12);
    new DataView(data.buffer).setUint32(0, 0x00010000);
    expect(embeddingPermission(data)).toEqual(allowed);
  });

  test('rejects a collection, whose tables are elsewhere', async () => {
    const data = await Bun.file(path).bytes();
    data.set(new TextEncoder().encode('ttcf'));
    expect(() => embeddingPermission(data)).toThrow('single font');
  });

  test('reports a permission table too short for its flags', async () => {
    const data = await Bun.file(path).bytes();
    const view = new DataView(data.buffer);
    for (let record = 12; record < 12 + view.getUint16(4) * 16; record += 16) {
      if (view.getUint32(record) === 0x4f532f32) view.setUint32(record + 12, 9);
    }
    expect(() => embeddingPermission(data)).toThrow('damaged');
  });

  test('reports a damaged file', async () => {
    const data = await Bun.file(path).bytes();
    for (const bad of [new Uint8Array(3), data.slice(0, 200)]) {
      expect(() => embeddingPermission(bad)).toThrow(PdfError);
    }
  });
});

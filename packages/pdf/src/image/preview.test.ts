import { expect, test } from 'bun:test';
import { chunk, JPEG, png } from './fixtures';
import { imageInfo } from './info';
import { forPreview } from './preview';

// An APP1 segment of EXIF data that says to turn the picture a quarter.
const TURNED = [
  ...[0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0],
  ...[0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0],
];

test('a preview decodes a JPEG without what would turn it', () => {
  const turned = Uint8Array.from([...JPEG.subarray(0, 2), ...TURNED, ...JPEG.subarray(2)]);
  expect(imageInfo(turned)).toEqual(imageInfo(JPEG));
  expect(forPreview(turned)).toEqual(JPEG);
  expect(forPreview(JPEG)).toBe(JPEG);
});

test('a preview decodes a PNG without its EXIF chunk', () => {
  const plain = png({ width: 1, height: 1, raw: [0, 1, 2, 3] });
  const turned = Uint8Array.from([
    ...plain.subarray(0, 33),
    ...chunk('eXIf', TURNED.slice(10)),
    ...plain.subarray(33),
  ]);
  expect(forPreview(turned)).toEqual(plain);
  expect(forPreview(plain)).toBe(plain);
});

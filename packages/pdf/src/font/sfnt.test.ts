import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { fontFace } from './sfnt';

const assets = join(import.meta.dir, '../../../../assets/fonts');

describe('fontFace', () => {
  test('reads the family, weight and style a font file names', async () => {
    const bold = await Bun.file(join(assets, 'NotoSans-Bold.ttf')).bytes();
    expect(fontFace(bold)).toEqual({ family: 'Noto Sans', weight: 700, style: 'normal' });
    const math = await Bun.file(join(assets, 'NotoSansMath-Regular.ttf')).bytes();
    expect(fontFace(math)?.family).toBe('Noto Sans Math');
  });

  test('a file too short to say is undefined, not an error', () => {
    expect(fontFace(new Uint8Array([0, 1, 0, 0]))).toBeUndefined();
    expect(fontFace(new Uint8Array(0))).toBeUndefined();
  });
});

// Highlights: strokes as tall as the text, under it (adr/0089).
import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import type { Paint } from '@pageloom/display-list';
import type { ResolvedStyle } from '../contracts/text';
import { createTextService } from './service';
import { loadFont } from './shape';

const assets = join(import.meta.dir, '../../../../assets/fonts');
const latin = await loadFont({
  id: 'latin',
  data: await Bun.file(join(assets, 'NotoSans-Regular.ttf')).bytes(),
});
const service = createTextService(() => [latin]);
const base: ResolvedStyle = {
  font: 'latin',
  weight: 400,
  italic: false,
  size: 10,
  color: { kind: 'solid', color: [0, 0, 0] },
  lineHeight: 1,
  letterSpacing: 0,
  align: 'start',
  direction: 'ltr',
};
const yellow: Paint = { kind: 'solid', color: [1, 1, 0] };
type Part = [string, Partial<ResolvedStyle>?];
const line = (parts: Part[]) =>
  service.layout(
    { runs: parts.map(([text, change]) => ({ text, style: { ...base, ...change } })), style: base },
    1000,
  ).lines[0];

describe('highlight', () => {
  test('covers its text from ascent to descent, as one stroke over neighbouring parts', () => {
    const found = line([
      ['a '],
      ['bc', { highlight: yellow }],
      ['d', { highlight: yellow, underline: true }],
      [' e'],
    ]);
    const [mark] = found?.highlights ?? [];
    expect(found?.highlights).toHaveLength(1);
    const scale = 10 / latin.unitsPerEm;
    expect(mark?.stroke).toEqual({
      paint: yellow,
      width: (latin.ascender + latin.descender) * scale,
    });
    const top = (found?.baseline ?? 0) - latin.ascender * scale;
    expect(mark?.y).toBeCloseTo(top + (mark?.stroke.width ?? 0) / 2, 6);
    const [, bc, , e] = found?.runs ?? [];
    expect(mark?.x).toBeCloseTo(bc?.x[0] ?? 0, 6);
    expect((mark?.x ?? 0) + (mark?.length ?? 0)).toBeCloseTo(e?.x[0] ?? 0, 3);
  });

  test('leaves plain text without highlights', () => {
    expect(line([['plain']])?.highlights).toBeUndefined();
  });
});

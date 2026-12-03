// Superscript and subscript (adr/0031).
import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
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
type Part = [string, (Partial<ResolvedStyle> | undefined)?];
const content = (parts: Part[]) => ({
  runs: parts.map(([text, change]) => ({ text, style: { ...base, ...change } })),
  style: base,
});
const layout = (parts: Part[], width = 1000) => service.layout(content(parts), width);
const line = (parts: Part[]) =>
  layout(parts).lines[0] as ReturnType<typeof layout>['lines'][number];
const sup: Partial<ResolvedStyle> = { script: 'super' };
const sub: Partial<ResolvedStyle> = { script: 'sub' };

describe('superscript and subscript', () => {
  test('are smaller, raised and lowered from the baseline', () => {
    const { runs, baseline } = line([['x'], ['2', sup], ['y'], ['i', sub]]);
    const [x, two, y, i] = runs;
    expect(two?.size).toBeLessThan(10);
    expect(two?.size).toBeGreaterThan(5);
    expect(i?.size).toBe(two?.size);
    expect(x?.y[0]).toBeCloseTo(baseline, 4);
    expect(y?.y[0]).toBeCloseTo(baseline, 4);
    expect(two?.y[0]).toBeLessThan(baseline - 1);
    expect(i?.y[0]).toBeGreaterThan(baseline + 0.5);
  });

  test('take less room than the same text at full size', () => {
    const width = (change?: Partial<ResolvedStyle>) =>
      service.measure(content([['12345', change]])).max;
    expect(width(sup)).toBeLessThan(width());
  });

  test('keep the line as high as its text needs', () => {
    const plain = line([['x']]);
    for (const change of [sup, sub]) {
      const alone = line([['2', change]]);
      expect(alone.height).toBeGreaterThanOrEqual(plain.height);
      const beside = line([['x'], ['2', change]]);
      expect(beside.height).toBe(alone.height);
    }
  });

  test('stay inside their line', () => {
    for (const change of [sup, sub]) {
      const { runs, height } = line([['x'], ['Ág', change]]);
      const [, script] = runs;
      const y = script?.y[0] as number;
      const size = script?.size as number;
      expect(y - (latin.ascender / latin.unitsPerEm) * size).toBeGreaterThanOrEqual(-1e-4);
      expect(y + (latin.descender / latin.unitsPerEm) * size).toBeLessThanOrEqual(height + 1e-4);
    }
  });

  test('push later lines down by any room they add', () => {
    const { lines, height } = layout([['x'], ['2', sup], ['\ny']]);
    const [first, second] = lines;
    expect(second?.y).toBeCloseTo(first?.height as number, 6);
    expect(height).toBeCloseTo((first?.height ?? 0) + (second?.height ?? 0), 6);
  });

  test('underline stays one stroke at the usual depth', () => {
    const under = { underline: true };
    const plain = line([['xx', under]]).decorations?.[0];
    const strokes = line([
      ['x', under],
      ['2', { ...under, ...sup }],
      ['x', under],
    ]).decorations;
    expect(strokes).toHaveLength(1);
    expect(strokes?.[0]?.y).toBeCloseTo(
      (plain?.y ?? 0) + line([['x'], ['2', sup]]).baseline - line([['x']]).baseline,
      4,
    );
    expect(strokes?.[0]?.stroke.width).toBeCloseTo(plain?.stroke.width as number, 6);
  });

  test('a strike moves with its text', () => {
    const strike = { strike: true };
    const [low] = line([['x', strike]]).decorations ?? [];
    const found = line([
      ['x', strike],
      ['2', { ...strike, ...sup }],
    ]);
    const [first, raised] = found.decorations ?? [];
    expect(raised?.y).toBeLessThan(first?.y as number);
    expect(raised?.stroke.width).toBeLessThan(low?.stroke.width as number);
  });

  test('a hyphen after them is raised too', () => {
    const parts: Part[] = [['ordinary\u00adness', sup]];
    const width = service.measure(content([['ordinary-', sup]])).max + 0.5;
    const [first] = layout(parts, width).lines;
    expect(first?.runs.length).toBeGreaterThan(1);
    expect(new Set(first?.runs.flatMap((run) => [...run.y])).size).toBe(1);
  });

  test('limit letter spacing by the size they are drawn at', () => {
    const tight = { ...sup, letterSpacing: -2 };
    expect(() => layout([['iiii', { letterSpacing: -2 }]])).not.toThrow();
    expect(() => layout([['iiii', tight]])).toThrow('letter spacing');
  });

  test('shrink with underlines, never closing letters up too far', () => {
    const style = { ...sup, underline: true, letterSpacing: -0.5 };
    const parts: Part[] = [['x'], ['superscript', style]];
    const full = service.measure(content(parts)).max;
    const found = service.layout(content(parts), full * 0.6, { height: 100, minSize: 4 });
    expect(found.scale).toBeLessThan(1);
    expect(found.lines[0]?.decorations?.length).toBeGreaterThan(0);
  });
});

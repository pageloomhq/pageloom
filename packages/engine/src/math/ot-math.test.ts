import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { loadFont } from '../text/shape';
import { mathFont } from './font';
import { readMathTable } from './ot-math';

const fonts = join(import.meta.dir, '../../../../assets/fonts');
const noto = new Uint8Array(await Bun.file(join(fonts, 'NotoSansMath-Regular.ttf')).arrayBuffer());
const font = mathFont({ id: 'noto-math', data: noto }, loadFont({ id: 'noto-math', data: noto }));
if (!font) throw new Error('Noto Sans Math has no MATH table');

test('constants are read in font units', () => {
  const c = font.constants;
  expect(font.unitsPerEm).toBe(1000);
  expect(c.scriptPercentScaleDown).toBeGreaterThan(50);
  expect(c.scriptPercentScaleDown).toBeLessThan(90);
  expect(c.scriptScriptPercentScaleDown).toBeLessThan(c.scriptPercentScaleDown);
  expect(c.axisHeight).toBeGreaterThan(150);
  expect(c.axisHeight).toBeLessThan(350);
  expect(c.fractionRuleThickness).toBeGreaterThan(20);
  expect(c.fractionRuleThickness).toBe(c.radicalRuleThickness);
  expect(c.fractionNumeratorDisplayStyleShiftUp).toBeGreaterThan(c.fractionNumeratorShiftUp);
  expect(c.radicalDegreeBottomRaisePercent).toBeGreaterThan(0);
});

test('stretchy parentheses have growing variants and an assembly', () => {
  const paren = font.glyph(0x28) as number;
  const built = font.vertical(paren);
  expect(built?.variants.length).toBeGreaterThan(2);
  const sizes = built?.variants.map((v) => v.advance) ?? [];
  expect(sizes).toEqual([...sizes].sort((a, b) => a - b));
  expect(built?.assembly?.parts.some((part) => part.extender)).toBe(true);
  expect(font.minConnectorOverlap).toBeGreaterThan(0);
  // The radical and the summation sign stretch too.
  expect(font.vertical(font.glyph(0x221a) as number)?.variants.length).toBeGreaterThan(1);
  expect(font.vertical(font.glyph(0x2211) as number)?.variants.length).toBeGreaterThan(1);
});

test('italic letters have italic corrections; boxes come from the glyphs', () => {
  const f = font.glyph(0x1d453) as number; // mathematical italic f
  expect(f).toBeGreaterThan(0);
  expect(font.italicCorrection(f)).toBeGreaterThan(0);
  const x = font.box(font.glyph(0x78) as number);
  expect(x.advance).toBeGreaterThan(0);
  expect(x.ascent).toBeGreaterThan(300);
  expect(x.descent).toBeLessThan(20);
  const p = font.box(font.glyph(0x70) as number);
  expect(p.descent).toBeGreaterThan(100);
});

test('a font without MATH, or a damaged one, gives no table', () => {
  expect(readMathTable(new Uint8Array(20))).toBeUndefined();
  const damaged = noto.slice();
  // Point the constants past the end of the table.
  const view = new DataView(damaged.buffer);
  const tables = view.getUint16(4);
  for (let i = 0; i < tables; i++) {
    if (view.getUint32(12 + i * 16) === 0x4d415448) {
      const offset = view.getUint32(12 + i * 16 + 8);
      view.setUint16(offset + 4, 0xfff0);
    }
  }
  expect(readMathTable(damaged)).toBeUndefined();
});

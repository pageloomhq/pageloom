import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { parseLatex } from '@pageloom/core';
import { loadFont } from '../text/shape';
import { mathCommands } from './draw';
import { mathFont } from './font';
import { layoutMath, type MathBox } from './layout';

const data = new Uint8Array(
  await Bun.file(
    join(import.meta.dir, '../../../../assets/fonts/NotoSansMath-Regular.ttf'),
  ).arrayBuffer(),
);
const font = mathFont({ id: 'math', data }, loadFont({ id: 'math', data }));
if (!font) throw new Error('no MATH table');
const SIZE = 10;
const pt = (units: number) => (units * SIZE) / font.unitsPerEm;
const axis = pt(font.constants.axisHeight);

const lay = (latex: string, style: 'display' | 'text' = 'text'): MathBox => {
  const parsed = parseLatex(latex);
  if (!parsed.ok) throw new Error(parsed.error.message);
  return layoutMath(parsed.tree, { font, size: SIZE, style });
};
const glyphs = (box: MathBox) => box.items.filter((item) => item.k === 'glyph');
const rules = (box: MathBox) => box.items.filter((item) => item.k === 'rule');

test('variables use mathematical italic glyphs; digits stay upright', () => {
  expect(glyphs(lay('x2')).map((g) => g.text)).toEqual(['𝑥', '2']);
  expect(glyphs(lay('\\alpha\\Gamma')).map((g) => g.text)).toEqual(['𝛼', 'Γ']);
  expect(
    glyphs(lay('\\sin x'))
      .map((g) => g.text)
      .join(''),
  ).toBe('sin𝑥');
});

test('the fraction bar sits on the math axis, numerator above, denominator below', () => {
  const box = lay('\\frac{a}{b}', 'display');
  const [bar] = rules(box);
  expect(bar?.y).toBeCloseTo(axis - pt(font.constants.fractionRuleThickness) / 2, 5);
  const [a, b] = glyphs(box);
  expect(a?.y).toBeGreaterThanOrEqual(
    pt(font.constants.fractionNumeratorDisplayStyleShiftUp) - 1e-6,
  );
  expect(b?.y).toBeLessThanOrEqual(
    -pt(font.constants.fractionDenominatorDisplayStyleShiftDown) + 1e-6,
  );
  // Text style sets the parts smaller and closer.
  const inline = lay('\\frac{a}{b}');
  expect(glyphs(inline)[0]?.size).toBeLessThan(SIZE);
  expect(inline.ascent).toBeLessThan(box.ascent);
});

test('scripts: shifts from the MATH table, smaller sizes, sub and sup kept apart', () => {
  const sup = lay('x^2');
  const [, two] = glyphs(sup);
  expect(two?.size).toBeCloseTo((SIZE * font.constants.scriptPercentScaleDown) / 100, 5);
  expect(two?.y).toBeGreaterThanOrEqual(pt(font.constants.superscriptShiftUp) - 1e-6);
  const sub = lay('x_i');
  expect(glyphs(sub)[1]?.y).toBeLessThanOrEqual(-pt(font.constants.subscriptShiftDown) + 1e-6);
  // The base, then the superscript, then the subscript.
  const both = glyphs(lay('x_i^2'));
  const gap = (both[1]?.y ?? 0) - (both[2]?.y ?? 0);
  expect(gap).toBeGreaterThan(pt(font.constants.subSuperscriptGapMin));
  // Scripts of scripts are smaller again.
  expect(glyphs(lay('x^{y^z}'))[2]?.size).toBeCloseTo(
    (SIZE * font.constants.scriptScriptPercentScaleDown) / 100,
    5,
  );
});

test('a leading or doubled minus is unary: no binary spacing', () => {
  const unary = lay('-x');
  const [minus, x] = glyphs(unary);
  const minusWidth = pt(font.box(font.glyph(0x2212) as number).advance);
  expect((x?.x ?? 0) - (minus?.x ?? 0)).toBeCloseTo(minusWidth, 5);
  const binary = glyphs(lay('a-x'));
  const medium = (4 * SIZE) / 18;
  expect((binary[1]?.x ?? 0) - pt(font.box(font.glyph(0x1d44e) as number).advance)).toBeCloseTo(
    medium,
    5,
  );
  const after = glyphs(lay('a+-x'));
  expect((after[3]?.x ?? 0) - (after[2]?.x ?? 0)).toBeCloseTo(minusWidth, 5);
});

test('delimiters grow to cover their body around the axis', () => {
  const small = lay('\\left( x \\right)');
  const tall = lay('\\left( \\frac{\\frac{a}{b}}{\\frac{c}{d}} \\right)', 'display');
  const body = lay('\\frac{\\frac{a}{b}}{\\frac{c}{d}}', 'display');
  expect(tall.ascent).toBeGreaterThan(small.ascent);
  expect(tall.ascent + tall.descent).toBeGreaterThanOrEqual((body.ascent + body.descent) * 0.9);
  // Centred on the axis.
  expect((tall.ascent - tall.descent) / 2).toBeCloseTo(axis, 0);
  // Very tall ones are assembled from parts.
  const huge = lay(
    `\\left( \\begin{matrix} ${Array(12).fill('x').join(' \\\\ ')} \\end{matrix} \\right)`,
  );
  expect(glyphs(huge).filter((g) => g.text === '' || g.text === '(').length).toBeGreaterThan(2);
});

test('radicals cover the body; the rule meets the sign', () => {
  const box = lay('\\sqrt{x}');
  const [rule] = rules(box);
  const x = glyphs(box)[1];
  expect(rule?.x).toBeCloseTo(x?.x ?? -1, 5);
  expect(rule?.y).toBeGreaterThan(pt(font.box(font.glyph(0x1d465) as number).ascent));
  const root = lay('\\sqrt[3]{x}');
  expect(glyphs(root)[0]?.text).toBe('3');
  // The index tucks into the sign's kern, above its bottom.
  expect(root.width).toBeGreaterThanOrEqual(box.width);
  expect(glyphs(root)[0]?.y).toBeGreaterThan(glyphs(root)[1]?.y ?? 0);
});

test('big operators: limits above and below in display style, at the side inline and for integrals', () => {
  const display = glyphs(lay('\\sum_{i}^{n}', 'display'));
  const [sum, n, i] = display;
  expect(n?.y).toBeGreaterThan(0);
  expect(Math.abs((n?.x ?? 0) - (i?.x ?? 0))).toBeLessThan(1);
  expect(i?.y).toBeLessThan(0);
  expect(sum?.text).toBe('∑');
  const inline = glyphs(lay('\\sum_{i}^{n}'));
  expect(inline[1]?.x).toBeGreaterThan((inline[0]?.x ?? 0) + 1);
  const integral = glyphs(lay('\\int_0^1', 'display'));
  expect(integral[1]?.x).toBeGreaterThan(integral[0]?.x ?? 0);
});

test('matrices: columns line up, the grid is centred on the axis, empty cells keep a row height', () => {
  const box = lay('\\begin{matrix} a & bb \\\\ ccc & d \\end{matrix}');
  const [a, , , c] = glyphs(box);
  expect(a?.y).toBeGreaterThan(c?.y ?? 0);
  expect((box.ascent - box.descent) / 2).toBeCloseTo(axis, 5);
  const blank = lay('\\begin{pmatrix} {} & {} \\\\ {} & {} \\end{pmatrix}');
  expect(blank.ascent + blank.descent).toBeGreaterThan(SIZE);
  const cases = lay('\\begin{cases} 1 & x \\\\ 2 & y \\end{cases}');
  expect(glyphs(cases)[0]?.text).toBe('{');
});

test('display-list commands: one run per size, rules as rectangles, page y down', () => {
  const box = lay('x^2+\\frac{1}{2}', 'display');
  const commands = mathCommands(box, {
    fontId: 'math',
    x: 10,
    baseline: 100,
    color: { kind: 'solid', color: [0, 0, 0] },
  });
  const runs = commands.filter((command) => command.op === 'text');
  expect(new Set(runs.map((run) => run.op === 'text' && run.run.size)).size).toBe(runs.length);
  const text = runs.map((run) => (run.op === 'text' ? run.run.text : '')).join('');
  expect([...text].sort()).toEqual([...'𝑥2+12'].sort());
  const superscript = runs.find((run) => run.op === 'text' && run.run.size < SIZE);
  expect(superscript?.op === 'text' && superscript.run.y[0]).toBeLessThan(100);
  expect(commands.some((command) => command.op === 'path')).toBe(true);
});

test('typical formulas lay out well under 2 ms each when warm', () => {
  const formula =
    '\\sum_{i=1}^{n}\\frac{x_i^2}{\\sqrt{1+y_i}}+\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}';
  for (let i = 0; i < 20; i++) lay(formula, 'display');
  const started = performance.now();
  for (let i = 0; i < 200; i++) lay(formula, 'display');
  expect((performance.now() - started) / 200).toBeLessThan(2);
});

test('accents: the font mark over one glyph, a rule for bar, raised over tall bodies (adr/0158)', () => {
  for (const kind of ['hat', 'vec', 'dot', 'ddot', 'tilde']) {
    const box = lay(`\\${kind}{x}`);
    const [base, mark] = glyphs(box);
    expect(base?.text).toBe('𝑥');
    expect(mark?.glyph).not.toBe(0);
    expect(box.ascent).toBeGreaterThan(lay('x').ascent);
  }
  const bar = lay('\\bar{x}');
  expect(rules(bar)).toHaveLength(1);
  expect(rules(bar)[0]?.width).toBeCloseTo(lay('x').width);
  // Over a capital the mark sits higher than over a small letter.
  const markY = (latex: string) => glyphs(lay(latex))[1]?.y ?? 0;
  expect(markY('\\hat{A}')).toBeGreaterThan(markY('\\hat{x}'));
  // A wide body gets a wider form when the font has one, centred over it.
  const wide = lay('\\widehat{xyz}');
  const mark = glyphs(wide).at(-1);
  expect(mark).toBeDefined();
  expect(
    Math.abs(
      (mark?.x ?? 0) +
        ((font.box(mark?.glyph ?? 0).right + font.box(mark?.glyph ?? 0).left) * pt(1)) / 2 -
        wide.width / 2,
    ),
  ).toBeLessThan(wide.width / 2);
});

test('aligned equations: left sides end, right sides start, at one line', () => {
  const box = lay('\\begin{aligned} 2x+3 &= 7 \\\\ x &= 2 \\end{aligned}', 'display');
  const equals = glyphs(box).filter((g) => g.text === '=');
  expect(equals).toHaveLength(2);
  expect(equals[0]?.x).toBeCloseTo(equals[1]?.x ?? 0);
  // The relation keeps its space after the left side.
  const left = glyphs(box).filter((g) => g.text === '𝑥');
  expect(
    (equals[1]?.x ?? 0) - ((left[1]?.x ?? 0) + font.box(left[1]?.glyph ?? 0).advance * pt(1)),
  ).toBeGreaterThan(1);
  expect(equals[0]?.y).toBeGreaterThan(equals[1]?.y ?? 0);
});

test('editing marks: caret places for every row, placeholders for empty slots, nothing drawn', () => {
  const parsed = parseLatex('x^2+\\frac{a}{}');
  if (!parsed.ok) throw new Error(parsed.error.message);
  const tree = parsed.tree;
  const keys = new Map([[tree, 'root']]);
  const frac = tree.items[3];
  if (frac?.t !== 'frac') throw new Error('no fraction');
  keys.set(frac.num, 'num');
  keys.set(frac.den, 'den');
  const sup = tree.items[1];
  if (sup?.t === 'sup') keys.set(sup.body, 'sup');
  const plain = layoutMath(tree, { font, size: SIZE });
  const marked = layoutMath(tree, { font, size: SIZE, marks: keys });
  const marks = marked.items.filter((item) => item.k === 'mark');
  const at = (row: string) => marks.filter((m) => m.k === 'mark' && m.row === row && m.index >= 0);
  // Root: before x, before ^2 (after x), before +, before the fraction, at the end.
  expect(at('root').map((m) => m.k === 'mark' && m.index)).toEqual([0, 1, 2, 3, 4]);
  const xs = at('root').map((m) => m.x);
  expect(xs).toEqual([...xs].sort((a, b) => a - b));
  expect(xs.at(-1)).toBeCloseTo(marked.width);
  // The empty denominator has a box to click and type in.
  const den = marks.find((m) => m.k === 'mark' && m.row === 'den' && m.index === -1);
  expect(den?.k === 'mark' && den.width).toBeGreaterThan(2);
  expect(den?.y).toBeLessThan(0);
  // Same glyphs and rules otherwise.
  expect(
    mathCommands(marked, {
      fontId: 'math',
      x: 0,
      baseline: 0,
      color: { kind: 'solid', color: { space: 'rgb', r: 0, g: 0, b: 0 } } as never,
    }).length,
  ).toBe(
    mathCommands(plain, {
      fontId: 'math',
      x: 0,
      baseline: 0,
      color: { kind: 'solid', color: { space: 'rgb', r: 0, g: 0, b: 0 } } as never,
    }).length,
  );
  expect(glyphs(marked).map((g) => g.text)).toEqual(glyphs(plain).map((g) => g.text));
});

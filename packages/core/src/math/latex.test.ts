import { describe, expect, test } from 'bun:test';
import fc, { type Arbitrary } from 'fast-check';
import { parseLatex } from './parse';
import { serializeLatex } from './serialize';
import { ACCENTS, BIG_OPS, FUNCTIONS, GREEK, MATRIX_KINDS, SPACES, SYMBOLS } from './symbols';
import type { Delim, MathNode, MathRow } from './types';

const parsed = (latex: string): MathRow => {
  const result = parseLatex(latex);
  if (!result.ok) throw new Error(`${latex}: ${result.error.message} at ${result.error.position}`);
  return result.tree;
};
const errorOf = (latex: string) => {
  const result = parseLatex(latex);
  if (result.ok) throw new Error(`${latex} parsed`);
  return result.error;
};
const canonical = (latex: string) => serializeLatex(parsed(latex));

// Random trees of every node type, as the editor can make them.
const DELIMS: Delim[] = ['(', ')', '[', ']', '{', '}', '|', '‖', '⟨', '⟩', ''];
const CHARS = [..."abxyzABC0123456789+-*/=<>()[]|,;:.!'?@{}", 'α', '×', 'ℝ'];
const CE = ['H2O', '2H2 + O2 -> 2H2O', 'Fe^{3+}', 'CuSO4*5H2O', 'N2 + 3H2 <=> 2NH3'];

const { tree } = fc.letrec<{ row: MathRow; node: MathNode; tree: MathRow }>((tie) => {
  const row = (): Arbitrary<MathRow> =>
    fc.array(tie('node'), { maxLength: 4 }).map((items) => ({ items }));
  const leaf: Arbitrary<MathNode> = fc.oneof(
    fc.constantFrom(...CHARS).map((v): MathNode => ({ t: 'char', v })),
    fc.constantFrom(...GREEK, ...SYMBOLS).map((name): MathNode => ({ t: 'sym', name })),
    fc.constantFrom(...FUNCTIONS).map((name): MathNode => ({ t: 'fn', name })),
    fc.constantFrom(...SPACES).map((name): MathNode => ({ t: 'space', name })),
    fc
      .record({ v: fc.string({ maxLength: 8 }), rm: fc.boolean() })
      .map(({ v, rm }): MathNode => ({ t: 'text', v, ...(rm && { font: 'rm' as const }) })),
    fc.constantFrom(...CE).map((text): MathNode => ({ t: 'ce', text })),
  );
  const branch: Arbitrary<MathNode> = fc.oneof(
    fc
      .record({
        num: row(),
        den: row(),
        style: fc.constantFrom(undefined, 'display' as const, 'text' as const),
      })
      .map(({ num, den, style }): MathNode => ({ t: 'frac', num, den, ...(style && { style }) })),
    row().map((body): MathNode => ({ t: 'sup', body })),
    row().map((body): MathNode => ({ t: 'sub', body })),
    row().map((body): MathNode => ({ t: 'sqrt', body })),
    fc
      .record({ kind: fc.constantFrom(...ACCENTS), body: row() })
      .map((r): MathNode => ({ t: 'accent', ...r })),
    fc.record({ index: row(), body: row() }).map((r): MathNode => ({ t: 'root', ...r })),
    fc
      .record({ left: fc.constantFrom(...DELIMS), right: fc.constantFrom(...DELIMS), body: row() })
      .map((r): MathNode => ({ t: 'delim', ...r })),
    fc
      .record({ name: fc.constantFrom(...BIG_OPS), lower: row(), upper: row() })
      .map((r): MathNode => ({ t: 'bigop', ...r })),
    fc
      .record({
        kind: fc.constantFrom(...MATRIX_KINDS),
        rows: fc.integer({ min: 1, max: 3 }),
        cols: fc.integer({ min: 1, max: 3 }),
      })
      .chain(({ kind, rows, cols }) =>
        fc
          .array(row(), { minLength: rows * cols, maxLength: rows * cols })
          .map((cells): MathNode => ({ t: 'matrix', kind, rows, cols, cells })),
      ),
  );
  return {
    node: fc.oneof({ depthSize: 'small', withCrossShrink: true }, leaf, leaf, branch),
    row: row(),
    tree: row(),
  };
});

const corpus = (
  await Bun.file(new URL('../../../../tests/corpus/math/formulas.txt', import.meta.url)).text()
)
  .split('\n')
  .filter((line) => line.trim() !== '' && !line.startsWith('#'));

describe('round trip', () => {
  test('parse(serialize(t)) equals t, and serializing again gives the same text', () => {
    fc.assert(
      fc.property(tree, (t) => {
        const latex = serializeLatex(t);
        expect(parsed(latex)).toEqual(t);
        expect(serializeLatex(parsed(latex))).toBe(latex);
      }),
      { numRuns: 2000 },
    );
  });

  test(`the corpus parses and its canonical form is stable (${corpus.length} formulas)`, () => {
    expect(corpus.length).toBeGreaterThanOrEqual(100);
    for (const latex of corpus) {
      const once = canonical(latex);
      expect(parsed(once)).toEqual(parsed(latex));
      expect(canonical(once)).toBe(once);
    }
  });
});

describe('canonical LaTeX', () => {
  test.each([
    ['x^{2}', 'x^2'],
    ['x^{10}', 'x^{10}'],
    ['x^\\alpha', 'x^{\\alpha}'],
    ['\\alpha  x', '\\alpha x'],
    ['\\sin{x}', '\\sin x'],
    ['\\frac12', '\\frac{1}{2}'],
    ['\\left(  x+1\\right )', '\\left( x+1 \\right)'],
    ['\\left.\\right.', '\\left. \\right.'],
    ['\\sum^n_{i=1}', '\\sum_{i=1}^n'],
    [
      '\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}',
      '\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}',
    ],
    ['\\begin{matrix} a \\\\ \\end{matrix}', '\\begin{matrix} a \\end{matrix}'],
    [
      '\\begin{matrix} a & b \\\\ c \\end{matrix}',
      '\\begin{matrix} a & b \\\\ c & {} \\end{matrix}',
    ],
    ['\\frac{}{}', '\\frac{}{}'],
    ['\\sqrt[{a]}]x', '\\sqrt[{a]}]{x}'],
    ['\\text{50\\% off \\{x\\}}', '\\text{50\\% off \\{x\\}}'],
    ['\\|v\\|', '\\Vert v\\Vert'],
    ['\\ce{ H2O }', '\\ce{ H2O }'],
    ['a \\, b', 'a\\,b'],
    ['  x  ', 'x'],
  ])('%s → %s', (latex, expected) => {
    expect(canonical(latex)).toBe(expected);
  });

  test('a minus at the start stays a character for layout to read as unary', () => {
    expect(parsed('-x')).toEqual({
      items: [
        { t: 'char', v: '-' },
        { t: 'char', v: 'x' },
      ],
    });
  });

  test('whitespace before stop conditions is skipped', () => {
    expect(parsed('\\left( x \\right)').items[0]?.t).toBe('delim');
    expect(parsed('\\begin{matrix} a \\\\ b \\end{matrix}').items[0]).toMatchObject({
      rows: 2,
      cols: 1,
    });
    expect(parsed('\\sqrt[ 3 ]{x}').items[0]).toMatchObject({ t: 'root' });
  });

  test('limits fill the operator; further scripts stay nodes', () => {
    expect(parsed('\\sum_a^b').items).toEqual([
      {
        t: 'bigop',
        name: 'sum',
        lower: { items: [{ t: 'char', v: 'a' }] },
        upper: { items: [{ t: 'char', v: 'b' }] },
      },
    ]);
    const t = parsed('\\int_{}^{}_x');
    expect(t.items.map((n) => n.t)).toEqual(['bigop', 'sub']);
    expect(serializeLatex(t)).toBe('\\int_{}^{}_x');
  });
});

describe('errors', () => {
  test.each([
    ['\\fracc{1}{2}', 0, 'Unknown command \\fracc.'],
    ['x+\\foo', 2, 'Unknown command \\foo.'],
    ['{x', 0, 'This brace is never closed.'],
    ['x}', 1, 'This } has no { before it.'],
    ['\\left( x', 0, '\\left without a \\right after it.'],
    ['x \\right)', 2, '\\right without a \\left before it.'],
    ['\\frac{1}', 8, 'The denominator is missing.'],
    ['x^', 2, 'The superscript is missing.'],
    ['a & b', 2, 'An & is only allowed in a matrix.'],
    ['a \\\\ b', 2, 'A line break is only allowed in a matrix.'],
    ['\\begin{array} a \\end{array}', 0, 'The environment array is not supported.'],
    ['\\begin{pmatrix} a \\end{bmatrix}', 18, '\\begin{pmatrix} ends with \\end{bmatrix}.'],
    ['\\begin{pmatrix} a', 0, '\\begin{pmatrix} has no \\end{pmatrix}.'],
    ['\\left< x \\right)', 5, '< is not a delimiter.'],
    ['x#', 1, 'The character # is not supported here.'],
    ['\\text{a{b}}', 7, 'Braces in text must be written \\{ and \\}.'],
    ['\\text{50%}', 8, 'The character % must be escaped in text.'],
    ['x\\', 1, 'A backslash ends the formula.'],
    ['x"', 1, 'The character "\\"" is not supported.'],
  ])('%s', (latex, position, message) => {
    expect(errorOf(latex)).toEqual({ position, message });
  });

  test('hostile input fails fast with a clear error', () => {
    const started = performance.now();
    expect(errorOf('x'.repeat(10_001)).message).toBe(
      'The formula is longer than 10000 characters.',
    );
    expect(errorOf(`${'{'.repeat(70)}x${'}'.repeat(70)}`).message).toBe(
      'The formula is nested more than 64 deep.',
    );
    expect(errorOf('\\frac{'.repeat(1000)).message).toContain('nested more than 64');
    expect(parseLatex('x'.repeat(10_000)).ok).toBe(true);
    expect(performance.now() - started).toBeLessThan(500);
  });

  test('never throws, whatever is written', () => {
    fc.assert(
      fc.property(
        fc.string({
          maxLength: 60,
          unit: fc.constantFrom(...'\\{}[]^_&x1 ()leftright.begin{matrix}frac'),
        }),
        (text) => {
          const result = parseLatex(text);
          if (result.ok) expect(parsed(serializeLatex(result.tree))).toEqual(result.tree);
          else expect(result.error.position).toBeGreaterThanOrEqual(0);
        },
      ),
      { numRuns: 3000 },
    );
  });
});

describe('accents and aligned equations (adr/0158)', () => {
  test('every accent reads and writes; other spellings become the canonical one', () => {
    expect(parsed('\\hat{x}').items[0]).toEqual({
      t: 'accent',
      kind: 'hat',
      body: { items: [{ t: 'char', v: 'x' }] },
    });
    expect(canonical('\\vec v')).toBe('\\vec{v}');
    expect(canonical('\\overline{AB}')).toBe('\\bar{AB}');
    expect(canonical('\\widehat{xy}')).toBe('\\hat{xy}');
    expect(canonical('\\widetilde{n}')).toBe('\\tilde{n}');
    expect(canonical('\\overrightarrow{AB}')).toBe('\\vec{AB}');
    expect(canonical('\\ddot{y}+\\dot{x}^2')).toBe('\\ddot{y}+\\dot{x}^2');
    expect(errorOf('\\hat').message).toMatch(/accent/i);
    // Object keys are not commands.
    expect(errorOf('\\constructor{x}').message).toMatch(/Unknown command/);
  });

  test('aligned equations are a grid kind', () => {
    const latex = '\\begin{aligned} 2x+3 & =7 \\\\ x & =2 \\end{aligned}';
    const [grid] = parsed(latex).items;
    expect(grid).toMatchObject({ t: 'matrix', kind: 'aligned', rows: 2, cols: 2 });
    expect(canonical(latex)).toBe(latex);
  });
});

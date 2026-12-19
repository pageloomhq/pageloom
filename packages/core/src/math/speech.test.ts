import { expect, test } from 'bun:test';
import { parseLatex } from './parse';
import { speakMath } from './speech';

const say = (latex: string) => {
  const parsed = parseLatex(latex);
  if (!parsed.ok) throw new Error(parsed.error.message);
  return speakMath(parsed.tree);
};

test('the prototype rules', () => {
  expect(say('\\frac{1}{n^2}')).toBe('the fraction 1 over n squared, end fraction');
  expect(say('x=\\frac{-b\\pm\\sqrt{b^2-4ac}}{2a}')).toBe(
    'x equals the fraction minus b plus or minus the square root of b squared minus 4 a c, end root, over 2 a, end fraction',
  );
  expect(say('\\sum_{i=1}^{n} i')).toBe('the sum from i equals 1 to n of i');
  expect(say('\\lim_{x\\to 0}\\sin x')).toBe('the limit as x tends to 0 of sine of x');
  expect(say('\\left|x\\right|')).toBe('the absolute value of x');
  expect(say('e^{i\\pi}')).toBe('e to the power i pi');
  expect(say('x_i^3')).toBe('x sub i, cubed');
});

test('matrices and cases', () => {
  expect(say('\\begin{pmatrix} 1 & 2 \\\\ 3 & 4 \\end{pmatrix}')).toBe(
    'a 2 by 2 matrix; row 1: 1, 2; row 2: 3, 4; end matrix',
  );
  expect(say('\\begin{cases} x & x\\geq 0 \\\\ -x & x<0 \\end{cases}')).toBe(
    '2 cases; x if x is greater than or equal to 0; minus x if x is less than 0; end cases',
  );
});

test('chemistry', () => {
  expect(say('\\ce{2H2 + O2 -> 2H2O}')).toBe('2 H 2 plus O 2 gives 2 H 2 O');
  expect(say('\\ce{SO4^2-}')).toBe('S O 4 charge 2 minus');
  expect(say('\\ce{N2 <=> 2N}')).toBe('N 2 is in equilibrium with 2 N');
});

test('every corpus formula has spoken text', async () => {
  const corpus = await Bun.file(
    `${import.meta.dir}/../../../../tests/corpus/math/formulas.txt`,
  ).text();
  for (const line of corpus.split('\n')) {
    const latex = line.trim();
    if (!latex || latex.startsWith('#')) continue;
    const parsed = parseLatex(latex);
    if (parsed.ok) expect(speakMath(parsed.tree).length).toBeGreaterThan(0);
  }
});

test('accents and aligned equations (adr/0158)', () => {
  expect(say('\\vec{v}')).toBe('vector v');
  expect(say('\\hat{x}')).toBe('x hat');
  expect(say('\\ddot{y}')).toBe('y double dot');
  expect(say('\\begin{aligned} 2x &= 4 \\\\ x &= 2 \\end{aligned}')).toBe(
    '2 aligned equations; 2 x equals 4; x equals 2; end equations',
  );
});

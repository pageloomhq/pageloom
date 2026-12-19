import { describe, expect, test } from 'bun:test';
import { type Block, parseLatex, type Run } from '@pageloom/core';
import { htmlToTemplate } from './index';

const page = (body: string) => `<!DOCTYPE html><html><head></head><body>${body}</body></html>`;
const convert = (body: string) => htmlToTemplate(page(body));
const inner = (block: Block | undefined): Block | undefined =>
  block?.t === 'stack' ? (block as Block & { children: Block[] }).children[0] : block;
const first = (body: string) => inner(convert(body).template.sections[0]?.body[0]);
/** The LaTeX of the one inline formula in `<p>…</p>`. */
const latexOf = (math: string) => {
  const runs = (first(`<p>${math}</p>`) as Block & { runs: Run[] }).runs;
  const formula = runs.find((run) => run.r === 'formula');
  return formula?.r === 'formula' ? formula.latex : undefined;
};
const m = (inside: string, attrs = '') => `<math${attrs}>${inside}</math>`;

describe('MathML Core', () => {
  test('tokens: letters, numbers, operators, Greek and functions', () => {
    expect(latexOf(m('<mi>x</mi><mo>+</mo><mn>12</mn><mo>=</mo><mi>α</mi>'))).toBe('x+12=\\alpha');
    expect(latexOf(m('<mi>sin</mi><mi>θ</mi><mo>≤</mo><mn>1</mn>'))).toBe('\\sin\\theta\\leq1');
    expect(latexOf(m('<mi>x</mi><mo>−</mo><mi mathvariant="normal">d</mi>'))).toBe('x-\\mathrm{d}');
  });

  test('fractions, roots and scripts', () => {
    expect(latexOf(m('<mfrac><mi>a</mi><mi>b</mi></mfrac>'))).toBe('\\frac{a}{b}');
    expect(latexOf(m('<msqrt><mi>x</mi></msqrt><mroot><mn>8</mn><mn>3</mn></mroot>'))).toBe(
      '\\sqrt{x}\\sqrt[3]{8}',
    );
    expect(latexOf(m('<msubsup><mi>x</mi><mi>i</mi><mn>2</mn></msubsup>'))).toBe('x^2_i');
    expect(latexOf(m('<msup><mi>e</mi><mrow><mi>i</mi><mi>π</mi></mrow></msup>'))).toBe(
      'e^{i\\pi}',
    );
  });

  test('big operators take their limits', () => {
    expect(
      latexOf(
        m(
          '<munderover><mo>∑</mo><mrow><mi>i</mi><mo>=</mo><mn>1</mn></mrow><mi>n</mi></munderover><mi>i</mi>',
        ),
      ),
    ).toBe('\\sum_{i=1}^ni');
    expect(latexOf(m('<msubsup><mo>∫</mo><mn>0</mn><mn>1</mn></msubsup>'))).toBe('\\int_0^1');
  });

  test('a table in brackets is a matrix in growing brackets; a brace alone opens cases', () => {
    const grid =
      '<mtable><mtr><mtd><mn>1</mn></mtd><mtd><mn>2</mn></mtd></mtr><mtr><mtd><mn>3</mn></mtd><mtd><mn>4</mn></mtd></mtr></mtable>';
    const latex = latexOf(m(`<mrow><mo>(</mo>${grid}<mo>)</mo></mrow>`));
    expect(latex).toContain('\\left(');
    expect(latex).toContain('\\begin{matrix}');
    expect(latexOf(m(`<mrow><mo>{</mo>${grid}</mrow>`))).toContain('\\left\\{');
  });

  test('a TeX annotation is taken as written', () => {
    const math = m(
      '<semantics><mi>x</mi><annotation encoding="application/x-tex">\\frac{1}{2}</annotation></semantics>',
    );
    expect(latexOf(math)).toBe('\\frac{1}{2}');
  });

  test('display="block" alone in a paragraph is a formula block', () => {
    expect(first(`<p>${m('<mi>x</mi>', ' display="block"')}</p>`)).toMatchObject({
      t: 'formula',
      latex: 'x',
    });
  });

  test('outside the subset: reported, and the text shown instead', () => {
    const result = convert(`<p>${m('<munder><mi>x</mi><mo>_</mo></munder>')}</p>`);
    const runs = (inner(result.template.sections[0]?.body[0]) as Block & { runs: Run[] }).runs;
    expect(runs).toEqual([{ r: 'text', text: 'x_' }]);
    expect(result.unsupported.some((item) => item.startsWith('MathML:'))).toBe(true);
  });

  test('accents over a formula and aligned tables (adr/0158)', () => {
    expect(latexOf(m('<mover><mi>x</mi><mo>^</mo></mover>'))).toBe('\\hat{x}');
    expect(
      latexOf(m('<mover accent="true"><mrow><mi>A</mi><mi>B</mi></mrow><mo>→</mo></mover>')),
    ).toBe('\\vec{AB}');
    expect(
      latexOf(m('<mover><mi>x</mi><mo>¯</mo></mover><mover><mi>y</mi><mo>¨</mo></mover>')),
    ).toBe('\\bar{x}\\ddot{y}');
    expect(
      latexOf(
        m(
          '<mtable columnalign="right left"><mtr><mtd><mi>x</mi></mtd><mtd><mo>=</mo><mn>2</mn></mtd></mtr></mtable>',
        ),
      ),
    ).toBe('\\begin{aligned} x & =2 \\end{aligned}');
  });

  test('every formula read is valid LaTeX', () => {
    for (const math of [
      m('<mi>x</mi><mo>(</mo><mi>y</mi><mo>)</mo>'),
      m('<mn>3.14</mn><mo>×</mo><mi>r</mi>'),
      m('<mmultiscripts><mi>x</mi><mi>i</mi><none/></mmultiscripts>'),
      m('<mtext>if </mtext><mi>x</mi><mspace width="1em"/><mi>y</mi>'),
    ]) {
      const latex = latexOf(math);
      expect(latex && parseLatex(latex).ok).toBe(true);
    }
  });
});

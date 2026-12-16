import { describe, expect, test } from 'bun:test';
import { type Block, type Run, validateTemplate } from '@pageloom/core';
import { htmlToTemplate } from './index';

const page = (body: string) => `<!DOCTYPE html><html><head></head><body>${body}</body></html>`;
const convert = (body: string, options = {}) => htmlToTemplate(page(body), options);
const body = (html: string, options = {}) =>
  convert(html, options).template.sections[0]?.body ?? [];
/** The block itself, or the one a stack holds for its margins. */
const inner = (block: Block | undefined): Block | undefined =>
  block?.t === 'stack' ? (block as Block & { children: Block[] }).children[0] : block;
const runsOf = (block: Block | undefined) => (block as Block & { runs: Run[] }).runs;

describe('LaTeX in HTML', () => {
  test('inline delimiters become formula runs between the words', () => {
    const [p] = body('<p>Area $\\pi r^2$ and \\(e^x\\) here.</p>');
    expect(runsOf(p)).toEqual([
      { r: 'text', text: 'Area ' },
      { r: 'formula', mode: 'math', latex: '\\pi r^2' },
      { r: 'text', text: ' and ' },
      { r: 'formula', mode: 'math', latex: 'e^x' },
      { r: 'text', text: ' here.' },
    ]);
  });

  test('a display formula alone in its paragraph is a formula block', () => {
    for (const html of ['<p>$$\\frac{a}{b}$$</p>', '<div>\\[ \\frac{a}{b} \\]</div>']) {
      const f = inner(body(html)[0]);
      expect(f).toMatchObject({
        t: 'formula',
        mode: 'math',
        latex: '\\frac{a}{b}',
        display: 'block',
      });
    }
  });

  test('data-latex: inline elements are runs, block elements formula blocks, chemistry included', () => {
    const [p, f] = body(
      '<p>Water is <span data-latex="\\ce{H2O}">H2O</span>.</p><div data-latex="x^2">x²</div>',
    );
    expect(runsOf(p)[1]).toEqual({ r: 'formula', mode: 'math', latex: '\\ce{H2O}' });
    expect(f).toMatchObject({ t: 'formula', latex: 'x^2' });
  });

  test('prices, code and data fields stay text', () => {
    expect(runsOf(body('<p>From $5 to $10.</p>')[0])).toEqual([
      { r: 'text', text: 'From $5 to $10.' },
    ]);
    expect(runsOf(body('<pre>$x$</pre>')[0])).toEqual([{ r: 'text', text: '$x$' }]);
  });

  test('latexDelimiters: false leaves delimiters as text but keeps data-latex', () => {
    const [p] = body('<p>$x$ <span data-latex="y">y</span></p>', {
      math: { latexDelimiters: false },
    });
    expect(runsOf(p)).toEqual([
      { r: 'text', text: '$x$ ' },
      { r: 'formula', mode: 'math', latex: 'y' },
    ]);
  });

  test('a formula that cannot be read is reported and shown as its text', () => {
    const result = convert('<p>see $\\nosuch{x}$</p>');
    const runs = runsOf(result.template.sections[0]?.body[0]);
    expect(runs.some((run) => run.r === 'formula')).toBe(false);
    expect(runs.map((run) => (run.r === 'text' ? run.text : '')).join('')).toContain('\\nosuch');
    expect(result.unsupported.some((item) => item.startsWith('formula that cannot be read'))).toBe(
      true,
    );
  });

  test('the paragraph before a display formula keeps with it', () => {
    const [intro] = body('<p>The roots are</p><p>$$x=1$$</p>');
    expect(inner(intro)).toMatchObject({ t: 'paragraph', keepWithNext: true });
  });

  test('the template is valid', () => {
    const { template } = convert('<p>a $x$</p><p>$$y$$</p>');
    expect(validateTemplate(template).ok).toBe(true);
  });
});

import { describe, expect, test } from 'bun:test';
import { type Block, build, type Run } from '@pageloom/core';
import { createMemoryResources, layoutDocument, RenderError } from '@pageloom/engine';
import { formula as formulaPlugin } from './formula';
import { builtinPlugins } from './registry';
import { render, runsOf } from './testing';

const formula = (latex: string, mode: 'math' | 'chem' = 'math'): Block =>
  build.block({ t: 'formula', mode, latex, display: 'block' } as never);
const paragraph = (runs: Run[]): Block => build.block({ t: 'paragraph', runs } as never);
const codeOf = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    return error instanceof RenderError ? error.errors[0]?.code : String(error);
  }
  return undefined;
};

describe('formula blocks', () => {
  test('a display formula is drawn in the math font, centred, with its fraction bar', async () => {
    const result = await render([formula('x=\\frac{a}{b}')]);
    const runs = runsOf(result).filter((run) => run.fontId === 'math');
    expect(runs.map((run) => run.text).join('')).toContain('𝑥');
    const page = result.displayLists[0];
    expect(page?.resources.fonts).toContain('math');
    expect(page?.commands.some((c) => c.op === 'path' && c.fill)).toBe(true);
    // Centred in the 200-point column that starts at 10.
    const xs = runs.flatMap((run) => [...run.x]);
    const left = Math.min(...xs);
    expect(left).toBeGreaterThan(40);
    expect(left).toBeLessThan(110);
  });

  test('chemistry is set from the inside of \\ce{}', async () => {
    const result = await render([formula('H2O', 'chem')]);
    const text = runsOf(result)
      .map((run) => run.text)
      .join('');
    expect(text).toContain('H');
    expect(text).toContain('O');
  });

  test('a formula that cannot be read is refused with its position', async () => {
    expect(await codeOf(render([formula('\\frac{a}')]))).toBe('math.parse_error');
    expect(await codeOf(render([formula('\\nosuch')]))).toBe('math.parse_error');
  });

  test('a bound formula takes its LaTeX from the data, block and run alike (adr/0147)', async () => {
    const bound = build.block({
      t: 'formula',
      mode: 'math',
      latex: 'x',
      binding: 'q.formula',
      display: 'block',
    } as never);
    const inline = paragraph([
      { r: 'text', text: 'Solve ' },
      { r: 'formula', mode: 'chem', latex: '', binding: 'q.chem' },
    ]);
    const data = { q: { formula: '\\frac{y}{2}', chem: 'CO2' } };
    const text = runsOf(await render([bound, inline], data))
      .map((run) => run.text)
      .join('');
    expect(text).toContain('𝑦');
    expect(text).not.toContain('𝑥');
    expect(text).toContain('C');
    expect(await codeOf(render([bound], { q: { formula: '\\frac{y}' } }))).toBe('math.parse_error');
  });

  test('numbered formulas are not rendered yet', async () => {
    const numbered = build.block({
      t: 'formula',
      mode: 'math',
      latex: 'x',
      display: 'block',
      numbered: true,
    } as never);
    expect(await codeOf(render([numbered]))).toBe('render.unsupported');
  });

  test('a formula far wider than its column is refused; a little wider is set smaller', async () => {
    const wide = Array.from({ length: 12 }, (_, i) => `x_${i}`).join('+');
    const result = await render([formula(wide)]);
    const sizes = runsOf(result).map((run) => run.size);
    expect(Math.max(...sizes)).toBeLessThan(10);
    const huge = Array.from({ length: 60 }, (_, i) => `x_${i}`).join('+');
    expect(await codeOf(render([formula(huge)]))).toBe('render.text');
  });

  test('without a math font, formulas are refused with font_missing', async () => {
    const latin = await createMemoryResources([
      {
        id: 'latin',
        family: 'Noto Sans',
        weight: 400,
        style: 'normal',
        scripts: ['Latn'],
        data: await Bun.file(
          `${import.meta.dir}/../../../assets/fonts/NotoSans-Regular.ttf`,
        ).bytes(),
      },
    ]);
    const template = build.template([build.section([formula('x')])], {
      fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }],
    });
    const code = await codeOf(
      layoutDocument(template, {}, { plugins: builtinPlugins, resources: latin }),
    );
    expect(code).toBe('resource.font_missing');
  });
});

test('a formula block is read out as spoken math', () => {
  const block = formula('\\frac{1}{n^2}') as never;
  expect(formulaPlugin.tags(block)).toBe('Formula');
  expect(formulaPlugin.alt?.(block)).toBe('the fraction 1 over n squared, end fraction');
  expect(formulaPlugin.alt?.(formula('H2O', 'chem') as never)).toBe('H 2 O');
});

describe('formula runs', () => {
  const sentence = paragraph([
    { r: 'text', text: 'Area ' },
    { r: 'formula', mode: 'math', latex: '\\pi r^2' },
    { r: 'text', text: ' and water ' },
    { r: 'formula', mode: 'chem', latex: 'H2O' },
    { r: 'text', text: '.' },
  ]);

  test('sit in the sentence on its baseline, between the words, in the math font', async () => {
    const result = await render([sentence]);
    const runs = runsOf(result);
    const area = runs.find((run) => run.text.startsWith('Area'));
    const pi = runs.find((run) => run.fontId === 'math' && run.text.includes('𝜋'));
    expect(area && pi).toBeTruthy();
    expect(pi?.y[0]).toBeCloseTo(area?.y[0] ?? Number.NaN, 3);
    expect(pi?.x[0]).toBeGreaterThan(area?.x[0] ?? 0);
    expect(pi?.size).toBe(area?.size);
  });

  test('a fraction in a line makes the line taller than plain text', async () => {
    const plain = await render([paragraph([{ r: 'text', text: 'a b' }])]);
    const tall = await render([
      paragraph([
        { r: 'text', text: 'a ' },
        { r: 'formula', mode: 'math', latex: '\\frac{\\frac{1}{2}}{\\frac{3}{4}}' },
      ]),
    ]);
    const heightOf = (doc: typeof plain) => doc.pages[0]?.content[0]?.box.height ?? 0;
    expect(heightOf(tall)).toBeGreaterThan(heightOf(plain));
    // Its bars are drawn as strokes.
    expect(tall.displayLists[0]?.commands.some((c) => c.op === 'path' && c.stroke)).toBe(true);
  });

  test('a bad formula in a run is refused', async () => {
    const bad = paragraph([{ r: 'formula', mode: 'math', latex: '\\sqrt{' }]);
    expect(await codeOf(render([bad]))).toBe('math.parse_error');
  });

  test('the same input gives the same display list', async () => {
    const a = await render([sentence, formula('\\sum_{i=1}^n i')]);
    const b = await render([sentence, formula('\\sum_{i=1}^n i')]);
    expect(JSON.stringify(a.displayLists)).toBe(JSON.stringify(b.displayLists));
  });
});

// A formula on its own line (adr/0117): laid out in display style with the math font, centred, and never
// divided between pages. Formulas in a sentence are runs, which the text service sets.
import { type BuiltInBlock, parseLatex, speakMath } from '@pageloom/core';
import type { Paint } from '@pageloom/display-list';
import {
  type BlockPlugin,
  formulaLatex,
  formulaProblem,
  layoutFormula,
  type MathBox,
  mathCommands,
  renderError,
  type ValueReader,
} from '@pageloom/engine';
import { issue, unsupported } from '../shared/issues';
import { formulaSchema } from './schema';

export type FormulaBlock = Extract<BuiltInBlock, { t: 'formula' }>;

export interface FormulaContent {
  box: MathBox;
  fontId: string;
  color: Paint;
  /** From the box's left to the formula's, and from its top to the baseline. */
  x: number;
  baseline: number;
}

/** Room above and below where the style sets none, in points. */
export const SPACE = 6;
/** A formula wider than its room is set smaller, down to this share of its size. */
export const LEAST_SCALE = 0.5;

/** The LaTeX shown: the data's at the binding (adr/0147), else the block's own. */
const latexOf = (block: FormulaBlock, values: ValueReader) =>
  block.binding === undefined ? block.latex : values.text(block.binding);

const display = (block: FormulaBlock, values: ValueReader) => ({
  latex: latexOf(block, values),
  mode: block.mode,
});

export const formula: BlockPlugin<FormulaBlock, FormulaContent> = {
  apiVersion: 1,
  type: 'formula',
  version: 1,
  schema: formulaSchema,
  defaults: { mode: 'math', latex: '', display: 'block' },
  validate(block, { path, values }) {
    const problem = formulaProblem(latexOf(block, values), block.mode);
    return [
      ...(problem
        ? [
            issue(
              'math.parse_error',
              block.binding === undefined ? `${path}.latex` : `${path}.binding`,
              `${problem.message} (at ${problem.position})`,
            ),
          ]
        : []),
      ...unsupported(block, ['numbered'], path),
    ];
  },
  dataPaths: (block) => (block.binding === undefined ? [] : [block.binding]),
  resources: () => [{ kind: 'math' }],
  measure(block, { resources, style, values }) {
    const box = layoutFormula(
      resources.math(),
      display(block, values),
      style.size,
      'display',
      block.id,
    );
    return { min: box.width, max: box.width };
  },
  layout(block, { resources, style, values }, width) {
    const font = resources.math();
    const { size, color, spaceBefore = SPACE, spaceAfter = SPACE } = style;
    let box = layoutFormula(font, display(block, values), size, 'display', block.id);
    if (box.width > width && width > 0) {
      // Smaller to fit, as far as it stays readable.
      const scale = width / box.width;
      if (scale < LEAST_SCALE) {
        throw renderError('render.text', block.id, 'The formula is far wider than its room.');
      }
      box = layoutFormula(font, display(block, values), size * scale, 'display', block.id);
    }
    const height = spaceBefore + box.ascent + box.descent + spaceAfter;
    return {
      id: block.id,
      type: 'formula',
      kind: 'atomic',
      x: 0,
      y: 0,
      width,
      height,
      content: {
        box,
        fontId: font.id,
        color,
        x: Math.max(0, (width - box.width) / 2),
        baseline: spaceBefore + box.ascent,
      },
      children: [],
      breaks: [],
      keep: {},
      source: { blockId: block.id, path: block.id },
    };
  },
  draw({ content }, { origin, emit }) {
    if (!content) return;
    const { box, fontId, color } = content;
    const at = { fontId, color, x: origin.x + content.x, baseline: origin.y + content.baseline };
    for (const command of mathCommands(box, at)) emit(command);
  },
  tags: () => 'Formula',
  // Read out as spoken math (adr/0120); a formula that cannot be read never gets this far. A bound
  // formula's text is not known here, so it reads as a formula.
  alt(block) {
    if (block.binding !== undefined) return 'Formula';
    const parsed = parseLatex(formulaLatex(block.latex, block.mode));
    return parsed.ok ? speakMath(parsed.tree) : block.latex;
  },
};

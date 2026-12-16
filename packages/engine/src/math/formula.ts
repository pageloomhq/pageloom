// A formula from its stored LaTeX to a box (adr/0117): parsed, checked and laid out once for each font,
// size and style, so that a formula repeated in a table or measured again costs a lookup.
import { type FormulaMode, parseLatex } from '@pageloom/core';
import { renderError } from '../render/error';
import type { MathFont } from './font';
import { layoutMath, type MathBox } from './layout';

/** Formulas kept for each font; past this the oldest are dropped. */
const MOST_KEPT = 2000;
const kept = new WeakMap<MathFont, Map<string, MathBox>>();

/** The LaTeX a formula's stored text stands for: chemistry is the inside of `\ce{…}`. */
export const formulaLatex = (latex: string, mode: FormulaMode) =>
  mode === 'chem' ? `\\ce{${latex}}` : latex;

/** Why a formula cannot be read, with the position in its own text, or undefined. */
export function formulaProblem(
  latex: string,
  mode: FormulaMode,
): { position: number; message: string } | undefined {
  const parsed = parseLatex(formulaLatex(latex, mode));
  if (parsed.ok) return undefined;
  const shift = mode === 'chem' ? 4 : 0;
  return { position: Math.max(0, parsed.error.position - shift), message: parsed.error.message };
}

/**
 * The formula's box at `size` points. A formula that cannot be read throws `math.parse_error` with
 * the path; plugins check formulas first, so this is for text that came from data.
 */
export function layoutFormula(
  font: MathFont,
  formula: { latex: string; mode: FormulaMode },
  size: number,
  style: 'display' | 'text',
  path?: string,
): MathBox {
  const key = JSON.stringify([formula.mode, formula.latex, size, style]);
  let boxes = kept.get(font);
  if (!boxes) {
    boxes = new Map();
    kept.set(font, boxes);
  }
  const found = boxes.get(key);
  if (found) return found;
  const parsed = parseLatex(formulaLatex(formula.latex, formula.mode));
  if (!parsed.ok) {
    const problem = formulaProblem(formula.latex, formula.mode);
    throw renderError(
      'math.parse_error',
      path,
      `${problem?.message ?? parsed.error.message} (at ${problem?.position ?? 0})`,
    );
  }
  const box = layoutMath(parsed.tree, { font, size, style });
  if (boxes.size >= MOST_KEPT) boxes.delete(boxes.keys().next().value as string);
  boxes.set(key, box);
  return box;
}

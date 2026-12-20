// The formula editor's view of the math tree (4.9; docs/specs/math-chem-design.md, section 7): row keys
// shared with the engine worker, which marks caret places under them, and hit testing on those marks.
import {
  type Block,
  type MathCursor,
  type MathPath,
  type MathRow,
  mathSlots,
  type TemplateDocument,
  walkTemplate,
} from '@pageloom/core';

/** A row's key: its path as `node.slot` steps joined by `/`; the root is ''. */
export const pathKey = (path: MathPath) => path.map(([node, slot]) => `${node}.${slot}`).join('/');

export function keyPath(key: string): MathPath {
  if (key === '') return [];
  return key.split('/').map((step) => {
    const [node, slot] = step.split('.').map(Number);
    return [node ?? 0, slot ?? 0] as const;
  });
}

/** Every row of the tree under its key. */
export function rowKeys(tree: MathRow): Map<MathRow, string> {
  const keys = new Map<MathRow, string>();
  const walk = (row: MathRow, path: MathPath) => {
    keys.set(row, pathKey(path));
    row.items.forEach((node, i) => {
      for (const [s, slot] of mathSlots(node).entries()) walk(slot, [...path, [i, s]]);
    });
  };
  walk(tree, []);
  return keys;
}

/** A caret place (or, with `index` -1, a row's box) in points from the drawing's top-left corner. */
export interface FormulaMark {
  row: string;
  index: number;
  x: number;
  top: number;
  bottom: number;
  width?: number;
}

/** The caret's mark, if the drawing has it. */
export const caretMark = (
  marks: readonly FormulaMark[],
  cursor: { path: MathPath; index: number },
) => {
  const key = pathKey(cursor.path);
  return marks.find((mark) => mark.row === key && mark.index === cursor.index);
};

/** A row's box. */
export const rowBox = (marks: readonly FormulaMark[], key: string) =>
  marks.find((mark) => mark.row === key && mark.index === -1);

/**
 * The cursor for a click at (x, y): the innermost row whose box holds the point (else the root), at
 * its nearest caret place.
 */
export function hitFormula(marks: readonly FormulaMark[], x: number, y: number): MathCursor {
  let best: FormulaMark | undefined;
  for (const mark of marks) {
    if (mark.index !== -1) continue;
    const width = mark.width ?? 0;
    const pad = 1;
    if (x < mark.x - pad || x > mark.x + width + pad || y < mark.top - pad || y > mark.bottom + pad)
      continue;
    // Deeper rows have longer keys; among rows at one depth, the narrower is inside.
    const depth = (key: string) => (key === '' ? 0 : key.split('/').length);
    if (
      !best ||
      depth(mark.row) > depth(best.row) ||
      (depth(mark.row) === depth(best.row) && width < (best.width ?? 0))
    ) {
      best = mark;
    }
  }
  const row = best?.row ?? '';
  let index = 0;
  let distance = Number.POSITIVE_INFINITY;
  for (const mark of marks) {
    if (mark.row !== row || mark.index < 0) continue;
    const d = Math.abs(mark.x - x);
    if (d < distance) {
      distance = d;
      index = mark.index;
    }
  }
  return { path: keyPath(row), index };
}

export function blockById(template: TemplateDocument, id: string): Block | undefined {
  let found: Block | undefined;
  walkTemplate(template, (node) => {
    if (!found && node.kind === 'Block' && node.value.id === id) found = node.value;
  });
  return found;
}

// ---- Chemistry (4.9d): the caret steps over the source by formatted token, as in the prototype.

const isAsciiLetter = (c: string | undefined) =>
  c !== undefined && ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z'));

/** The end of a `{…}` group starting at `at` (which is `{`), or the text's end. */
function groupEnd(text: string, at: number): number {
  const close = text.indexOf('}', at);
  return close < 0 ? text.length : close + 1;
}

/**
 * Caret places in mhchem source: an arrow with its `[above][below]` conditions, a charge or isotope
 * script, a state such as `(aq)` and a `\command` are one step each; anything else is one character.
 */
export function chemBoundaries(text: string): number[] {
  const out = [0];
  let i = 0;
  while (i < text.length) {
    let next = i + 1;
    const arrow = ['<=>', '<->', '->', '<-'].find((a) => text.startsWith(a, i));
    if (arrow) {
      next = i + arrow.length;
      for (let n = 0; n < 2 && text[next] === '['; n++) {
        const close = text.indexOf(']', next);
        if (close < 0) break;
        next = close + 1;
      }
    } else if (text[i] === '^' || text[i] === '_') {
      if (text[i + 1] === '{') next = groupEnd(text, i + 1);
      else {
        next = i + 1;
        while (next < text.length && '0123456789+-IVX'.includes(text[next] as string)) next++;
      }
    } else if (text[i] === '(') {
      const state = ['(aq)', '(s)', '(l)', '(g)'].find((s) => text.startsWith(s, i));
      if (state) next = i + state.length;
    } else if (text[i] === '\\') {
      next = i + 1;
      while (isAsciiLetter(text[next])) next++;
      if (next === i + 1) next = Math.min(text.length, i + 2);
    } else {
      const code = text.codePointAt(i) ?? 0;
      next = i + (code > 0xffff ? 2 : 1);
    }
    i = Math.min(text.length, next);
    out.push(i);
  }
  return out;
}

/** The caret place before or after `at`, by token. */
export function chemStep(text: string, at: number, dir: -1 | 1): number {
  const places = chemBoundaries(text);
  if (dir < 0) return places.filter((p) => p < at).at(-1) ?? 0;
  return places.find((p) => p > at) ?? text.length;
}

/** Elements by atomic number (index + 1). */
export const ELEMENTS =
  'H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At Rn Fr Ra Ac Th Pa U Np Pu Am Cm Bk Cf Es Fm Md No Lr Rf Db Sg Bh Hs Mt Ds Rg Cn Nh Fl Mc Lv Ts Og'.split(
    ' ',
  );

/** Row and column (from 1) of an element in the periodic table; lanthanides and actinides in rows 9 and 10. */
export function elementCell(z: number): [row: number, col: number] {
  if (z === 1) return [1, 1];
  if (z === 2) return [1, 18];
  if (z <= 4) return [2, z - 2];
  if (z <= 10) return [2, z + 8];
  if (z <= 12) return [3, z - 10];
  if (z <= 18) return [3, z];
  if (z <= 36) return [4, z - 18];
  if (z <= 54) return [5, z - 36];
  if (z <= 56) return [6, z - 54];
  if (z <= 71) return [9, z - 54];
  if (z <= 86) return [6, z - 68];
  if (z <= 88) return [7, z - 86];
  if (z <= 103) return [10, z - 86];
  return [7, z - 100];
}

/** The element whose cell is nearest to (row, col) going in one direction, for arrow keys in the table. */
export function elementNear(z: number, dRow: number, dCol: number): number {
  const [row, col] = elementCell(z);
  let best = z;
  let score = Number.POSITIVE_INFINITY;
  for (let other = 1; other <= ELEMENTS.length; other++) {
    const [r, c] = elementCell(other);
    const along = dRow !== 0 ? (r - row) * dRow : (c - col) * dCol;
    if (along <= 0) continue;
    const across = dRow !== 0 ? Math.abs(c - col) : Math.abs(r - row);
    // Left and right stay in the row; up and down take the nearest column.
    if (dRow === 0 && r !== row) continue;
    const s = along * 10 + across * 11;
    if (s < score) {
      score = s;
      best = other;
    }
  }
  return best;
}

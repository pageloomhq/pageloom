// Structural editing of the math tree (docs/specs/math-chem-design.md, section 7; adr/0158). Every
// command is a pure function from an edit (tree and cursor) to a new edit; the tree is never changed in
// place, so the studio keeps whole edits as its undo history. A command that does not apply returns the
// edit it was given.
import { parseLatex } from './parse';
import {
  ACCENT_ALIASES,
  ACCENTS,
  ASCII_CHARS,
  BIG_OPS,
  FUNCTION_SET,
  MATRIX_KINDS,
  MOST_DEPTH,
  RESERVED,
  SYMBOL_SET,
} from './symbols';
import {
  type AccentKind,
  type BigOpName,
  type Delim,
  type MathNode,
  type MathRow,
  type MatrixKind,
  slots,
} from './types';

/** Where a row sits: for each level, the node's index in its row and the slot's index in the node. */
export type MathPath = readonly (readonly [node: number, slot: number])[];

export interface MathCursor {
  path: MathPath;
  /** The caret's position in the row: before item `index`. */
  index: number;
  /** The other end of a selection in the same row; none or equal to `index` is no selection. */
  anchor?: number;
}

export interface MathEdit {
  tree: MathRow;
  cursor: MathCursor;
}

/** The editor makes grids up to this size; LaTeX may hold larger ones (`MOST_MATRIX_SIDE`). */
export const MOST_EDITOR_MATRIX_SIDE = 10;

export type MathTemplate =
  | 'frac'
  | 'sup'
  | 'sub'
  | 'square'
  | 'sqrt'
  | 'root'
  | 'paren'
  | 'bracket'
  | 'brace'
  | 'abs'
  | 'norm'
  | 'cases'
  | 'aligned'
  | 'matrix'
  | BigOpName
  | `accent:${AccentKind}`;

const ACCENT_SET = new Set<string>(ACCENTS);
const BIG_OP_SET = new Set<string>(BIG_OPS);
const MATRIX_SET = new Set<string>(MATRIX_KINDS);
const empty = (): MathRow => ({ items: [] });

export const startEdit = (tree: MathRow = empty()): MathEdit => ({
  tree,
  cursor: { path: [], index: tree.items.length },
});

// ---------------------------------------------------------------- tree access

export function rowAt(tree: MathRow, path: MathPath): MathRow | undefined {
  let row: MathRow | undefined = tree;
  for (const [i, s] of path) {
    const node: MathNode | undefined = row?.items[i];
    row = node ? slots(node)[s] : undefined;
  }
  return row;
}

/** The node that holds the cursor's row, and which slot the row is. */
function parentOf(tree: MathRow, path: MathPath) {
  const last = path.at(-1);
  if (!last) return undefined;
  const outer = path.slice(0, -1);
  const row = rowAt(tree, outer) as MathRow;
  const node = row.items[last[0]] as MathNode;
  return { path: outer, row, node, index: last[0], slot: last[1] };
}

function withSlot(node: MathNode, slot: number, row: MathRow): MathNode {
  switch (node.t) {
    case 'frac':
      return slot === 0 ? { ...node, num: row } : { ...node, den: row };
    case 'sup':
    case 'sub':
    case 'sqrt':
    case 'accent':
    case 'delim':
      return { ...node, body: row };
    case 'root':
      return slot === 0 ? { ...node, index: row } : { ...node, body: row };
    case 'bigop':
      return slot === 0 ? { ...node, lower: row } : { ...node, upper: row };
    case 'matrix':
      return { ...node, cells: node.cells.map((cell, i) => (i === slot ? row : cell)) };
    default:
      return node;
  }
}

/** The tree with the row at `path` replaced. */
function updateRow(tree: MathRow, path: MathPath, change: (row: MathRow) => MathRow): MathRow {
  const [first, ...rest] = path;
  if (!first) return change(tree);
  const [i, s] = first;
  const node = tree.items[i];
  if (!node) return tree;
  const inner = slots(node)[s];
  if (!inner) return tree;
  const items = tree.items.slice();
  items[i] = withSlot(node, s, updateRow(inner, rest, change));
  return { items };
}

function updateNode(tree: MathRow, path: MathPath, index: number, node: MathNode): MathRow {
  return updateRow(tree, path, (row) => {
    const items = row.items.slice();
    items[index] = node;
    return { items };
  });
}

const at = (path: MathPath, index: number, anchor?: number): MathCursor =>
  anchor === undefined || anchor === index ? { path, index } : { path, index, anchor };

const current = (e: MathEdit): MathRow => rowAt(e.tree, e.cursor.path) ?? e.tree;

// ---------------------------------------------------------------- selection

/** The selected range in the cursor's row, or undefined. */
export function selection(e: MathEdit): readonly [number, number] | undefined {
  const { anchor, index } = e.cursor;
  if (anchor === undefined || anchor === index) return undefined;
  return [Math.min(anchor, index), Math.max(anchor, index)];
}

/** Selects items `from` to `to` of the cursor's row; the caret goes to `to`. */
export function selectRange(e: MathEdit, from: number, to: number): MathEdit {
  const length = current(e).items.length;
  const clamp = (n: number) => Math.max(0, Math.min(length, n));
  return { ...e, cursor: at(e.cursor.path, clamp(to), clamp(from)) };
}

/** Shift with an arrow, Home or End: grows or shrinks the selection in the cursor's row. */
export function extendSelection(e: MathEdit, to: 'left' | 'right' | 'start' | 'end'): MathEdit {
  const { index, anchor = index } = e.cursor;
  const length = current(e).items.length;
  const next = to === 'left' ? index - 1 : to === 'right' ? index + 1 : to === 'start' ? 0 : length;
  return selectRange(e, anchor, next);
}

const collapse = (e: MathEdit): MathEdit =>
  e.cursor.anchor === undefined ? e : { ...e, cursor: at(e.cursor.path, e.cursor.index) };

/** Removes the selection; returns the edit with the caret where it was, and the removed items. */
function take(e: MathEdit): { edit: MathEdit; taken: MathNode[] } {
  const range = selection(e);
  if (!range) return { edit: collapse(e), taken: [] };
  const [from, to] = range;
  const taken = current(e).items.slice(from, to);
  const tree = updateRow(e.tree, e.cursor.path, (row) => ({
    items: [...row.items.slice(0, from), ...row.items.slice(to)],
  }));
  return { edit: { tree, cursor: at(e.cursor.path, from) }, taken };
}

export const deleteSelection = (e: MathEdit): MathEdit => take(e).edit;

/** The selection as a tree of its own (for copying), or undefined. */
export function selectedTree(e: MathEdit): MathRow | undefined {
  const range = selection(e);
  return range ? { items: current(e).items.slice(...range) } : undefined;
}

// ---------------------------------------------------------------- inserting

const tooDeep = (e: MathEdit) => e.cursor.path.length + 1 >= MOST_DEPTH / 2;

/**
 * Puts nodes at the caret, replacing any selection. With `enter`, the caret goes into slot `slot` of
 * the inserted node at `node` (an index into `nodes`), at its start; else after the nodes.
 */
function insert(
  e: MathEdit,
  nodes: readonly MathNode[],
  enter?: { node: number; slot: number; end?: boolean },
): MathEdit {
  const { edit } = take(e);
  const { path, index } = edit.cursor;
  const tree = updateRow(edit.tree, path, (row) => ({
    items: [...row.items.slice(0, index), ...nodes, ...row.items.slice(index)],
  }));
  if (enter) {
    const node = nodes[enter.node];
    const slot = node && slots(node)[enter.slot];
    if (slot) {
      return {
        tree,
        cursor: at([...path, [index + enter.node, enter.slot]], enter.end ? slot.items.length : 0),
      };
    }
  }
  return { tree, cursor: at(path, index + nodes.length) };
}

const charAllowed = (ch: string) => {
  if ([...ch].length !== 1 || ch === '{' || ch === '}') return [...ch].length === 1;
  const code = ch.codePointAt(0) as number;
  if (RESERVED.has(ch) || code <= 0x20) return false;
  return code >= 0x80 || ASCII_CHARS.has(ch);
};

/** Types one character: `*` is a centre dot; characters LaTeX reserves are refused. */
export function insertChar(e: MathEdit, ch: string): MathEdit {
  if (ch === '*') return insert(e, [{ t: 'sym', name: 'cdot' }]);
  if (!charAllowed(ch)) return e;
  return insert(e, [{ t: 'char', v: ch }]);
}

/** A symbol or Greek letter (`alpha`, `pm` …) or a function name (`sin` …). */
export function insertSymbol(e: MathEdit, name: string): MathEdit {
  if (SYMBOL_SET.has(name)) return insert(e, [{ t: 'sym', name }]);
  if (FUNCTION_SET.has(name)) return insert(e, [{ t: 'fn', name }]);
  return e;
}

const DELIMS: Record<string, [Delim, Delim]> = {
  paren: ['(', ')'],
  bracket: ['[', ']'],
  brace: ['{', '}'],
  abs: ['|', '|'],
  norm: ['‖', '‖'],
};

function grid(kind: MatrixKind, rows: number, cols: number): MathNode {
  return { t: 'matrix', kind, rows, cols, cells: Array.from({ length: rows * cols }, empty) };
}

/** Wraps the selection in a node with one body slot, or inserts the node empty and enters it. */
function wrapOrInsert(e: MathEdit, make: (body: MathRow) => MathNode, slot = 0): MathEdit {
  if (tooDeep(e)) return e;
  const { edit, taken } = take(e);
  if (taken.length > 0) return insert(edit, [make({ items: taken })]);
  return insert(edit, [make(empty())], { node: 0, slot });
}

/** Inserts a structure; a selection goes into its first slot where it has one to hold it. */
export function insertTemplate(e: MathEdit, kind: MathTemplate): MathEdit {
  if (tooDeep(e)) return e;
  if (kind.startsWith('accent:')) {
    const accent = kind.slice(7);
    if (!ACCENT_SET.has(accent)) return e;
    return wrapOrInsert(e, (body) => ({ t: 'accent', kind: accent as AccentKind, body }));
  }
  const delims = DELIMS[kind];
  if (delims) {
    const [left, right] = delims;
    return wrapOrInsert(e, (body) => ({ t: 'delim', left, right, body }));
  }
  if (BIG_OP_SET.has(kind)) {
    const op: MathNode = { t: 'bigop', name: kind as BigOpName, lower: empty(), upper: empty() };
    return insert(e, [op], { node: 0, slot: 0 });
  }
  switch (kind) {
    case 'frac':
      return makeFraction(e);
    case 'sup':
    case 'sub':
      return insert(e, [{ t: kind, body: empty() }], { node: 0, slot: 0 });
    case 'square':
      return insert(e, [{ t: 'sup', body: { items: [{ t: 'char', v: '2' }] } }]);
    case 'sqrt':
      return wrapOrInsert(e, (body) => ({ t: 'sqrt', body }));
    case 'root': {
      const { edit, taken } = take(e);
      const node: MathNode = { t: 'root', index: empty(), body: { items: taken } };
      return insert(edit, [node], { node: 0, slot: 0 });
    }
    case 'cases':
      return insert(e, [grid('cases', 2, 2)], { node: 0, slot: 0 });
    case 'aligned':
      return insert(e, [grid('aligned', 1, 2)], { node: 0, slot: 0 });
    case 'matrix':
      return insertMatrix(e, 2, 2, 'pmatrix');
  }
  return e;
}

/** A matrix of the given size (clamped to 1 … 10), the caret in its first cell. */
export function insertMatrix(e: MathEdit, rows: number, cols: number, kind: MatrixKind): MathEdit {
  if (tooDeep(e) || !MATRIX_SET.has(kind)) return e;
  const side = (n: number) =>
    Math.max(1, Math.min(MOST_EDITOR_MATRIX_SIDE, Math.floor(Number.isFinite(n) ? n : 1)));
  return insert(e, [grid(kind, side(rows), side(cols))], { node: 0, slot: 0 });
}

const isRunAtom = (node: MathNode | undefined): boolean =>
  node !== undefined &&
  ((node.t === 'char' &&
    ((node.v >= 'a' && node.v <= 'z') ||
      (node.v >= 'A' && node.v <= 'Z') ||
      (node.v >= '0' && node.v <= '9') ||
      node.v === '.')) ||
    node.t === 'sym' ||
    node.t === 'sup' ||
    node.t === 'sub');

const STRUCTURES = new Set(['frac', 'sqrt', 'root', 'delim', 'matrix', 'accent', 'bigop']);

/**
 * `/`: a fraction whose numerator is the selection, else the run of letters, digits, symbols and
 * scripts before the caret, else the one structure before it. The caret goes to the denominator; with
 * nothing to take, to the empty numerator.
 */
export function makeFraction(e: MathEdit): MathEdit {
  if (tooDeep(e)) return e;
  const range = selection(e);
  let from: number;
  let to: number;
  if (range) [from, to] = range;
  else {
    const items = current(e).items;
    to = e.cursor.index;
    from = to;
    while (from > 0 && isRunAtom(items[from - 1])) from--;
    if (from === to && from > 0 && STRUCTURES.has(items[from - 1]?.t ?? '')) from--;
  }
  const { edit, taken } = take(selectRange(e, from, to));
  const frac: MathNode = { t: 'frac', num: { items: taken }, den: empty() };
  return insert(edit, [frac], { node: 0, slot: taken.length > 0 ? 1 : 0 });
}

/** `wrapSelection(kind)`: the selection becomes the first slot of a new structure. */
export function wrapSelection(e: MathEdit, kind: MathTemplate): MathEdit {
  if (!selection(e)) return e;
  if (kind === 'frac') return makeFraction(e);
  return insertTemplate(e, kind);
}

/** `\name` typed in the editor: a symbol, function, structure, accent or grid; else its letters. */
export function insertCommand(e: MathEdit, name: string): MathEdit {
  if (SYMBOL_SET.has(name) || FUNCTION_SET.has(name)) return insertSymbol(e, name);
  if (BIG_OP_SET.has(name)) return insertTemplate(e, name as BigOpName);
  const accent = ACCENT_SET.has(name) ? name : ACCENT_ALIASES.get(name);
  if (accent) return insertTemplate(e, `accent:${accent as AccentKind}`);
  if (name === 'frac')
    return insert(e, [{ t: 'frac', num: empty(), den: empty() }], { node: 0, slot: 0 });
  if (name === 'sqrt') return insertTemplate(e, 'sqrt');
  if (name === 'root' || name === 'nthroot') return insertTemplate(e, 'root');
  if (name === 'cases' || name === 'aligned') return insertTemplate(e, name);
  if (MATRIX_SET.has(name)) return insertMatrix(e, 2, 2, name as MatrixKind);
  let out = e;
  for (const ch of name) out = insertChar(out, ch);
  return out;
}

/** Pasted LaTeX, parsed and inserted at the caret; text that does not parse changes nothing. */
export function insertLatex(e: MathEdit, latex: string): { edit: MathEdit; error?: string } {
  const parsed = parseLatex(latex);
  if (!parsed.ok) return { edit: e, error: parsed.error.message };
  if (parsed.tree.items.length === 0) return { edit: e };
  return { edit: insert(e, parsed.tree.items) };
}

// ---------------------------------------------------------------- moving

const enterAt = (path: MathPath, index: number, slot: number, row: MathRow, end: boolean) =>
  at([...path, [index, slot]], end ? row.items.length : 0);

/** ← : by one atom, into the last slot of a structure before the caret, out of a slot at its start. */
export function moveLeft(e: MathEdit): MathEdit {
  const range = selection(e);
  if (range) return { ...e, cursor: at(e.cursor.path, range[0]) };
  const { path, index } = e.cursor;
  if (index > 0) {
    const node = current(e).items[index - 1] as MathNode;
    const inner = slots(node);
    const last = inner.at(-1);
    if (last) return { ...e, cursor: enterAt(path, index - 1, inner.length - 1, last, true) };
    return { ...e, cursor: at(path, index - 1) };
  }
  const parent = parentOf(e.tree, path);
  if (!parent) return e;
  const before = slots(parent.node)[parent.slot - 1];
  if (before)
    return { ...e, cursor: enterAt(parent.path, parent.index, parent.slot - 1, before, true) };
  return { ...e, cursor: at(parent.path, parent.index) };
}

/** → : by one atom, into the first slot of a structure after the caret, out of a slot at its end. */
export function moveRight(e: MathEdit): MathEdit {
  const range = selection(e);
  if (range) return { ...e, cursor: at(e.cursor.path, range[1]) };
  const { path, index } = e.cursor;
  const row = current(e);
  if (index < row.items.length) {
    const node = row.items[index] as MathNode;
    const first = slots(node)[0];
    if (first) return { ...e, cursor: enterAt(path, index, 0, first, false) };
    return { ...e, cursor: at(path, index + 1) };
  }
  const parent = parentOf(e.tree, path);
  if (!parent) return e;
  const after = slots(parent.node)[parent.slot + 1];
  if (after)
    return { ...e, cursor: enterAt(parent.path, parent.index, parent.slot + 1, after, false) };
  return { ...e, cursor: at(parent.path, parent.index + 1) };
}

/** The slot above (−1) or below (+1) a slot of a node, if the node has one there. */
function verticalSlot(node: MathNode, slot: number, dir: -1 | 1): number | undefined {
  switch (node.t) {
    case 'frac':
    case 'root':
      return dir < 0 ? (slot === 1 ? 0 : undefined) : slot === 0 ? 1 : undefined;
    case 'bigop':
      return dir < 0 ? (slot === 0 ? 1 : undefined) : slot === 1 ? 0 : undefined;
    case 'matrix': {
      const next = slot + dir * node.cols;
      return next >= 0 && next < node.cells.length ? next : undefined;
    }
    default:
      return undefined;
  }
}

/** ↑ ↓ : numerator and denominator, limits, root index, matrix rows; through outer structures too. */
export function moveVertical(e: MathEdit, dir: -1 | 1): MathEdit {
  let path = e.cursor.path;
  while (path.length > 0) {
    const parent = parentOf(e.tree, path);
    if (!parent) break;
    const target = verticalSlot(parent.node, parent.slot, dir);
    if (target !== undefined) {
      const row = slots(parent.node)[target] as MathRow;
      const index =
        path === e.cursor.path ? Math.min(e.cursor.index, row.items.length) : row.items.length;
      return { ...e, cursor: at([...parent.path, [parent.index, target]], index) };
    }
    path = parent.path;
  }
  return collapse(e);
}

export const moveUp = (e: MathEdit) => moveVertical(e, -1);
export const moveDown = (e: MathEdit) => moveVertical(e, 1);

export const moveHome = (e: MathEdit): MathEdit => ({ ...e, cursor: at(e.cursor.path, 0) });
export const moveEnd = (e: MathEdit): MathEdit => ({
  ...e,
  cursor: at(e.cursor.path, current(e).items.length),
});

/** Escape: out of the current slot, after its structure. */
export function exitSlot(e: MathEdit): MathEdit {
  const parent = parentOf(e.tree, e.cursor.path);
  if (!parent) return collapse(e);
  return { ...e, cursor: at(parent.path, parent.index + 1) };
}

/** Tab: the next slot of the structure; after the last one, out of it. At the top, to the end. */
export function tabNext(e: MathEdit): MathEdit {
  const parent = parentOf(e.tree, e.cursor.path);
  if (!parent) return moveEnd(collapse(e));
  const next = slots(parent.node)[parent.slot + 1];
  if (next)
    return { ...e, cursor: enterAt(parent.path, parent.index, parent.slot + 1, next, false) };
  return exitSlot(e);
}

/** Shift+Tab: the previous slot (caret at its end); before the first one, out before the structure. */
export function tabPrev(e: MathEdit): MathEdit {
  const parent = parentOf(e.tree, e.cursor.path);
  if (!parent) return moveHome(collapse(e));
  const before = slots(parent.node)[parent.slot - 1];
  if (before)
    return { ...e, cursor: enterAt(parent.path, parent.index, parent.slot - 1, before, true) };
  return { ...e, cursor: at(parent.path, parent.index) };
}

/** `)` or `]`: at the end of matching brackets, leaves them; otherwise types the character. */
export function closeBracket(e: MathEdit, ch: ')' | ']'): MathEdit {
  const parent = parentOf(e.tree, e.cursor.path);
  if (
    parent?.node.t === 'delim' &&
    !selection(e) &&
    e.cursor.index === current(e).items.length &&
    parent.node.right === ch
  ) {
    return exitSlot(e);
  }
  return insertChar(e, ch);
}

// ---------------------------------------------------------------- deleting

const isEmpty = (node: MathNode) => {
  const inner = slots(node);
  return inner.length > 0 && inner.every((row) => row.items.length === 0);
};

function removeAt(e: MathEdit, path: MathPath, index: number): MathEdit {
  const tree = updateRow(e.tree, path, (row) => ({
    items: [...row.items.slice(0, index), ...row.items.slice(index + 1)],
  }));
  return { tree, cursor: at(path, index) };
}

/**
 * Backspace: deletes the selection or the atom before the caret. A filled structure before the caret is
 * entered (at the end of its last slot); an empty one is deleted. At the start of a slot, an empty
 * structure is deleted, else the caret moves to the previous slot or out before the structure.
 */
export function backspace(e: MathEdit): MathEdit {
  if (selection(e)) return deleteSelection(e);
  const { path, index } = e.cursor;
  if (index > 0) {
    const node = current(e).items[index - 1] as MathNode;
    const inner = slots(node);
    const last = inner.at(-1);
    if (last && !isEmpty(node)) {
      return { ...e, cursor: enterAt(path, index - 1, inner.length - 1, last, true) };
    }
    return removeAt(e, path, index - 1);
  }
  const parent = parentOf(e.tree, path);
  if (!parent) return e;
  if (isEmpty(parent.node)) return removeAt(e, parent.path, parent.index);
  return tabPrev(e);
}

/** Delete: the mirror of Backspace, after the caret. */
export function deleteForward(e: MathEdit): MathEdit {
  if (selection(e)) return deleteSelection(e);
  const { path, index } = e.cursor;
  const row = current(e);
  if (index < row.items.length) {
    const node = row.items[index] as MathNode;
    const first = slots(node)[0];
    if (first && !isEmpty(node)) return { ...e, cursor: enterAt(path, index, 0, first, false) };
    return removeAt(e, path, index);
  }
  const parent = parentOf(e.tree, path);
  if (!parent) return e;
  if (isEmpty(parent.node)) return removeAt(e, parent.path, parent.index);
  return tabNext(e);
}

// ---------------------------------------------------------------- grids

export interface MatrixAt {
  /** The row of the matrix node and its index there. */
  path: MathPath;
  index: number;
  node: Extract<MathNode, { t: 'matrix' }>;
  row: number;
  col: number;
}

/** The innermost matrix around the caret (also from inside a fraction in a cell), or undefined. */
export function matrixAt(e: MathEdit): MatrixAt | undefined {
  let path = e.cursor.path;
  while (path.length > 0) {
    const parent = parentOf(e.tree, path);
    if (!parent) return undefined;
    if (parent.node.t === 'matrix') {
      const { cols } = parent.node;
      return {
        path: parent.path,
        index: parent.index,
        node: parent.node,
        row: Math.floor(parent.slot / cols),
        col: parent.slot % cols,
      };
    }
    path = parent.path;
  }
  return undefined;
}

function setMatrix(
  e: MathEdit,
  m: MatrixAt,
  node: Extract<MathNode, { t: 'matrix' }>,
  row: number,
  col: number,
): MathEdit {
  const tree = updateNode(e.tree, m.path, m.index, node);
  const slot = row * node.cols + col;
  const cell = node.cells[slot] as MathRow;
  return { tree, cursor: at([...m.path, [m.index, slot]], cell.items.length) };
}

const linesOf = (node: Extract<MathNode, { t: 'matrix' }>) =>
  Array.from({ length: node.rows }, (_, r) => node.cells.slice(r * node.cols, (r + 1) * node.cols));

/** A row of empty cells before row `at`; the caret goes to it (column 0 in aligned equations). */
export function addRow(e: MathEdit, at: number): MathEdit {
  const m = matrixAt(e);
  if (!m || m.node.rows >= MOST_EDITOR_MATRIX_SIDE) return e;
  const where = Math.max(0, Math.min(m.node.rows, at));
  const fresh = Array.from({ length: m.node.cols }, empty);
  const cells = [
    ...m.node.cells.slice(0, where * m.node.cols),
    ...fresh,
    ...m.node.cells.slice(where * m.node.cols),
  ];
  const node = { ...m.node, rows: m.node.rows + 1, cells };
  return setMatrix(e, m, node, where, m.node.kind === 'aligned' ? 0 : m.col);
}

/** A column of empty cells before column `at`; the caret goes to it in the same row. */
export function addColumn(e: MathEdit, at: number): MathEdit {
  const m = matrixAt(e);
  if (!m || m.node.cols >= MOST_EDITOR_MATRIX_SIDE) return e;
  const where = Math.max(0, Math.min(m.node.cols, at));
  const cells = linesOf(m.node).flatMap((line) => [
    ...line.slice(0, where),
    empty(),
    ...line.slice(where),
  ]);
  const node = { ...m.node, cols: m.node.cols + 1, cells };
  return setMatrix(e, m, node, m.row, where);
}

/** Deletes the whole matrix; the caret goes where it stood. */
export function deleteMatrix(e: MathEdit): MathEdit {
  const m = matrixAt(e);
  return m ? removeAt(e, m.path, m.index) : e;
}

/** Deletes row `at`; deleting the last row deletes the matrix. */
export function deleteRow(e: MathEdit, at: number): MathEdit {
  const m = matrixAt(e);
  if (!m || at < 0 || at >= m.node.rows) return e;
  if (m.node.rows === 1) return deleteMatrix(e);
  const cells = linesOf(m.node)
    .filter((_, r) => r !== at)
    .flat();
  const node = { ...m.node, rows: m.node.rows - 1, cells };
  return setMatrix(e, m, node, Math.min(at, node.rows - 1), 0);
}

/** Deletes column `at`; deleting the last column deletes the matrix. */
export function deleteColumn(e: MathEdit, at: number): MathEdit {
  const m = matrixAt(e);
  if (!m || at < 0 || at >= m.node.cols) return e;
  if (m.node.cols === 1) return deleteMatrix(e);
  const cells = linesOf(m.node).flatMap((line) => line.filter((_, c) => c !== at));
  const node = { ...m.node, cols: m.node.cols - 1, cells };
  return setMatrix(e, m, node, 0, Math.min(at, node.cols - 1));
}

/** Changes the brackets (or cases, aligned) of the matrix around the caret; the caret stays. */
export function setMatrixKind(e: MathEdit, kind: MatrixKind): MathEdit {
  const m = matrixAt(e);
  if (!m || !MATRIX_SET.has(kind)) return e;
  return { ...e, tree: updateNode(e.tree, m.path, m.index, { ...m.node, kind }) };
}

/** Enter in a grid: a row below, same column. Outside a grid nothing happens. */
export const newGridRow = (e: MathEdit): MathEdit => {
  const m = matrixAt(e);
  return m ? addRow(e, m.row + 1) : e;
};

/** `&` in a grid: a column to the right. Outside a grid nothing happens. */
export const newGridColumn = (e: MathEdit): MathEdit => {
  const m = matrixAt(e);
  return m ? addColumn(e, m.col + 1) : e;
};

// ---------------------------------------------------------------- where the caret is

const SLOT_NAMES: Partial<Record<MathNode['t'], readonly string[]>> = {
  frac: ['numerator', 'denominator'],
  sup: ['superscript'],
  sub: ['subscript'],
  sqrt: ['square root'],
  root: ['root index', 'radicand'],
  delim: ['brackets'],
  bigop: ['lower limit', 'upper limit'],
  accent: ['accent'],
};

const NODE_NAMES: Partial<Record<MathNode['t'], string>> = {
  frac: 'Fraction',
  sup: 'Superscript',
  sub: 'Subscript',
  sqrt: 'Square root',
  root: 'Root',
  delim: 'Brackets',
  bigop: 'Operator',
  accent: 'Accent',
};

/** Where the caret is, for the status label and screen readers ("Fraction, denominator"). */
export function describeCursor(e: MathEdit): string {
  const range = selection(e);
  if (range) {
    return `${range[1] - range[0]} selected: type ( [ | or / or choose a structure to wrap it`;
  }
  const parent = parentOf(e.tree, e.cursor.path);
  if (!parent) return 'Formula';
  const { node, slot } = parent;
  if (node.t === 'matrix') {
    const line = Math.floor(slot / node.cols) + 1;
    const col = slot % node.cols;
    if (node.kind === 'aligned') {
      return `Aligned equations, line ${line}, ${col % 2 === 0 ? 'left side' : 'right side'}`;
    }
    if (node.kind === 'cases') return `Cases, row ${line}, ${col === 0 ? 'value' : 'condition'}`;
    return `Matrix ${node.rows} × ${node.cols}, row ${line}, column ${col + 1}`;
  }
  if (node.t === 'bigop') {
    return `${node.name === 'lim' ? 'Limit' : 'Operator'}, ${SLOT_NAMES.bigop?.[slot] ?? ''}`;
  }
  const name = NODE_NAMES[node.t] ?? 'Formula';
  const slotName = SLOT_NAMES[node.t]?.[slot];
  return slotName && slotName.toLowerCase() !== name.toLowerCase() ? `${name}, ${slotName}` : name;
}

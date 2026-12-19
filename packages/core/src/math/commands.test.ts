import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';
import {
  addColumn,
  addRow,
  backspace,
  closeBracket,
  deleteColumn,
  deleteForward,
  deleteMatrix,
  deleteRow,
  describeCursor,
  exitSlot,
  extendSelection,
  insertChar,
  insertCommand,
  insertLatex,
  insertMatrix,
  insertSymbol,
  insertTemplate,
  type MathEdit,
  makeFraction,
  matrixAt,
  moveDown,
  moveEnd,
  moveHome,
  moveLeft,
  moveRight,
  moveUp,
  newGridColumn,
  newGridRow,
  rowAt,
  selectedTree,
  selectRange,
  setMatrixKind,
  startEdit,
  tabNext,
  tabPrev,
  wrapSelection,
} from './commands';
import { parseLatex } from './parse';
import { serializeLatex } from './serialize';

const from = (latex: string): MathEdit => {
  const parsed = parseLatex(latex);
  if (!parsed.ok) throw new Error(parsed.error.message);
  return startEdit(parsed.tree);
};
const type = (e: MathEdit, text: string) => [...text].reduce(insertChar, e);
const tex = (e: MathEdit) => serializeLatex(e.tree);
/** The LaTeX with a caret mark `‸` where the cursor is (only at the top level or by row). */
const caretIn = (e: MathEdit) => {
  const row = rowAt(e.tree, e.cursor.path);
  if (!row) throw new Error('cursor outside the tree');
  return serializeLatex({ items: row.items.slice(0, e.cursor.index) });
};
const apply = (e: MathEdit, ...steps: ((e: MathEdit) => MathEdit)[]) =>
  steps.reduce((x, f) => f(x), e);

describe('typing (section 7.2)', () => {
  test('letters, digits and operators; * is a centre dot; reserved characters are refused', () => {
    const e = type(startEdit(), 'a+2=b<c>d,e!f|g-h*');
    expect(tex(e)).toBe('a+2=b<c>d,e!f|g-h\\cdot');
    expect(tex(type(e, '#%$~&^_\\ '))).toBe(tex(e));
    expect(tex(type(startEdit(), '{}'))).toBe('\\{\\}');
  });

  test('/ makes a fraction of the run before the caret and goes to the denominator', () => {
    let e = type(startEdit(), '1+2x');
    e = makeFraction(e);
    expect(tex(e)).toBe('1+\\frac{2x}{}');
    expect(describeCursor(e)).toBe('Fraction, denominator');
    e = type(e, 'y');
    expect(tex(e)).toBe('1+\\frac{2x}{y}');
    // Scripts and Greek belong to the run; a structure alone is taken whole.
    expect(tex(makeFraction(from('a+x^2\\alpha')))).toBe('a+\\frac{x^2\\alpha}{}');
    expect(tex(makeFraction(from('\\sqrt{2}')))).toBe('\\frac{\\sqrt{2}}{}');
    // Nothing to take: an empty fraction with the caret in the numerator.
    const empty = makeFraction(type(startEdit(), '+'));
    expect(tex(empty)).toBe('+\\frac{}{}');
    expect(describeCursor(empty)).toBe('Fraction, numerator');
  });

  test('^ and _ make scripts and enter them; Tab leaves', () => {
    let e = insertTemplate(type(startEdit(), 'x'), 'sup');
    e = type(e, '2');
    expect(describeCursor(e)).toBe('Superscript');
    e = insertTemplate(tabNext(e), 'sub');
    e = tabNext(type(e, 'i'));
    expect(tex(type(e, '+'))).toBe('x^2_i+');
    expect(tex(insertTemplate(type(startEdit(), 'y'), 'square'))).toBe('y^2');
  });

  test('( and [ make growing brackets; ) or ] at their end leaves them', () => {
    let e = insertTemplate(startEdit(), 'paren');
    e = closeBracket(type(e, 'a+b'), ')');
    e = type(e, 'c');
    expect(tex(e)).toBe('\\left( a+b \\right)c');
    e = insertTemplate(startEdit(), 'bracket');
    e = closeBracket(type(e, 'x'), ')');
    expect(tex(e)).toBe('\\left[ x) \\right]');
    expect(tex(closeBracket(startEdit(), ']'))).toBe(']');
  });

  test('\\name commands: Greek, symbols, functions, operators, structures, accents, grids', () => {
    let e = insertCommand(startEdit(), 'alpha');
    e = insertCommand(e, 'pm');
    e = insertCommand(e, 'sin');
    expect(tex(e)).toBe('\\alpha\\pm\\sin');
    expect(tex(insertCommand(startEdit(), 'sum'))).toBe('\\sum');
    expect(describeCursor(insertCommand(startEdit(), 'lim'))).toBe('Limit, lower limit');
    expect(tex(insertCommand(startEdit(), 'frac'))).toBe('\\frac{}{}');
    expect(tex(insertCommand(startEdit(), 'overline'))).toBe('\\bar{}');
    expect(tex(insertCommand(startEdit(), 'bmatrix'))).toBe(
      '\\begin{bmatrix} {} & {} \\\\ {} & {} \\end{bmatrix}',
    );
    expect(tex(insertCommand(startEdit(), 'nope'))).toBe('nope');
    expect(tex(insertSymbol(startEdit(), 'nope'))).toBe('');
  });

  test('← → move by atom, entering and leaving structures', () => {
    let e = from('a\\frac{b}{c}d');
    e = moveLeft(e); // before d
    expect(caretIn(e)).toBe('a\\frac{b}{c}');
    e = moveLeft(e); // end of the denominator
    expect(describeCursor(e)).toBe('Fraction, denominator');
    expect(caretIn(e)).toBe('c');
    e = apply(e, moveLeft, moveLeft); // start of den, then end of num
    expect(describeCursor(e)).toBe('Fraction, numerator');
    e = apply(e, moveLeft, moveLeft, moveLeft); // start of num, before the fraction, before a
    expect(e.cursor).toEqual({ path: [], index: 0 });
    expect(moveLeft(e)).toEqual(e);
    e = apply(e, moveRight, moveRight);
    expect(describeCursor(e)).toBe('Fraction, numerator');
    e = apply(e, moveRight, moveRight, moveRight, moveRight, moveRight);
    expect(e.cursor).toEqual({ path: [], index: 3 });
    expect(moveRight(e)).toEqual(e);
  });

  test('↑ ↓ move between numerator and denominator, limits, root index, and out of nesting', () => {
    let e = insertTemplate(type(startEdit(), 'x'), 'frac');
    expect(describeCursor(moveUp(e))).toBe('Fraction, numerator');
    expect(describeCursor(moveDown(moveUp(e)))).toBe('Fraction, denominator');
    e = insertTemplate(startEdit(), 'int');
    expect(describeCursor(moveUp(e))).toBe('Operator, upper limit');
    e = insertTemplate(startEdit(), 'root');
    expect(describeCursor(moveDown(e))).toBe('Root, radicand');
    // From a script inside a numerator, ↓ reaches the denominator.
    e = from('\\frac{x^{2}}{y}');
    e = {
      ...e,
      cursor: {
        path: [
          [0, 0],
          [1, 0],
        ],
        index: 1,
      },
    };
    expect(describeCursor(moveDown(e))).toBe('Fraction, denominator');
    expect(moveUp(from('x'))).toEqual(from('x'));
  });

  test('Tab, Shift+Tab: next or previous slot; out after the last', () => {
    let e = insertTemplate(startEdit(), 'root');
    expect(describeCursor(e)).toBe('Root, root index');
    e = tabNext(e);
    expect(describeCursor(e)).toBe('Root, radicand');
    expect(describeCursor(tabPrev(e))).toBe('Root, root index');
    e = tabNext(e);
    expect(e.cursor).toEqual({ path: [], index: 1 });
    expect(tabPrev(tabNext(from('ab')))).toEqual({ ...from('ab'), cursor: { path: [], index: 0 } });
    expect(describeCursor(exitSlot(insertTemplate(startEdit(), 'sqrt')))).toBe('Formula');
  });

  test('Backspace: atom before; enter a filled structure; delete an empty one', () => {
    expect(tex(backspace(from('ab')))).toBe('a');
    let e = backspace(from('x\\sqrt{2}'));
    expect(describeCursor(e)).toBe('Square root');
    e = backspace(e); // deletes 2
    expect(tex(e)).toBe('x\\sqrt{}');
    e = backspace(e); // empty structure at its start: deleted
    expect(tex(e)).toBe('x');
    expect(e.cursor).toEqual({ path: [], index: 1 });
    expect(tex(backspace(from('a\\frac{}{}')))).toBe('a');
    // At the start of a filled denominator: to the numerator's end.
    e = { ...from('\\frac{a}{b}'), cursor: { path: [[0, 1]], index: 0 } };
    expect(describeCursor(backspace(e))).toBe('Fraction, numerator');
    expect(backspace(startEdit())).toEqual(startEdit());
  });

  test('Delete: the mirror of Backspace', () => {
    const start = (latex: string) => ({ ...from(latex), cursor: { path: [], index: 0 } });
    expect(tex(deleteForward(start('ab')))).toBe('b');
    expect(describeCursor(deleteForward(start('\\sqrt{2}')))).toBe('Square root');
    expect(tex(deleteForward(start('\\sqrt{}x')))).toBe('x');
    expect(deleteForward(from('a')).tree).toEqual(from('a').tree);
  });

  test('Enter and & in a grid add a row and a column; outside a grid nothing', () => {
    let e = insertTemplate(startEdit(), 'matrix');
    e = newGridColumn(type(e, 'a'));
    expect(matrixAt(e)).toMatchObject({ row: 0, col: 1, node: { rows: 2, cols: 3 } });
    e = newGridRow(e);
    expect(matrixAt(e)).toMatchObject({ row: 1, col: 1, node: { rows: 3, cols: 3 } });
    expect(newGridRow(from('x'))).toEqual(from('x'));
    expect(newGridColumn(from('x'))).toEqual(from('x'));
  });

  test('Shift+arrows select in one row; typing replaces; ( [ | / and accents wrap', () => {
    let e = from('a+bc');
    e = apply(
      e,
      (x) => extendSelection(x, 'left'),
      (x) => extendSelection(x, 'left'),
    );
    expect(serializeLatex(selectedTree(e) ?? { items: [] })).toBe('bc');
    expect(describeCursor(e)).toMatch(/^2 selected/);
    expect(tex(type(e, 'z'))).toBe('a+z');
    expect(tex(wrapSelection(e, 'paren'))).toBe('a+\\left( bc \\right)');
    expect(tex(wrapSelection(e, 'abs'))).toBe('a+\\left| bc \\right|');
    expect(tex(wrapSelection(e, 'frac'))).toBe('a+\\frac{bc}{}');
    expect(tex(wrapSelection(e, 'sqrt'))).toBe('a+\\sqrt{bc}');
    expect(tex(wrapSelection(e, 'accent:hat'))).toBe('a+\\hat{bc}');
    expect(tex(wrapSelection(from('x'), 'sqrt'))).toBe('x');
    expect(tex(backspace(e))).toBe('a+');
    // Arrows collapse a selection to its side.
    expect(moveLeft(e).cursor).toEqual({ path: [], index: 2 });
    expect(moveRight(e).cursor).toEqual({ path: [], index: 4 });
    expect(extendSelection(from('ab'), 'start').cursor).toEqual({ path: [], index: 0, anchor: 2 });
    expect(selectRange(from('ab'), 0, 99).cursor).toEqual({ path: [], index: 2, anchor: 0 });
    expect(moveHome(from('ab')).cursor.index).toBe(0);
    expect(moveEnd(moveHome(from('ab'))).cursor.index).toBe(2);
  });

  test('pasted LaTeX is parsed into the tree; errors change nothing', () => {
    const { edit } = insertLatex(type(startEdit(), 'y='), '\\frac{1}{x}');
    expect(tex(edit)).toBe('y=\\frac{1}{x}');
    expect(edit.cursor).toEqual({ path: [], index: 3 });
    const bad = insertLatex(edit, '\\frac{1}');
    expect(bad.error).toBeDefined();
    expect(bad.edit).toBe(edit);
  });

  test('commands never change the tree they are given', () => {
    const e = from('\\frac{a}{b}+\\begin{pmatrix} 1 & 2 \\end{pmatrix}');
    const before = JSON.stringify(e);
    const inside = { ...e, cursor: { path: [[2, 0]] as const, index: 1 } };
    for (const step of [
      backspace,
      deleteForward,
      makeFraction,
      newGridRow,
      newGridColumn,
      deleteMatrix,
    ]) {
      step(inside);
      step(e);
    }
    insertChar(e, 'x');
    expect(JSON.stringify(e)).toBe(before);
  });
});

describe('matrices, cases and aligned equations (section 7.4)', () => {
  const grid = (rows: number, cols: number) => {
    let e = insertMatrix(startEdit(), rows, cols, 'pmatrix');
    // Fill row-major with letters a, b, c …
    for (let i = 0; i < rows * cols; i++) {
      e = tabNext(type(e, String.fromCharCode(97 + i)));
    }
    // Back into the first cell.
    return { ...e, cursor: { path: [[0, 0]] as const, index: 1 } } as MathEdit;
  };

  test('insertMatrix: size clamped to 1 … 10; caret in the first cell; kinds checked', () => {
    const e = insertMatrix(startEdit(), 3, 4, 'bmatrix');
    expect(matrixAt(e)).toMatchObject({
      row: 0,
      col: 0,
      node: { kind: 'bmatrix', rows: 3, cols: 4 },
    });
    expect(describeCursor(e)).toBe('Matrix 3 × 4, row 1, column 1');
    expect(matrixAt(insertMatrix(startEdit(), 99, 0, 'vmatrix'))?.node).toMatchObject({
      rows: 10,
      cols: 1,
    });
    expect(insertMatrix(startEdit(), 2, 2, 'nope' as 'matrix')).toEqual(startEdit());
  });

  test('Tab walks the cells row by row and leaves after the last; ← → wrap to the next row', () => {
    const e = grid(2, 2);
    expect(tex(e)).toBe('\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}');
    const right = apply(e, moveRight); // end of a -> start of b
    expect(matrixAt(right)).toMatchObject({ row: 0, col: 1 });
    const wrap = apply(right, moveRight, moveRight); // end of b -> start of c
    expect(matrixAt(wrap)).toMatchObject({ row: 1, col: 0 });
    expect(matrixAt(moveDown(e))).toMatchObject({ row: 1, col: 0 });
    expect(matrixAt(moveUp(moveDown(e)))).toMatchObject({ row: 0, col: 0 });
    expect(moveUp(e).cursor).toEqual(e.cursor);
  });

  test('row above, row below, column left, column right', () => {
    const e = grid(2, 2);
    const above = addRow(e, 0);
    expect(tex(above)).toBe('\\begin{pmatrix} {} & {} \\\\ a & b \\\\ c & d \\end{pmatrix}');
    expect(matrixAt(above)).toMatchObject({ row: 0, col: 0 });
    const below = addRow(e, 1);
    expect(tex(below)).toBe('\\begin{pmatrix} a & b \\\\ {} & {} \\\\ c & d \\end{pmatrix}');
    const left = addColumn(e, 0);
    expect(tex(left)).toBe('\\begin{pmatrix} {} & a & b \\\\ {} & c & d \\end{pmatrix}');
    const right = addColumn(e, 1);
    expect(tex(right)).toBe('\\begin{pmatrix} a & {} & b \\\\ c & {} & d \\end{pmatrix}');
    expect(matrixAt(right)).toMatchObject({ row: 0, col: 1 });
    // Not past 10.
    const big = insertMatrix(startEdit(), 10, 10, 'matrix');
    expect(addRow(big, 0)).toBe(big);
    expect(addColumn(big, 0)).toBe(big);
  });

  test('delete row, delete column; the last one deletes the matrix', () => {
    const e = grid(2, 3);
    expect(tex(deleteRow(e, 0))).toBe('\\begin{pmatrix} d & e & f \\end{pmatrix}');
    expect(tex(deleteColumn(e, 1))).toBe('\\begin{pmatrix} a & c \\\\ d & f \\end{pmatrix}');
    expect(tex(deleteRow(deleteRow(e, 0), 0))).toBe('');
    const oneCol = insertMatrix(startEdit(), 2, 1, 'pmatrix');
    const gone = deleteColumn(oneCol, 0);
    expect(tex(gone)).toBe('');
    expect(gone.cursor).toEqual({ path: [], index: 0 });
    expect(deleteRow(e, 5)).toBe(e);
  });

  test('bracket styles, cases and delete matrix; every action finds the matrix from deep inside', () => {
    let e = grid(2, 2);
    for (const kind of [
      'bmatrix',
      'vmatrix',
      'Bmatrix',
      'matrix',
      'cases',
      'aligned',
      'pmatrix',
    ] as const) {
      e = setMatrixKind(e, kind);
      expect(matrixAt(e)?.node.kind).toBe(kind);
    }
    expect(tex(deleteMatrix(e))).toBe('');
    // From inside a fraction in a cell.
    const deep = makeFraction(e);
    expect(describeCursor(deep)).toBe('Fraction, denominator');
    expect(matrixAt(deep)).toMatchObject({ row: 0, col: 0 });
    expect(matrixAt(addRow(deep, 1))?.node.rows).toBe(3);
  });

  test('cases and aligned equations: labels, and Enter starts a new line on the left side', () => {
    let e = insertTemplate(startEdit(), 'cases');
    expect(describeCursor(e)).toBe('Cases, row 1, value');
    expect(describeCursor(tabNext(e))).toBe('Cases, row 1, condition');
    e = insertTemplate(startEdit(), 'aligned');
    e = type(e, '2x');
    e = tabNext(e);
    expect(describeCursor(e)).toBe('Aligned equations, line 1, right side');
    e = type(e, '=4');
    e = newGridRow(e);
    expect(describeCursor(e)).toBe('Aligned equations, line 2, left side');
    e = tabNext(type(e, 'x'));
    e = type(e, '=2');
    expect(tex(e)).toBe('\\begin{aligned} 2x & =4 \\\\ x & =2 \\end{aligned}');
  });
});

describe('any sequence of commands', () => {
  const steps: [string, (e: MathEdit) => MathEdit][] = [
    ['x', (e) => insertChar(e, 'x')],
    ['2', (e) => insertChar(e, '2')],
    ['=', (e) => insertChar(e, '=')],
    ['alpha', (e) => insertSymbol(e, 'alpha')],
    ['/', makeFraction],
    ['^', (e) => insertTemplate(e, 'sup')],
    ['_', (e) => insertTemplate(e, 'sub')],
    ['(', (e) => insertTemplate(e, 'paren')],
    [')', (e) => closeBracket(e, ')')],
    ['sqrt', (e) => insertTemplate(e, 'sqrt')],
    ['root', (e) => insertTemplate(e, 'root')],
    ['sum', (e) => insertTemplate(e, 'sum')],
    ['hat', (e) => insertTemplate(e, 'accent:hat')],
    ['matrix', (e) => insertMatrix(e, 2, 3, 'bmatrix')],
    ['cases', (e) => insertTemplate(e, 'cases')],
    ['aligned', (e) => insertTemplate(e, 'aligned')],
    ['←', moveLeft],
    ['→', moveRight],
    ['↑', moveUp],
    ['↓', moveDown],
    ['Tab', tabNext],
    ['Shift+Tab', tabPrev],
    ['Esc', exitSlot],
    ['Backspace', backspace],
    ['Delete', deleteForward],
    ['Shift+←', (e) => extendSelection(e, 'left')],
    ['Shift+→', (e) => extendSelection(e, 'right')],
    ['Enter', newGridRow],
    ['&', newGridColumn],
    ['row-', (e) => deleteRow(e, matrixAt(e)?.row ?? 0)],
    ['col-', (e) => deleteColumn(e, matrixAt(e)?.col ?? 0)],
    ['vmatrix', (e) => setMatrixKind(e, 'vmatrix')],
  ];

  test('keep a valid cursor and a tree that round-trips through LaTeX', () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 0, max: steps.length - 1 }), { maxLength: 60 }),
        (picks) => {
          let e = startEdit();
          for (const pick of picks) {
            e = (steps[pick] as (typeof steps)[number])[1](e);
            const row = rowAt(e.tree, e.cursor.path);
            expect(row).toBeDefined();
            expect(e.cursor.index).toBeGreaterThanOrEqual(0);
            expect(e.cursor.index).toBeLessThanOrEqual(row?.items.length ?? 0);
            if (e.cursor.anchor !== undefined)
              expect(e.cursor.anchor).toBeLessThanOrEqual(row?.items.length ?? 0);
          }
          const parsed = parseLatex(serializeLatex(e.tree));
          expect(parsed.ok && parsed.tree).toEqual(e.tree);
        },
      ),
      { numRuns: 300 },
    );
  });
});

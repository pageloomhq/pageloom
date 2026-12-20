// A formula as presentation MathML (docs/specs/math-chem-design.md, section 7.6): the hidden mirror the
// studio's formula editor keeps beside its drawing, so screen readers with math support read the formula
// natively. Characters are the ones layout draws (atoms.ts).
import type { AccentKind, MathNode, MathRow } from '@pageloom/core';
import { BIG_OP_CODES, charAtom, delimiterCode, symbolAtom } from './atoms';

const xml = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const el = (tag: string, inner: string, attrs = '') => `<${tag}${attrs}>${inner}</${tag}>`;
const mrow = (inner: string) => el('mrow', inner);

const ACCENT_MARKS: Record<AccentKind, string> = {
  hat: 'ˆ',
  bar: '¯',
  vec: '→',
  dot: '˙',
  ddot: '¨',
  tilde: '˜',
};

const FENCES: Record<string, [string, string]> = {
  pmatrix: ['(', ')'],
  bmatrix: ['[', ']'],
  vmatrix: ['|', '|'],
  Bmatrix: ['{', '}'],
  cases: ['{', ''],
};

const ITALIC_VARIANTS: Record<number, number> = {
  120597: 0x2202,
  120598: 0x3f5,
  120599: 0x3d1,
  120600: 0x3f0,
  120601: 0x3d5,
  120602: 0x3f1,
  120603: 0x3d6,
};

/** Plain letters: MathML shows a one-letter `<mi>` in italic itself. */
function plain(code: number): string {
  if (code >= 0x1d6fc && code <= 0x1d714) return String.fromCodePoint(code - 0x1d6fc + 0x3b1);
  return String.fromCodePoint(ITALIC_VARIANTS[code] ?? code);
}

const isDigit = (v: string) => (v >= '0' && v <= '9') || v === '.';
const fence = (code: number | undefined) =>
  code === undefined ? '' : el('mo', xml(String.fromCodePoint(code)), ' fence="true"');

function base(node: MathNode): string {
  switch (node.t) {
    case 'char': {
      const atom = charAtom(node.v);
      if (isDigit(node.v)) return el('mn', node.v);
      if (atom.kind === 'ord' && node.v !== '|' && node.v !== '/' && node.v !== "'") {
        return el('mi', xml(node.v));
      }
      return el('mo', xml(String.fromCodePoint(atom.code)));
    }
    case 'sym': {
      const atom = symbolAtom(node.name);
      const text = xml(atom ? plain(atom.code) : node.name);
      return atom?.kind === 'ord' ? el('mi', text) : el('mo', text);
    }
    case 'fn':
      return el('mi', node.name);
    case 'text':
      return el('mtext', xml(node.v));
    case 'ce':
      return el('mtext', xml(node.text));
    case 'space':
      return '<mspace width="0.17em"/>';
    case 'frac':
      return el('mfrac', mrow(row(node.num)) + mrow(row(node.den)));
    case 'sqrt':
      return el('msqrt', row(node.body));
    case 'root':
      return el('mroot', mrow(row(node.body)) + mrow(row(node.index)));
    case 'accent':
      return el(
        'mover',
        mrow(row(node.body)) + el('mo', ACCENT_MARKS[node.kind]),
        ' accent="true"',
      );
    case 'delim':
      return mrow(
        fence(delimiterCode(node.left)) + row(node.body) + fence(delimiterCode(node.right)),
      );
    case 'bigop': {
      const op =
        node.name === 'lim'
          ? el('mi', 'lim')
          : el('mo', String.fromCodePoint(BIG_OP_CODES[node.name]));
      return limits(op, node.lower, node.upper, node.name === 'lim' || !node.name.includes('int'));
    }
    case 'matrix': {
      const lines = Array.from({ length: node.rows }, (_, r) =>
        el(
          'mtr',
          node.cells
            .slice(r * node.cols, (r + 1) * node.cols)
            .map((cell) => el('mtd', row(cell)))
            .join(''),
        ),
      ).join('');
      const align =
        node.kind === 'aligned'
          ? ` columnalign="${Array.from({ length: node.cols }, (_, c) => (c % 2 ? 'left' : 'right')).join(' ')}"`
          : node.kind === 'cases'
            ? ' columnalign="left"'
            : '';
      const table = el('mtable', lines, align);
      const [left, right] = FENCES[node.kind] ?? ['', ''];
      if (!left && !right) return table;
      return mrow(fence(delimiterCode(left)) + table + fence(delimiterCode(right)));
    }
    case 'sup':
    case 'sub':
      return scripted(
        '<mrow/>',
        node.t === 'sup' ? node.body : undefined,
        node.t === 'sub' ? node.body : undefined,
      );
  }
}

function limits(op: string, lower: MathRow, upper: MathRow, under: boolean): string {
  const low = lower.items.length > 0 ? mrow(row(lower)) : undefined;
  const up = upper.items.length > 0 ? mrow(row(upper)) : undefined;
  if (low && up) return el(under ? 'munderover' : 'msubsup', op + low + up);
  if (low) return el(under ? 'munder' : 'msub', op + low);
  if (up) return el(under ? 'mover' : 'msup', op + up);
  return op;
}

function scripted(b: string, sup: MathRow | undefined, sub: MathRow | undefined): string {
  if (sup && sub) return el('msubsup', b + mrow(row(sub)) + mrow(row(sup)));
  if (sup) return el('msup', b + mrow(row(sup)));
  if (sub) return el('msub', b + mrow(row(sub)));
  return b;
}

function row(r: MathRow): string {
  let out = '';
  const items = r.items;
  for (let i = 0; i < items.length; i++) {
    const node = items[i] as MathNode;
    // Digits and a decimal point together are one number.
    if (node.t === 'char' && isDigit(node.v)) {
      let text = node.v;
      while (items[i + 1]?.t === 'char' && isDigit((items[i + 1] as { v: string }).v)) {
        i++;
        text += (items[i] as { v: string }).v;
      }
      out += scriptsAfter(el('mn', text), items, i);
      i = skipScripts(items, i);
      continue;
    }
    if (node.t === 'sup' || node.t === 'sub') {
      out += base(node);
      continue;
    }
    if (node.t === 'bigop') {
      const [sup, sub] = following(items, i);
      out += base({
        ...node,
        upper: node.upper.items.length > 0 ? node.upper : (sup ?? node.upper),
        lower: node.lower.items.length > 0 ? node.lower : (sub ?? node.lower),
      });
      i = skipScripts(items, i);
      continue;
    }
    out += scriptsAfter(base(node), items, i);
    i = skipScripts(items, i);
  }
  return out;
}

/** The superscript and subscript right after item `i`, at most one of each. */
function following(
  items: readonly MathNode[],
  i: number,
): [MathRow | undefined, MathRow | undefined] {
  let sup: MathRow | undefined;
  let sub: MathRow | undefined;
  for (let j = i + 1; j < items.length; j++) {
    const next = items[j] as MathNode;
    if (next.t === 'sup' && !sup) sup = next.body;
    else if (next.t === 'sub' && !sub) sub = next.body;
    else break;
  }
  return [sup, sub];
}

function skipScripts(items: readonly MathNode[], i: number): number {
  let j = i;
  const [sup, sub] = following(items, i);
  j += (sup ? 1 : 0) + (sub ? 1 : 0);
  return j;
}

function scriptsAfter(b: string, items: readonly MathNode[], i: number): string {
  const [sup, sub] = following(items, i);
  return scripted(b, sup, sub);
}

/** The formula as a `<math>` element. */
export function mathToMathml(tree: MathRow, display = false): string {
  return el(
    'math',
    mrow(row(tree)),
    ` xmlns="http://www.w3.org/1998/Math/MathML"${display ? ' display="block"' : ''}`,
  );
}

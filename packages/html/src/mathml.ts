// MathML Core to canonical LaTeX (PR.11c, adr/0119): `<math>` is read into the math tree and stored as
// LaTeX like any other formula. Elements outside the subset are reported, and the formula falls back to
// its text.
import {
  type AccentKind,
  type BigOpName,
  type Delim,
  FUNCTIONS,
  type MathNode,
  type MathRow,
  MOST_DEPTH,
  type SpaceName,
  serializeLatex,
} from '@pageloom/core';
import { mathSymbolName } from '@pageloom/engine';
import type { ElementNode, Node } from './dom';
import { collapseSpaces } from './values';

export type MathmlResult =
  | { ok: true; latex: string; display: boolean }
  | { ok: false; problem: string; text: string };

class Unsupported extends Error {}

const FUNCTION_NAMES = new Set<string>(FUNCTIONS);
const BIG_OPS: Record<string, BigOpName> = {
  '∑': 'sum',
  '∏': 'prod',
  '∫': 'int',
  '∮': 'oint',
  '∬': 'iint',
  lim: 'lim',
};
const OPENING = new Set(['(', '[', '{', '|', '‖', '⟨']);
const CLOSING = new Set([')', ']', '}', '|', '‖', '⟩']);
/** Characters the parser reads as they are. */
const PLAIN = new Set([..."+-=<>()[]|,;.:!?'/*@"]);
/** Grouping elements whose children are simply a row. */
/** The marks `<mover>` puts over a formula, by the accent they are. */
const ACCENT_MARKS = new Map<string, AccentKind>([
  ...['^', 'ˆ', '\u0302'].map((m) => [m, 'hat'] as const),
  ...['¯', '‾', '_', '―', '\u0305'].map((m) => [m, 'bar'] as const),
  ...['→', '\u20d7'].map((m) => [m, 'vec'] as const),
  ...['˙', '.', '\u0307'].map((m) => [m, 'dot'] as const),
  ...['¨', '..', '\u0308'].map((m) => [m, 'ddot'] as const),
  ...['~', '˜', '\u0303'].map((m) => [m, 'tilde'] as const),
]);
const ROWS = new Set(['mrow', 'mstyle', 'mpadded', 'mphantom', 'menclose', 'math']);

const isLetter = (c: string) => (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z');
const isDigit = (c: string) => c >= '0' && c <= '9';
const row = (items: MathNode[]): MathRow => ({ items });
const elements = (nodes: readonly Node[]): ElementNode[] =>
  nodes.filter((node): node is ElementNode => node.kind === 'element');

/** All the text inside a node, spaces collapsed, as a browser without MathML would show it. */
export function mathText(node: Node): string {
  const text = (n: Node): string =>
    n.kind === 'text'
      ? n.text
      : n.tag === 'annotation' || n.tag === 'annotation-xml'
        ? ''
        : n.children.map(text).join('');
  return collapseSpaces(text(node)).trim();
}

const contentOf = (element: ElementNode) =>
  element.children
    .map((child) => (child.kind === 'text' ? child.text : mathText(child)))
    .join('')
    .trim();

/** One character as a node: a command where the character has one, else the character. */
function charNode(char: string): MathNode {
  if (char === '−') return { t: 'char', v: '-' };
  if (char === '⁡' || char === '⁢' || char === '⁣') return { t: 'space', name: ',' };
  const name = mathSymbolName(char);
  if (name) return { t: 'sym', name };
  if (isLetter(char) || isDigit(char) || PLAIN.has(char) || (char.codePointAt(0) ?? 0) > 0x7f) {
    return { t: 'char', v: char };
  }
  throw new Unsupported(`the character ${char}`);
}

class Reader {
  depth = 0;

  row(nodes: readonly Node[]): MathRow {
    return row(this.items(elements(nodes)));
  }

  /** The nodes of a row of elements, with fenced groups made into delimiters. */
  items(list: readonly ElementNode[]): MathNode[] {
    const first = list[0];
    const last = list.at(-1);
    const open = first?.tag === 'mo' ? contentOf(first) : '';
    const close = list.length > 1 && last?.tag === 'mo' ? contentOf(last) : '';
    // Brackets around a grid, fraction or root grow with it; `{` alone opens cases.
    if (list.length >= 2 && OPENING.has(open)) {
      const closed = CLOSING.has(close);
      const inside = list.slice(1, closed ? -1 : undefined);
      if (inside.some((element) => this.tall(element))) {
        const body = row(inside.flatMap((element) => this.node(element)));
        return [{ t: 'delim', left: open as Delim, right: (closed ? close : '') as Delim, body }];
      }
    }
    return list.flatMap((element) => this.node(element));
  }

  /** True where brackets around it should grow: grids, fractions and roots. */
  tall(element: ElementNode): boolean {
    if (['mtable', 'mfrac', 'msqrt', 'mroot', 'munderover'].includes(element.tag)) return true;
    return ROWS.has(element.tag) && elements(element.children).some((child) => this.tall(child));
  }

  one(element: ElementNode | undefined, what: string): MathRow {
    if (!element) throw new Unsupported(`${what} without its parts`);
    return row(this.node(element));
  }

  node(element: ElementNode): MathNode[] {
    if (++this.depth > MOST_DEPTH) throw new Unsupported('formulas nested this deeply');
    try {
      return this.read(element);
    } finally {
      this.depth--;
    }
  }

  read(element: ElementNode): MathNode[] {
    const parts = elements(element.children);
    const text = contentOf(element);
    switch (element.tag) {
      case 'semantics':
        return parts[0] ? this.node(parts[0]) : [];
      case 'annotation':
      case 'annotation-xml':
        return [];
      case 'mi': {
        if (text.length === 0) return [];
        const chars = [...text];
        const normal = element.attrs.get('mathvariant') === 'normal';
        if (chars.length === 1) {
          const char = chars[0] as string;
          return normal && isLetter(char) ? [{ t: 'text', v: char, font: 'rm' }] : [charNode(char)];
        }
        if (FUNCTION_NAMES.has(text)) return [{ t: 'fn', name: text }];
        if (text === 'lim') return [{ t: 'bigop', name: 'lim', lower: row([]), upper: row([]) }];
        return [{ t: 'text', v: text, font: 'rm' }];
      }
      case 'mn':
        return [...text].map(charNode);
      case 'mo': {
        const op = BIG_OPS[text];
        if (op) return [{ t: 'bigop', name: op, lower: row([]), upper: row([]) }];
        if (FUNCTION_NAMES.has(text)) return [{ t: 'fn', name: text }];
        return [...text].map(charNode);
      }
      case 'mtext':
      case 'ms':
        return text ? [{ t: 'text', v: text }] : [];
      case 'mspace': {
        const width = Number.parseFloat(element.attrs.get('width') ?? '0');
        const name: SpaceName =
          width >= 1.5
            ? 'qquad'
            : width >= 0.9
              ? 'quad'
              : width >= 0.27
                ? ';'
                : width >= 0.2
                  ? ':'
                  : ',';
        return [{ t: 'space', name }];
      }
      case 'mfrac': {
        if (element.attrs.get('linethickness')?.trim() === '0') {
          throw new Unsupported('fractions without a bar');
        }
        return [{ t: 'frac', num: this.one(parts[0], 'mfrac'), den: this.one(parts[1], 'mfrac') }];
      }
      case 'msqrt':
        return [{ t: 'sqrt', body: this.row(element.children) }];
      case 'mroot':
        return [
          { t: 'root', body: this.one(parts[0], 'mroot'), index: this.one(parts[1], 'mroot') },
        ];
      case 'msub':
      case 'msup':
      case 'msubsup':
      case 'munder':
      case 'mover':
      case 'munderover':
        return this.scripts(element, parts);
      case 'mmultiscripts':
        return this.multiscripts(parts);
      case 'mtable':
        return [this.table(parts, element.attrs.get('columnalign'))];
      default:
        if (ROWS.has(element.tag)) return this.items(parts);
        throw new Unsupported(`the element ${element.tag}`);
    }
  }

  scripts(element: ElementNode, parts: ElementNode[]): MathNode[] {
    const tag = element.tag;
    const base = this.node(parts[0] ?? element);
    if (tag === 'mover' && base.length > 0 && parts[1]?.tag === 'mo') {
      const kind = ACCENT_MARKS.get(contentOf(parts[1]).trim());
      if (kind) return [{ t: 'accent', kind, body: row(base) }];
    }
    const lowerFirst =
      tag === 'msub' || tag === 'munder' || tag === 'msubsup' || tag === 'munderover';
    const lower = lowerFirst ? this.one(parts[1], tag) : undefined;
    const upper =
      tag === 'msup' || tag === 'mover'
        ? this.one(parts[1], tag)
        : tag === 'msubsup' || tag === 'munderover'
          ? this.one(parts[2], tag)
          : undefined;
    const [op] = base;
    if (base.length === 1 && op?.t === 'bigop') {
      return [{ ...op, lower: lower ?? op.lower, upper: upper ?? op.upper }];
    }
    if ((tag === 'mover' || tag === 'munder') && base.length > 0) {
      // Accents and lines over or under a formula are not in the subset yet.
      throw new Unsupported(`${tag} that is not a limit`);
    }
    return [
      ...base,
      ...(upper ? [{ t: 'sup', body: upper } as const] : []),
      ...(lower ? [{ t: 'sub', body: lower } as const] : []),
    ];
  }

  multiscripts(parts: ElementNode[]): MathNode[] {
    if (parts.some((part) => part.tag === 'mprescripts')) {
      throw new Unsupported('scripts before a base');
    }
    const [base, ...pairs] = parts;
    const out = base ? this.node(base) : [];
    for (let i = 0; i + 1 < pairs.length; i += 2) {
      const [sub, sup] = [pairs[i] as ElementNode, pairs[i + 1] as ElementNode];
      if (sup.tag !== 'none') out.push({ t: 'sup', body: row(this.node(sup)) });
      if (sub.tag !== 'none') out.push({ t: 'sub', body: row(this.node(sub)) });
    }
    return out;
  }

  table(rows: ElementNode[], align?: string): MathNode {
    const lines = rows.filter((line) => line.tag === 'mtr' || line.tag === 'mlabeledtr');
    const cells = lines.map((line) => elements(line.children).filter((cell) => cell.tag === 'mtd'));
    const cols = Math.max(1, ...cells.map((line) => line.length));
    if (lines.length === 0) throw new Unsupported('an empty table');
    // Columns aligned right, left, right … are aligned equations, as LaTeX's aligned writes them.
    const aligns = (align ?? '').split(' ').filter(Boolean);
    const isAligned = cols > 1 && aligns[0] === 'right' && aligns[1] === 'left';
    return {
      t: 'matrix',
      kind: isAligned ? 'aligned' : 'matrix',
      rows: lines.length,
      cols,
      cells: cells.flatMap((line) =>
        Array.from({ length: cols }, (_, i) => (line[i] ? this.row(line[i].children) : row([]))),
      ),
    };
  }
}

/** A `<math>` element as LaTeX, or why it cannot be read with its text to show instead. */
export function mathmlToLatex(math: ElementNode): MathmlResult {
  const display = math.attrs.get('display') === 'block';
  // A TeX annotation is the author's own LaTeX: taken as it is.
  const semantics = elements(math.children).find((child) => child.tag === 'semantics');
  const tex = semantics
    ? elements(semantics.children).find(
        (child) =>
          child.tag === 'annotation' &&
          ['application/x-tex', 'text/x-latex'].includes(child.attrs.get('encoding') ?? ''),
      )
    : undefined;
  if (tex) {
    const latex = contentOf(tex);
    if (latex) return { ok: true, latex, display };
  }
  try {
    const reader = new Reader();
    return { ok: true, latex: serializeLatex(reader.row(math.children)), display };
  } catch (error) {
    if (!(error instanceof Unsupported)) throw error;
    return { ok: false, problem: error.message, text: mathText(math) };
  }
}

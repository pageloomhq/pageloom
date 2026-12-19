// Canonical LaTeX for a math tree (docs/specs/math-chem-design.md, section 3.2; adr/0114). Serializing
// twice gives the same text, and parsing it gives the same tree.
import { DELIM_LATEX, TEXT_ESCAPES } from './symbols';
import type { MathNode, MathRow } from './types';

const isLetter = (c: string | undefined) =>
  c !== undefined && ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z'));

/** A character as LaTeX writes it in math. */
const charLatex = (v: string) => (v === '{' || v === '}' ? `\\${v}` : v);

function textLatex(v: string): string {
  let out = '';
  for (const c of v) out += TEXT_ESCAPES[c] ?? c;
  return out;
}

/** Joins pieces, with a space after a control word that a letter follows. */
function join(pieces: readonly string[]): string {
  let out = '';
  for (const piece of pieces) {
    if (piece === '') continue;
    if (endsWithControlWord(out) && isLetter(piece[0])) out += ' ';
    out += piece;
  }
  return out;
}

function endsWithControlWord(text: string): boolean {
  let i = text.length - 1;
  if (!isLetter(text[i])) return false;
  while (i >= 0 && isLetter(text[i])) i--;
  // A run of letters right after a backslash that is not itself escaped.
  if (text[i] !== '\\') return false;
  let slashes = 0;
  for (let j = i; j >= 0 && text[j] === '\\'; j--) slashes++;
  return slashes % 2 === 1;
}

const group = (r: MathRow) => `{${serializeRow(r)}}`;

/** A script or argument: braces unless it is one plain character. */
function argument(r: MathRow): string {
  const [only] = r.items;
  if (r.items.length === 1 && only?.t === 'char' && only.v !== '{' && only.v !== '}') {
    return only.v;
  }
  return group(r);
}

function node(n: MathNode, next: MathNode | undefined): string {
  switch (n.t) {
    case 'char':
      return charLatex(n.v);
    case 'sym':
    case 'fn':
      return `\\${n.name}`;
    case 'space':
      return `\\${n.name}`;
    case 'text':
      return `\\${n.font === 'rm' ? 'mathrm' : 'text'}{${textLatex(n.v)}}`;
    case 'frac': {
      const name = n.style === 'display' ? 'dfrac' : n.style === 'text' ? 'tfrac' : 'frac';
      return `\\${name}${group(n.num)}${group(n.den)}`;
    }
    case 'sup':
      return `^${argument(n.body)}`;
    case 'sub':
      return `_${argument(n.body)}`;
    case 'sqrt':
      return `\\sqrt${group(n.body)}`;
    case 'accent':
      return `\\${n.kind}${group(n.body)}`;
    case 'root': {
      // A ] in the index would end it: such an index goes in braces.
      const index = serializeRow(n.index);
      return `\\sqrt[${index.includes(']') ? `{${index}}` : index}]${group(n.body)}`;
    }
    case 'delim': {
      const body = serializeRow(n.body);
      return `\\left${DELIM_LATEX[n.left]} ${body}${body === '' ? '' : ' '}\\right${DELIM_LATEX[n.right]}`;
    }
    case 'bigop': {
      // A script right after the operator would be read as a limit: write both limits first.
      const before = next?.t === 'sub' || next?.t === 'sup';
      const lower = n.lower.items.length > 0 || before ? `_${argument(n.lower)}` : '';
      const upper = n.upper.items.length > 0 || before ? `^${argument(n.upper)}` : '';
      return `\\${n.name}${lower}${upper}`;
    }
    case 'matrix': {
      const lines: string[] = [];
      for (let r = 0; r < n.rows; r++) {
        const cells: string[] = [];
        for (let c = 0; c < n.cols; c++) {
          const cell = n.cells[r * n.cols + c];
          const text = cell ? serializeRow(cell) : '';
          cells.push(text === '' ? '{}' : text);
        }
        lines.push(cells.join(' & '));
      }
      return `\\begin{${n.kind}} ${lines.join(' \\\\ ')} \\end{${n.kind}}`;
    }
    case 'ce':
      return `\\ce{${n.text}}`;
  }
}

/** The canonical LaTeX of a row. */
export function serializeRow(r: MathRow): string {
  return join(r.items.map((item, i) => node(item, r.items[i + 1])));
}

/** The canonical LaTeX of a formula. */
export const serializeLatex = serializeRow;

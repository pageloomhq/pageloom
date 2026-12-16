// LaTeX in HTML text (PR.11b, adr/0118): `$…$` and `\(…\)` inline, `$$…$$` and `\[…\]` on their own line, as
// KaTeX and MathJax documents write them. A plain scan, no regular expressions.

export type LatexPiece =
  | { kind: 'text'; text: string }
  | { kind: 'formula'; latex: string; display: boolean };

/** The most formulas read from one text, past which the rest stays text. */
const MOST_FORMULAS = 500;

const isSpace = (c: string | undefined) =>
  c === ' ' || c === '\n' || c === '\t' || c === '\r' || c === ' ';
const isDigit = (c: string | undefined) => c !== undefined && c >= '0' && c <= '9';

/**
 * Where the `$` closing the one at `open` stands, or -1. As in Pandoc, so that prices stay text: the
 * opening `$` has no space after it, the closing one no space before it and no digit after it.
 */
function closingDollar(text: string, open: number): number {
  if (isSpace(text[open + 1]) || text[open + 1] === undefined) return -1;
  for (let i = open + 1; i < text.length; i++) {
    if (text[i] === '\\') {
      i++;
      continue;
    }
    if (text[i] !== '$') continue;
    if (i === open + 1 || isSpace(text[i - 1]) || isDigit(text[i + 1])) return -1;
    return i;
  }
  return -1;
}

/** The end of `close` after `from`, skipping escaped characters, or -1. */
function closing(text: string, from: number, close: string): number {
  for (let i = from; i < text.length; i++) {
    if (text.startsWith(close, i)) return i;
    if (text[i] === '\\') i++;
  }
  return -1;
}

/** Text split into plain parts and formulas. `\$` is a dollar sign. */
export function splitLatex(text: string): LatexPiece[] {
  const pieces: LatexPiece[] = [];
  let plain = '';
  let count = 0;
  const formula = (latex: string, display: boolean) => {
    if (plain) pieces.push({ kind: 'text', text: plain });
    plain = '';
    pieces.push({ kind: 'formula', latex: latex.trim(), display });
    count++;
  };
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (count >= MOST_FORMULAS) {
      plain += text.slice(i);
      break;
    }
    if (c === '\\' && text[i + 1] === '$') {
      plain += '$';
      i += 2;
      continue;
    }
    const pairs: [string, string, boolean][] = [
      ['$$', '$$', true],
      ['\\[', '\\]', true],
      ['\\(', '\\)', false],
    ];
    const pair = pairs.find(([open]) => text.startsWith(open, i));
    if (pair) {
      const [open, close, display] = pair;
      const end = closing(text, i + open.length, close);
      if (end > i + open.length) {
        formula(text.slice(i + open.length, end), display);
        i = end + close.length;
        continue;
      }
    } else if (c === '$') {
      const end = closingDollar(text, i);
      if (end > 0) {
        formula(text.slice(i + 1, end), false);
        i = end + 1;
        continue;
      }
    }
    plain += c;
    i++;
  }
  if (plain) pieces.push({ kind: 'text', text: plain });
  return pieces;
}

/** True when the text may hold a delimiter: most text does not, and is passed on as it is. */
export const mayHoldLatex = (text: string) => text.includes('$') || text.includes('\\');

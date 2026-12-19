// The LaTeX parser for formulas: recursive descent over the supported subset
// (docs/specs/math-chem-design.md, section 4; adr/0114). No regular expressions; every error has a
// position and a plain message, and nothing is thrown out of `parseLatex`.
import { chemTokens } from './chem';
import {
  ACCENT_ALIASES,
  ACCENTS,
  ASCII_CHARS,
  BIG_OPS,
  DELIM_LATEX,
  FUNCTION_SET,
  MATRIX_KINDS,
  MOST_DEPTH,
  MOST_LATEX_LENGTH,
  MOST_MATRIX_SIDE,
  RESERVED,
  SPACES,
  SYMBOL_SET,
  TEXT_ESCAPES,
} from './symbols';
import type {
  AccentKind,
  BigOpName,
  Delim,
  MathNode,
  MathRow,
  MatrixKind,
  SpaceName,
} from './types';

export interface LatexError {
  /** Index of the code unit where the problem is, from 0. */
  position: number;
  message: string;
}

export type LatexParse = { ok: true; tree: MathRow } | { ok: false; error: LatexError };

class Failure extends Error {
  constructor(
    readonly position: number,
    message: string,
  ) {
    super(message);
  }
}

const isLetter = (c: string | undefined) =>
  c !== undefined && ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z'));
const isSpace = (c: string | undefined) => c === ' ' || c === '\t' || c === '\n' || c === '\r';

const DELIM_OF = new Map<string, Delim>(
  Object.entries(DELIM_LATEX).map(([delim, latex]) => [latex, delim as Delim]),
);
const TEXT_UNESCAPE = new Map(Object.entries(TEXT_ESCAPES).map(([c, latex]) => [latex, c]));
const SPACE_SET = new Set<string>(SPACES);
const BIG_OP_SET = new Set<string>(BIG_OPS);
const MATRIX_SET = new Set<string>(MATRIX_KINDS);
const ACCENT_SET = new Set<string>(ACCENTS);

/** Where a row stops: the parser checks these after skipping whitespace. */
type Stop = 'end' | 'brace' | 'bracket' | 'right' | 'cell';

class Parser {
  private at = 0;
  private depth = 0;

  constructor(private readonly text: string) {}

  fail(message: string, position = this.at): never {
    throw new Failure(position, message);
  }

  private skipSpace() {
    while (isSpace(this.text[this.at])) this.at++;
  }

  /** The control word or symbol at the cursor, without the backslash, or undefined. */
  private peekCommand(): string | undefined {
    if (this.text[this.at] !== '\\') return undefined;
    const first = this.text[this.at + 1];
    if (first === undefined) return '';
    if (!isLetter(first)) return first;
    let end = this.at + 1;
    while (isLetter(this.text[end])) end++;
    return this.text.slice(this.at + 1, end);
  }

  private readCommand(): string {
    const name = this.peekCommand();
    if (name === undefined) this.fail('Expected a command.');
    this.at += 1 + name.length;
    if (name === '') this.fail('A backslash ends the formula.', this.at - 1);
    return name;
  }

  private enter() {
    if (++this.depth > MOST_DEPTH) this.fail(`The formula is nested more than ${MOST_DEPTH} deep.`);
  }

  private leave() {
    this.depth--;
  }

  /** True when the row should stop here. */
  private stopsAt(stop: Stop): boolean {
    const c = this.text[this.at];
    if (c === undefined) return true;
    if (c === '}') return true;
    if (stop === 'bracket' && c === ']') return true;
    const command = this.peekCommand();
    if (command === 'right' || command === 'end') return true;
    if (stop === 'cell' && (c === '&' || command === '\\')) return true;
    return false;
  }

  row(stop: Stop): MathRow {
    this.enter();
    const items: MathNode[] = [];
    for (;;) {
      // Whitespace first, then the stop check: " \right" and " \\" stop the row too.
      this.skipSpace();
      if (this.stopsAt(stop)) break;
      this.item(items, stop);
    }
    this.leave();
    return { items };
  }

  /** A `{…}` group or a single token, as an argument. */
  private argument(what: string): MathRow {
    this.skipSpace();
    const c = this.text[this.at];
    if (c === undefined) this.fail(`${what} is missing.`);
    if (c === '{') return this.group();
    if (c === '}' || c === '&' || c === '^' || c === '_') this.fail(`${what} is missing.`);
    const items: MathNode[] = [];
    this.enter();
    const before = items.length;
    this.item(items, 'end', true);
    this.leave();
    if (items.length === before) this.fail(`${what} is missing.`);
    return { items };
  }

  private group(): MathRow {
    const open = this.at;
    this.at++; // {
    const inner = this.row('brace');
    if (this.text[this.at] !== '}') this.fail('This brace is never closed.', open);
    this.at++;
    return inner;
  }

  /** Parses one item at the cursor into `items`; groups add their items. */
  private item(items: MathNode[], stop: Stop, single = false): void {
    const start = this.at;
    const c = this.text[this.at] as string;
    if (c === '{') {
      if (single) {
        items.push(...this.group().items);
        return;
      }
      items.push(...this.group().items);
      return;
    }
    if (c === '^' || c === '_') {
      if (single) this.fail('A script needs something to attach to.');
      this.at++;
      const body = this.argument(c === '^' ? 'The superscript' : 'The subscript');
      items.push({ t: c === '^' ? 'sup' : 'sub', body });
      return;
    }
    if (c === '\\') {
      items.push(...this.command(stop));
      return;
    }
    if (c === '&')
      this.fail(stop === 'cell' ? 'Unexpected &.' : 'An & is only allowed in a matrix.');
    if (c === ']' && stop === 'bracket') this.fail('Unexpected ].');
    if (RESERVED.has(c)) this.fail(`The character ${c} is not supported here.`);
    const code = this.text.codePointAt(this.at) as number;
    const char = String.fromCodePoint(code);
    if (code < 0x20 || (code < 0x80 && !ASCII_CHARS.has(char))) {
      this.fail(`The character ${JSON.stringify(char)} is not supported.`, start);
    }
    this.at += char.length;
    items.push({ t: 'char', v: char });
  }

  private command(stop: Stop): MathNode[] {
    const start = this.at;
    const name = this.readCommand();
    if (name === '{' || name === '}') return [{ t: 'char', v: name }];
    if (name === '|') return [{ t: 'sym', name: 'Vert' }];
    if (SPACE_SET.has(name)) return [{ t: 'space', name: name as SpaceName }];
    if (name === ' ') return [{ t: 'space', name: ',' }];
    if (SYMBOL_SET.has(name)) return [{ t: 'sym', name }];
    if (FUNCTION_SET.has(name)) return [{ t: 'fn', name }];
    if (BIG_OP_SET.has(name)) return [this.bigop(name as BigOpName)];
    const accent = ACCENT_SET.has(name) ? (name as AccentKind) : ACCENT_ALIASES.get(name);
    if (accent) return [{ t: 'accent', kind: accent, body: this.argument('The accent') }];
    switch (name) {
      case 'frac':
      case 'dfrac':
      case 'tfrac': {
        const num = this.argument('The numerator');
        const den = this.argument('The denominator');
        const style = name === 'dfrac' ? 'display' : name === 'tfrac' ? 'text' : undefined;
        return [{ t: 'frac', num, den, ...(style && { style }) }];
      }
      case 'sqrt': {
        this.skipSpace();
        if (this.text[this.at] === '[') {
          const open = this.at;
          this.at++;
          const index = this.row('bracket');
          if (this.text[this.at] !== ']') this.fail('This [ is never closed.', open);
          this.at++;
          return [{ t: 'root', index, body: this.argument('The root') }];
        }
        return [{ t: 'sqrt', body: this.argument('The root') }];
      }
      case 'left':
        return [this.delimited(start)];
      case 'right':
        this.fail('\\right without a \\left before it.', start);
        break;
      case 'text':
      case 'mathrm':
        return [
          { t: 'text', v: this.textArgument(), ...(name === 'mathrm' && { font: 'rm' as const }) },
        ];
      case 'ce':
        return [{ t: 'ce', text: this.rawArgument() }];
      case 'begin':
        return [this.matrix(start)];
      case 'end':
        this.fail('\\end without a \\begin before it.', start);
        break;
      case '\\':
        this.fail(
          stop === 'cell' ? 'Unexpected \\\\.' : 'A line break is only allowed in a matrix.',
          start,
        );
    }
    return this.fail(`Unknown command \\${name}.`, start);
  }

  private bigop(name: BigOpName): MathNode {
    let lower: MathRow | undefined;
    let upper: MathRow | undefined;
    for (;;) {
      this.skipSpace();
      const c = this.text[this.at];
      if (c === '_' && lower === undefined) {
        this.at++;
        lower = this.argument('The lower limit');
      } else if (c === '^' && upper === undefined) {
        this.at++;
        upper = this.argument('The upper limit');
      } else break;
    }
    return { t: 'bigop', name, lower: lower ?? { items: [] }, upper: upper ?? { items: [] } };
  }

  private delimiter(after: string): Delim {
    this.skipSpace();
    const c = this.text[this.at];
    if (c === undefined) this.fail(`A delimiter must follow ${after}.`);
    let latex: string;
    if (c === '\\') {
      const start = this.at;
      latex = `\\${this.readCommand()}`;
      if (!DELIM_OF.has(latex)) this.fail(`${latex} is not a delimiter.`, start);
    } else {
      latex = c;
      this.at++;
    }
    const delim = DELIM_OF.get(latex);
    if (delim === undefined) this.fail(`${latex} is not a delimiter.`, this.at - 1);
    return delim;
  }

  private delimited(start: number): MathNode {
    const left = this.delimiter('\\left');
    this.enter();
    const body = this.row('right');
    this.leave();
    if (this.peekCommand() !== 'right') this.fail('\\left without a \\right after it.', start);
    this.readCommand();
    const right = this.delimiter('\\right');
    return { t: 'delim', left, right, body };
  }

  private braced(what: string): { from: number; to: number } {
    this.skipSpace();
    if (this.text[this.at] !== '{') this.fail(`${what} needs {…}.`);
    const open = this.at;
    let depth = 0;
    for (let i = this.at; i < this.text.length; i++) {
      const c = this.text[i];
      if (c === '\\') {
        i++;
        continue;
      }
      if (c === '{') depth++;
      if (c === '}' && --depth === 0) {
        this.at = i + 1;
        return { from: open + 1, to: i };
      }
    }
    return this.fail('This brace is never closed.', open);
  }

  /** The source of `\ce{…}`, kept as written once its chemistry reads (adr/0116). */
  private rawArgument(): string {
    const { from, to } = this.braced('\\ce');
    const source = this.text.slice(from, to);
    const read = chemTokens(source, from);
    if (!read.ok) this.fail(read.error.message, read.error.position);
    return source;
  }

  /** The text of `\text{…}`, with its escapes read. */
  private textArgument(): string {
    const { from, to } = this.braced('\\text');
    let out = '';
    for (let i = from; i < to; ) {
      const c = this.text[i] as string;
      if (c === '\\') {
        let matched = false;
        for (const [latex, char] of TEXT_UNESCAPE) {
          if (this.text.startsWith(latex, i)) {
            out += char;
            i += latex.length;
            matched = true;
            break;
          }
        }
        if (!matched)
          this.fail(
            'Only \\{ \\} \\% \\& \\# \\$ \\_ and \\textbackslash{} are allowed in text.',
            i,
          );
        continue;
      }
      if (c === '{' || c === '}') this.fail('Braces in text must be written \\{ and \\}.', i);
      if (c === '^' || c === '~' || c === '&' || c === '#' || c === '%' || c === '$' || c === '_') {
        this.fail(`The character ${c} must be escaped in text.`, i);
      }
      const char = String.fromCodePoint(this.text.codePointAt(i) as number);
      out += char;
      i += char.length;
    }
    return out;
  }

  private environment(): string {
    const { from, to } = this.braced('An environment');
    return this.text.slice(from, to);
  }

  private matrix(start: number): MathNode {
    const kind = this.environment();
    if (!MATRIX_SET.has(kind)) this.fail(`The environment ${kind} is not supported.`, start);
    const lines: MathRow[][] = [[]];
    this.enter();
    for (;;) {
      const cell = this.row('cell');
      (lines[lines.length - 1] as MathRow[]).push(cell);
      this.skipSpace();
      const c = this.text[this.at];
      const command = this.peekCommand();
      if (c === '&') {
        this.at++;
      } else if (command === '\\') {
        this.at += 2;
        // A line break right before \end starts no row.
        this.skipSpace();
        if (this.peekCommand() === 'end') break;
        lines.push([]);
      } else break;
      if (lines.length > MOST_MATRIX_SIDE || (lines.at(-1)?.length ?? 0) >= MOST_MATRIX_SIDE) {
        this.fail(`A matrix may have at most ${MOST_MATRIX_SIDE} rows and columns.`);
      }
    }
    this.leave();
    const endAt = this.at;
    if (this.peekCommand() !== 'end') this.fail(`\\begin{${kind}} has no \\end{${kind}}.`, start);
    this.readCommand();
    const end = this.environment();
    if (end !== kind) this.fail(`\\begin{${kind}} ends with \\end{${end}}.`, endAt);
    const cols = Math.max(...lines.map((line) => line.length));
    const cells = lines.flatMap((line) => [
      ...line,
      ...Array.from({ length: cols - line.length }, () => ({ items: [] })),
    ]);
    return { t: 'matrix', kind: kind as MatrixKind, rows: lines.length, cols, cells };
  }

  parse(): MathRow {
    if (this.text.length > MOST_LATEX_LENGTH) {
      this.fail(`The formula is longer than ${MOST_LATEX_LENGTH} characters.`, MOST_LATEX_LENGTH);
    }
    const tree = this.row('end');
    if (this.at < this.text.length) {
      const c = this.text[this.at];
      if (c === '}') this.fail('This } has no { before it.');
      if (this.peekCommand() === 'right') this.fail('\\right without a \\left before it.');
      this.fail('\\end without a \\begin before it.');
    }
    return tree;
  }
}

/** Parses LaTeX of the supported subset into a math tree; errors carry their position. */
export function parseLatex(text: string): LatexParse {
  try {
    return { ok: true, tree: new Parser(String(text)).parse() };
  } catch (error) {
    if (error instanceof Failure) {
      return { ok: false, error: { position: error.position, message: error.message } };
    }
    // A stack overflow or another fault still comes back as an error, never as a throw.
    return { ok: false, error: { position: 0, message: 'The formula could not be read.' } };
  }
}

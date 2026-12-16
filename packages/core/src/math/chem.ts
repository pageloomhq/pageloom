// The mhchem subset of `\ce{…}` (docs/specs/math-chem-design.md, section 6; adr/0116), read into
// tokens that chemistry layout sets. No regular expressions; errors carry the position in the source.

export type ChemToken =
  /** An element symbol, read as one unit: `Fe`, not `F e`. */
  | { t: 'element'; symbol: string }
  /** A number at the start of a species: `2` in `2H2O`. */
  | { t: 'coefficient'; v: string }
  /** A count after an element or a closing bracket: `2` in `H2O`. */
  | { t: 'count'; v: string }
  /** A charge or oxidation state, set raised: `2-`, `+`, `III`. */
  | { t: 'charge'; v: string }
  /** A mass number (and atomic number) before an element: `^{14}_{6}C`. */
  | { t: 'isotope'; mass: string; number?: string }
  /** `(aq)`, `(s)`, `(l)`, `(g)`. */
  | { t: 'state'; v: 'aq' | 's' | 'l' | 'g' }
  | { t: 'open'; v: '(' | '[' }
  | { t: 'close'; v: ')' | ']' }
  /** `+` between species. */
  | { t: 'plus' }
  /** `*` in a hydrate, set as a centred dot. */
  | { t: 'dot' }
  | { t: 'arrow'; kind: '->' | '<-' | '<=>' | '<->'; above?: ChemToken[]; below?: ChemToken[] }
  /** ` ^ ` (gas given off) and ` v ` (precipitate). */
  | { t: 'gas' }
  | { t: 'precipitate' }
  /** A command such as `\Delta`. */
  | { t: 'symbol'; name: string }
  /** Anything else, set upright: lowercase words, `e` of an electron, °C. */
  | { t: 'text'; v: string }
  | { t: 'space' };

export interface ChemError {
  position: number;
  message: string;
}

export type ChemParse = { ok: true; tokens: ChemToken[] } | { ok: false; error: ChemError };

const isUpper = (c: string | undefined) => c !== undefined && c >= 'A' && c <= 'Z';
const isLower = (c: string | undefined) => c !== undefined && c >= 'a' && c <= 'z';
const isDigit = (c: string | undefined) => c !== undefined && c >= '0' && c <= '9';
const isSpace = (c: string | undefined) => c === ' ' || c === '\t' || c === '\n';
const ROMAN = new Set([...'IVX']);
const STATES = new Set(['aq', 's', 'l', 'g']);

class Failure extends Error {
  constructor(
    readonly position: number,
    message: string,
  ) {
    super(message);
  }
}

class Tokenizer {
  private at = 0;
  readonly tokens: ChemToken[] = [];

  constructor(
    private readonly text: string,
    private readonly offset: number,
  ) {}

  private fail(message: string, at = this.at): never {
    throw new Failure(this.offset + at, message);
  }

  private get last(): ChemToken | undefined {
    return this.tokens.at(-1);
  }

  /** True when the previous token ends a species part that counts and charges attach to. */
  private afterSpecies(): boolean {
    const last = this.last;
    // Text counts too, for an electron (`e-`) and orbitals (`2p^6`).
    return (
      last?.t === 'element' ||
      last?.t === 'close' ||
      last?.t === 'count' ||
      last?.t === 'charge' ||
      last?.t === 'text'
    );
  }

  /** The content of `{…}` at the cursor, or a single character. */
  private argument(): { text: string; at: number } {
    if (this.text[this.at] === '{') {
      const open = this.at;
      const close = this.text.indexOf('}', open);
      if (close === -1) this.fail('This brace is never closed.', open);
      this.at = close + 1;
      return { text: this.text.slice(open + 1, close), at: open + 1 };
    }
    const at = this.at;
    const c = this.text[this.at];
    if (c === undefined) this.fail('A ^ or _ needs something after it.');
    let end = at + 1;
    // `^2-` reads digits and then a sign, as mhchem does.
    if (isDigit(c)) {
      while (isDigit(this.text[end])) end++;
      if (this.text[end] === '+' || this.text[end] === '-') end++;
    }
    this.at = end;
    return { text: this.text.slice(at, end), at };
  }

  /** `[…]` after an arrow, as tokens. */
  private condition(): ChemToken[] | undefined {
    if (this.text[this.at] !== '[') return undefined;
    const open = this.at;
    let depth = 0;
    for (let i = open; i < this.text.length; i++) {
      if (this.text[i] === '[') depth++;
      if (this.text[i] === ']' && --depth === 0) {
        this.at = i + 1;
        return tokenize(this.text.slice(open + 1, i), this.offset + open + 1);
      }
    }
    return this.fail('This [ is never closed.', open);
  }

  private arrow(): boolean {
    for (const kind of ['<=>', '<->', '->', '<-'] as const) {
      if (this.text.startsWith(kind, this.at)) {
        this.at += kind.length;
        const above = this.condition();
        const below = above ? this.condition() : undefined;
        this.tokens.push({
          t: 'arrow',
          kind,
          ...(above && above.length > 0 && { above }),
          ...(below && below.length > 0 && { below }),
        });
        return true;
      }
    }
    return false;
  }

  run(): ChemToken[] {
    const text = this.text;
    while (this.at < text.length) {
      const c = text[this.at] as string;
      const start = this.at;
      if (isSpace(c)) {
        while (isSpace(text[this.at])) this.at++;
        // ` ^ ` and ` v ` stand alone between spaces.
        const mark = text[this.at];
        if (
          (mark === '^' || mark === 'v') &&
          (isSpace(text[this.at + 1]) || this.at + 1 === text.length)
        ) {
          this.tokens.push({ t: mark === '^' ? 'gas' : 'precipitate' });
          this.at++;
          continue;
        }
        if (this.last?.t !== 'space') this.tokens.push({ t: 'space' });
        continue;
      }
      if (this.arrow()) continue;
      if (isUpper(c)) {
        let end = this.at + 1;
        while (isLower(text[end])) end++;
        this.tokens.push({ t: 'element', symbol: text.slice(this.at, end) });
        this.at = end;
        continue;
      }
      if (isDigit(c)) {
        let end = this.at + 1;
        while (isDigit(text[end]) || (text[end] === '.' && isDigit(text[end + 1]))) end++;
        const v = text.slice(this.at, end);
        this.at = end;
        const counts = this.afterSpecies() && this.last?.t !== 'charge' && this.last?.t !== 'text';
        this.tokens.push(counts ? { t: 'count', v } : { t: 'coefficient', v });
        continue;
      }
      if (c === '^' || c === '_') {
        this.at++;
        const { text: value } = this.argument();
        if (value === '') this.fail(`A ${c} needs something after it.`, start);
        if (c === '_') {
          if (this.afterSpecies()) {
            this.tokens.push({ t: 'count', v: value });
          } else {
            const last = this.last;
            if (last?.t === 'isotope' && last.number === undefined) last.number = value;
            else this.tokens.push({ t: 'isotope', mass: '', number: value });
          }
          continue;
        }
        if (this.afterSpecies()) this.tokens.push({ t: 'charge', v: value });
        else this.tokens.push({ t: 'isotope', mass: value });
        continue;
      }
      if ((c === '+' || c === '-') && this.afterSpecies()) {
        // A trailing sign is a charge when a space, a bracket or the end follows.
        const next = text[this.at + 1];
        if (next === undefined || isSpace(next) || next === ')' || next === ']' || next === '(') {
          this.tokens.push({ t: 'charge', v: c });
          this.at++;
          continue;
        }
      }
      if (c === '+') {
        this.tokens.push({ t: 'plus' });
        this.at++;
        continue;
      }
      if (c === '*' || c === '.') {
        this.tokens.push({ t: 'dot' });
        this.at++;
        continue;
      }
      if (c === '(') {
        const close = text.indexOf(')', this.at);
        const inside = close === -1 ? '' : text.slice(this.at + 1, close);
        if (STATES.has(inside)) {
          this.tokens.push({ t: 'state', v: inside as 'aq' | 's' | 'l' | 'g' });
          this.at = close + 1;
          continue;
        }
      }
      if (c === '(' || c === '[') {
        this.tokens.push({ t: 'open', v: c });
        this.at++;
        continue;
      }
      if (c === ')' || c === ']') {
        this.tokens.push({ t: 'close', v: c });
        this.at++;
        continue;
      }
      if (c === '\\') {
        let end = this.at + 1;
        while (isUpper(text[end]) || isLower(text[end])) end++;
        if (end === this.at + 1) this.fail('A backslash needs a command after it.');
        this.tokens.push({ t: 'symbol', name: text.slice(this.at + 1, end) });
        this.at = end;
        continue;
      }
      if (c === '{' || c === '}') this.fail(`Unexpected ${c}.`);
      // Lowercase words, signs and anything else are set upright as they are.
      let end = this.at + 1;
      while (isLower(text[end])) end++;
      const v = text.slice(this.at, end);
      const last = this.last;
      if (last?.t === 'text' && !isSpace(v)) last.v += v;
      else this.tokens.push({ t: 'text', v });
      this.at = end;
    }
    if (this.last?.t === 'space') this.tokens.pop();
    if (this.tokens[0]?.t === 'space') this.tokens.shift();
    return this.tokens;
  }
}

function tokenize(text: string, offset: number): ChemToken[] {
  return new Tokenizer(text, offset).run();
}

/** Reads the source of `\ce{…}`; `offset` is where it starts in the whole formula, for errors. */
export function chemTokens(text: string, offset = 0): ChemParse {
  try {
    return { ok: true, tokens: tokenize(text, offset) };
  } catch (error) {
    if (error instanceof Failure) {
      return { ok: false, error: { position: error.position, message: error.message } };
    }
    return { ok: false, error: { position: offset, message: 'The chemistry could not be read.' } };
  }
}

/** Whether a charge reads as an oxidation state in Roman numerals. */
export const isRoman = (v: string) => v.length > 0 && [...v].every((c) => ROMAN.has(c));

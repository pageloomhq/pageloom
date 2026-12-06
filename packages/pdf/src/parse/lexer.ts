import { damaged } from './error';
import type { Budget } from './limits';
import type { PdfDict, PdfValue } from './value';

const SPACE = new Uint8Array(256);
for (const c of [0, 9, 10, 12, 13, 32]) SPACE[c] = 1;
const DELIMITER = new Uint8Array(256);
for (const c of '()<>[]{}/%') DELIMITER[c.charCodeAt(0)] = 1;

export const isSpace = (c: number): boolean => SPACE[c] === 1;
/** A byte that ends a token. */
const ends = (c: number | undefined): boolean =>
  c === undefined || SPACE[c] === 1 || DELIMITER[c] === 1;

const isDigit = (c: number | undefined): boolean => c !== undefined && c >= 48 && c <= 57;
const MAX_NAME = 4096;

function hexValue(c: number): number {
  if (c >= 48 && c <= 57) return c - 48;
  if (c >= 65 && c <= 70) return c - 55;
  if (c >= 97 && c <= 102) return c - 87;
  return -1;
}

export class Lexer {
  constructor(
    readonly bytes: Uint8Array,
    public pos: number,
    readonly budget: Budget,
  ) {}

  /** Skips white space and comments. */
  skipSpace(): void {
    const { bytes } = this;
    const from = this.pos;
    while (this.pos < bytes.length) {
      const c = bytes[this.pos] as number;
      if (SPACE[c]) this.pos++;
      else if (c === 37) {
        while (this.pos < bytes.length && bytes[this.pos] !== 10 && bytes[this.pos] !== 13)
          this.pos++;
      } else break;
    }
    // A long run of white space or comment costs, as the tokens do.
    if (this.pos - from > 64) this.budget.spend((this.pos - from) >> 6);
  }

  /** Whether the next token is this word; takes it if so. */
  keyword(word: string): boolean {
    this.skipSpace();
    const { bytes } = this;
    for (let i = 0; i < word.length; i++) {
      if (bytes[this.pos + i] !== word.charCodeAt(i)) return false;
    }
    if (!ends(bytes[this.pos + word.length])) return false;
    this.pos += word.length;
    return true;
  }

  /** A non-negative integer made of digits only, as in a cross-reference table. */
  integer(): number {
    this.skipSpace();
    const start = this.pos;
    let n = 0;
    while (isDigit(this.bytes[this.pos])) {
      n = n * 10 + ((this.bytes[this.pos++] as number) - 48);
      if (n > Number.MAX_SAFE_INTEGER) throw damaged('a number is too large');
    }
    if (this.pos === start || !ends(this.bytes[this.pos])) throw damaged('an integer was expected');
    return n;
  }

  value(depth = 0): PdfValue {
    if (depth > this.budget.limits.maxDepth) throw damaged('objects are nested too deeply');
    this.budget.spend();
    this.skipSpace();
    const { bytes } = this;
    const c = bytes[this.pos];
    if (c === undefined) throw damaged('the file ends inside an object');
    if (c === 47) return { kind: 'name', value: this.name() };
    if (c === 40) return this.literal();
    if (c === 60) return bytes[this.pos + 1] === 60 ? this.dict(depth) : this.hex();
    if (c === 91) return this.array(depth);
    if (isDigit(c) || c === 43 || c === 45 || c === 46) return this.number();
    return this.word();
  }

  private word(): PdfValue {
    const start = this.pos;
    while (!ends(this.bytes[this.pos])) this.pos++;
    const word = String.fromCharCode(...this.bytes.subarray(start, Math.min(this.pos, start + 16)));
    if (word === 'true') return true;
    if (word === 'false') return false;
    if (word === 'null') return null;
    throw damaged(`unexpected ${this.pos === start ? 'byte' : `word "${word}"`} at ${start}`);
  }

  private number(): PdfValue {
    const { bytes } = this;
    const start = this.pos;
    while (!ends(bytes[this.pos])) this.pos++;
    let text = '';
    for (let i = start; i < this.pos; i++) text += String.fromCharCode(bytes[i] as number);
    if (/^\d+$/.test(text)) {
      const n = Number(text);
      return this.reference(n) ?? n;
    }
    // Readers accept "--5", "+.5", "5." and "1.2.3".
    const sign = text.startsWith('-') ? -1 : 1;
    const match = /^[+-]*(\d*\.?\d*)/.exec(text);
    const n = Number(match?.[1] || Number.NaN) * sign;
    if (!Number.isFinite(n) || match?.[1] === '.') throw damaged(`a bad number at ${start}`);
    return n;
  }

  /** `n g R` after the first integer; leaves the position alone if it is not one. */
  private reference(num: number): PdfValue | undefined {
    const { bytes } = this;
    const back = this.pos;
    this.skipSpace();
    const from = this.pos;
    let gen = 0;
    while (isDigit(bytes[this.pos]) && gen <= 65535)
      gen = gen * 10 + ((bytes[this.pos++] as number) - 48);
    if (
      this.pos > from &&
      gen <= 65535 &&
      bytes[this.pos] !== undefined &&
      isSpace(bytes[this.pos] as number)
    ) {
      this.skipSpace();
      if (bytes[this.pos] === 82 && ends(bytes[this.pos + 1])) {
        this.pos++;
        return { kind: 'ref', num, gen };
      }
    }
    this.pos = back;
    return undefined;
  }

  private name(): string {
    const { bytes } = this;
    this.pos++;
    let out = '';
    while (!ends(bytes[this.pos])) {
      let c = bytes[this.pos++] as number;
      if (c === 35) {
        const hi = hexValue(bytes[this.pos] ?? 0);
        const lo = hexValue(bytes[this.pos + 1] ?? 0);
        if (hi >= 0 && lo >= 0) {
          c = hi * 16 + lo;
          this.pos += 2;
        }
      }
      out += String.fromCharCode(c);
      if (out.length > MAX_NAME) throw damaged('a name is too long');
    }
    return out;
  }

  private literal(): PdfValue {
    const { bytes } = this;
    this.pos++;
    const out: number[] = [];
    let open = 1;
    while (true) {
      const c = bytes[this.pos++];
      if (c === undefined) throw damaged('a string is not closed');
      if (c === 40) open++;
      else if (c === 41 && --open === 0) break;
      if (c !== 92) {
        out.push(c);
        continue;
      }
      const e = bytes[this.pos++];
      if (e === undefined) throw damaged('a string is not closed');
      if (isDigit(e) && e < 56) {
        let code = e - 48;
        for (
          let i = 0;
          i < 2 && isDigit(bytes[this.pos]) && (bytes[this.pos] as number) < 56;
          i++
        ) {
          code = code * 8 + ((bytes[this.pos++] as number) - 48);
        }
        out.push(code & 255);
      } else if (e === 13) {
        if (bytes[this.pos] === 10) this.pos++;
      } else if (e !== 10) {
        const map: Record<number, number> = { 110: 10, 114: 13, 116: 9, 98: 8, 102: 12 };
        out.push(map[e] ?? e);
      }
    }
    return { kind: 'string', bytes: Uint8Array.from(out) };
  }

  private hex(): PdfValue {
    const { bytes } = this;
    this.pos++;
    const out: number[] = [];
    let high = -1;
    while (true) {
      const c = bytes[this.pos++];
      if (c === undefined) throw damaged('a string is not closed');
      if (c === 62) break;
      if (isSpace(c)) continue;
      const v = hexValue(c);
      if (v < 0) throw damaged('a hexadecimal string holds another character');
      if (high < 0) high = v;
      else {
        out.push(high * 16 + v);
        high = -1;
      }
    }
    if (high >= 0) out.push(high * 16);
    return { kind: 'string', bytes: Uint8Array.from(out) };
  }

  private array(depth: number): PdfValue {
    this.pos++;
    const out: PdfValue[] = [];
    while (true) {
      this.skipSpace();
      if (this.bytes[this.pos] === 93) {
        this.pos++;
        return out;
      }
      out.push(this.value(depth + 1));
    }
  }

  private dict(depth: number): PdfDict {
    this.pos += 2;
    const map = new Map<string, PdfValue>();
    while (true) {
      this.skipSpace();
      if (this.bytes[this.pos] === 62 && this.bytes[this.pos + 1] === 62) {
        this.pos += 2;
        return { kind: 'dict', map };
      }
      if (this.bytes[this.pos] !== 47)
        throw damaged(`a dictionary key is not a name at ${this.pos}`);
      this.budget.spend();
      const key = this.name();
      map.set(key, this.value(depth + 1));
    }
  }
}

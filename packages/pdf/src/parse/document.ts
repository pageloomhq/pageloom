import { damaged, guard, PdfParseError } from './error';
import { decodeStream } from './filters';
import { Lexer } from './lexer';
import { Budget, DEFAULT_LIMITS, type PdfLimits } from './limits';
import { collectPages, type PageEntry, type PdfPage, pageInfo } from './pages';
import {
  dictOf,
  isName,
  isRef,
  isStream,
  type PdfDict,
  type PdfRef,
  type PdfStream,
  type PdfValue,
} from './value';

type Entry =
  | { t: 'free' }
  | { t: 'in'; offset: number }
  | { t: 'objstm'; stm: number; index: number };

interface ObjStm {
  nums: number[];
  offsets: number[];
  first: number;
  data: Uint8Array;
}

/** The largest object number a file may use. */
const MAX_NUMBER = 8_388_607;
const KEYS = ['Root', 'Encrypt', 'ID', 'Info'];
/** Objects read inside one another: a length is an object, whose own length is one. */
const MOST_NESTED = 100;

export function latin1(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 8192) {
    out += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return out;
}

function indexOf(bytes: Uint8Array, word: string, from: number): number {
  const first = word.charCodeAt(0);
  for (let i = bytes.indexOf(first, from); i >= 0; i = bytes.indexOf(first, i + 1)) {
    let same = true;
    for (let k = 1; k < word.length && same; k++) same = bytes[i + k] === word.charCodeAt(k);
    if (same) return i;
  }
  return -1;
}

/** A PDF file read for its structure (adr/0053). Everything it throws on bad input is a `PdfParseError`. */
export class PdfDocument {
  readonly limits: PdfLimits;
  readonly budget: Budget;
  private base = 0;
  private entries = new Map<number, Entry>();
  private readonly trailer = new Map<string, PdfValue>();
  private cache = new Map<number, PdfValue>();
  private objStms = new Map<number, ObjStm>();
  private loading = new Set<number>();
  private rebuilt = false;
  private pages?: PageEntry[];

  constructor(
    readonly bytes: Uint8Array,
    limits: Partial<PdfLimits> = {},
  ) {
    this.limits = { ...DEFAULT_LIMITS, ...limits };
    this.budget = new Budget(this.limits);
    guard(() => this.open());
  }

  /** The number of pages. */
  get pageCount(): number {
    return this.pageEntries().length;
  }

  /** Page `number`, from 1. */
  page(number: number): PdfPage {
    return guard(() => {
      const entry = this.pageEntries()[number - 1];
      if (!Number.isInteger(number) || !entry) {
        throw new PdfParseError('pdf.no_page', `the file has no page ${number}`);
      }
      return pageInfo(this, entry, number);
    });
  }

  /** The object with this number, or null if the file has none. */
  get(num: number): PdfValue {
    return guard(() => this.load(num));
  }

  /** The object a reference points at, or the value itself. */
  resolve(value: PdfValue | undefined): PdfValue {
    return guard(() => this.follow(value));
  }

  decode(stream: PdfStream): Uint8Array {
    return guard(() => decodeStream(stream, (v) => this.follow(v), this.budget));
  }

  /** @internal */
  follow(value: PdfValue | undefined): PdfValue {
    return isRef(value) ? this.load(value.num) : (value ?? null);
  }

  /** @internal A trailer entry, the newest section's first. */
  trailerValue(key: string): PdfValue | undefined {
    return this.trailer.get(key);
  }

  /** @internal */
  catalog(): PdfDict {
    const root = dictOf(this.follow(this.trailer.get('Root')));
    if (!root) throw damaged('the file has no document catalog');
    return root;
  }

  private pageEntries(): PageEntry[] {
    this.pages ??= guard(() => collectPages(this));
    return this.pages;
  }

  private open(): void {
    const { bytes } = this;
    if (bytes.length > this.limits.maxFileBytes) {
      throw new PdfParseError('pdf.limit', 'the file is too large');
    }
    const head = indexOf(bytes.subarray(0, 1024), '%PDF-', 0);
    if (head < 0) throw new PdfParseError('pdf.not_pdf', 'the file is not a PDF');
    this.base = head;
    try {
      this.readXrefs();
    } catch (error) {
      if (!(error instanceof PdfParseError) || error.code !== 'pdf.damaged') throw error;
      this.rebuild();
    }
    this.refuseEncrypted();
    try {
      this.pages = collectPages(this);
    } catch (error) {
      if (!(error instanceof PdfParseError) || error.code !== 'pdf.damaged' || this.rebuilt)
        throw error;
      this.rebuild();
      this.refuseEncrypted();
      this.pages = collectPages(this);
    }
  }

  private refuseEncrypted(): void {
    if (this.trailer.get('Encrypt') != null) {
      throw new PdfParseError('pdf.encrypted', 'the file is encrypted');
    }
  }

  // ----- cross-reference data -----

  private readXrefs(): void {
    const { bytes } = this;
    const from = Math.max(0, bytes.length - 1024);
    let at = -1;
    for (let i = indexOf(bytes, 'startxref', from); i >= 0; i = indexOf(bytes, 'startxref', i + 1))
      at = i;
    if (at < 0) throw damaged('the file has no startxref');
    let next: number | undefined = new Lexer(bytes, at + 9, this.budget).integer();
    const seen = new Set<number>();
    while (next !== undefined) {
      if (seen.has(next)) throw damaged('the cross-reference sections form a loop');
      if (seen.size >= this.limits.maxXrefSections) {
        throw new PdfParseError('pdf.limit', 'the file has too many cross-reference sections');
      }
      seen.add(next);
      const trailer = this.readSection(next);
      for (const [key, value] of trailer.map)
        if (!this.trailer.has(key)) this.trailer.set(key, value);
      const prev = trailer.map.get('Prev');
      next = typeof prev === 'number' && Number.isInteger(prev) && prev >= 0 ? prev : undefined;
    }
    if (!this.trailer.has('Root')) throw damaged('the file has no Root');
  }

  private readSection(offset: number): PdfDict {
    if (this.base + offset >= this.bytes.length)
      throw damaged('a cross-reference offset is past the end');
    const lexer = new Lexer(this.bytes, this.base + offset, this.budget);
    if (!lexer.keyword('xref')) return this.readXrefStream(offset);
    while (!lexer.keyword('trailer')) {
      const first = lexer.integer();
      const count = lexer.integer();
      if (count > this.limits.maxObjects) throw new PdfParseError('pdf.limit', 'too many objects');
      for (let i = 0; i < count; i++) {
        const at = lexer.integer();
        lexer.integer();
        lexer.skipSpace();
        const kind = this.bytes[lexer.pos++];
        if (kind !== 110 && kind !== 102) throw damaged('a cross-reference entry is not n or f');
        this.addEntry(first + i, kind === 110 && at > 0 ? { t: 'in', offset: at } : { t: 'free' });
      }
    }
    const trailer = dictOf(lexer.value());
    if (!trailer) throw damaged('a trailer is not a dictionary');
    const hybrid = trailer.map.get('XRefStm');
    if (typeof hybrid === 'number') this.readXrefStream(hybrid);
    return trailer;
  }

  private addEntry(num: number, entry: Entry): void {
    if (num > MAX_NUMBER) throw damaged('an object number is too large');
    if (this.entries.has(num)) return;
    if (this.entries.size >= this.limits.maxObjects) {
      throw new PdfParseError('pdf.limit', 'the file has too many objects');
    }
    this.budget.spend();
    this.entries.set(num, entry);
  }

  private readXrefStream(offset: number): PdfDict {
    if (this.base + offset >= this.bytes.length)
      throw damaged('a cross-reference offset is past the end');
    const { value } = this.readIndirect(offset, false);
    if (!isStream(value) || !isName(value.dict.map.get('Type'), 'XRef')) {
      throw damaged('a cross-reference stream was expected');
    }
    const { map } = value.dict;
    const w = map.get('W');
    if (
      !Array.isArray(w) ||
      w.length !== 3 ||
      !w.every((n) => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 6)
    ) {
      throw damaged('a cross-reference stream has a bad W');
    }
    const [w0, w1, w2] = w as [number, number, number];
    const size = map.get('Size');
    if (typeof size !== 'number') throw damaged('a cross-reference stream has no Size');
    const index = map.get('Index') ?? [0, size];
    if (!Array.isArray(index) || index.length % 2 !== 0)
      throw damaged('a cross-reference stream has a bad Index');
    const data = decodeStream(value, (v) => v ?? null, this.budget);
    const row = w0 + w1 + w2;
    let at = 0;
    const field = (width: number): number => {
      let n = 0;
      for (let i = 0; i < width; i++) n = n * 256 + (data[at++] as number);
      return n;
    };
    for (let i = 0; i < index.length; i += 2) {
      const start = index[i];
      const count = index[i + 1];
      if (
        typeof start !== 'number' ||
        typeof count !== 'number' ||
        start < 0 ||
        count < 0 ||
        !Number.isInteger(start) ||
        !Number.isInteger(count)
      ) {
        throw damaged('a cross-reference stream has a bad Index');
      }
      if (count > this.limits.maxObjects) throw new PdfParseError('pdf.limit', 'too many objects');
      if (row === 0 || at + count * row > data.length)
        throw damaged('a cross-reference stream is too short');
      for (let k = 0; k < count; k++) {
        const type = w0 === 0 ? 1 : field(w0);
        const a = field(w1);
        const b = field(w2);
        if (type === 1 && a > 0) this.addEntry(start + k, { t: 'in', offset: a });
        else if (type === 2) this.addEntry(start + k, { t: 'objstm', stm: a, index: b });
        else this.addEntry(start + k, { t: 'free' });
      }
    }
    return value.dict;
  }

  // ----- objects -----

  private readIndirect(offset: number, lengthFromFile: boolean): { num: number; value: PdfValue } {
    const { bytes } = this;
    if (offset < 0 || this.base + offset >= bytes.length)
      throw damaged('an object offset is past the end');
    const lexer = new Lexer(bytes, this.base + offset, this.budget);
    const num = lexer.integer();
    lexer.integer();
    if (!lexer.keyword('obj')) throw damaged(`object ${num} does not start where the file says`);
    const value = lexer.value();
    if (
      typeof value !== 'object' ||
      value === null ||
      Array.isArray(value) ||
      value.kind !== 'dict' ||
      !lexer.keyword('stream')
    ) {
      return { num, value };
    }
    if (bytes[lexer.pos] === 13 && bytes[lexer.pos + 1] === 10) lexer.pos += 2;
    else if (bytes[lexer.pos] === 10 || bytes[lexer.pos] === 13) lexer.pos++;
    const start = lexer.pos;
    const length = lengthFromFile ? this.follow(value.map.get('Length')) : value.map.get('Length');
    if (
      typeof length === 'number' &&
      Number.isInteger(length) &&
      length >= 0 &&
      start + length <= bytes.length &&
      new Lexer(bytes, start + length, this.budget).keyword('endstream')
    ) {
      return {
        num,
        value: { kind: 'stream', dict: value, raw: bytes.subarray(start, start + length) },
      };
    }
    // The length is wrong or out of reach: the data runs to the first endstream.
    const end = this.endstreamFrom(start);
    if (end < 0) throw damaged(`stream of object ${num} has no end`);
    let stop = end;
    if (bytes[stop - 1] === 10) stop--;
    if (bytes[stop - 1] === 13) stop--;
    return {
      num,
      value: { kind: 'stream', dict: value, raw: bytes.subarray(start, Math.max(start, stop)) },
    };
  }

  /** Where each `endstream` is, found once and charged once, however many streams ask. */
  private endstreams?: number[];

  private endstreamFrom(start: number): number {
    if (!this.endstreams) {
      this.budget.spend(this.bytes.length >> 6);
      const found: number[] = [];
      for (
        let i = indexOf(this.bytes, 'endstream', 0);
        i >= 0;
        i = indexOf(this.bytes, 'endstream', i + 1)
      ) {
        found.push(i);
        this.budget.spend();
      }
      this.endstreams = found;
    }
    // The first at or after `start`.
    let low = 0;
    let high = this.endstreams.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if ((this.endstreams[mid] as number) < start) low = mid + 1;
      else high = mid;
    }
    return this.endstreams[low] ?? -1;
  }

  /** How many objects are being read inside one another, as a length that is a stream whose length is one. */
  private nesting = 0;

  private load(num: number): PdfValue {
    const cached = this.cache.get(num);
    if (cached !== undefined) return cached;
    const entry = this.entries.get(num);
    if (!entry || entry.t === 'free') return null;
    if (this.loading.has(num)) throw damaged(`object ${num} refers to itself`);
    if (this.nesting >= MOST_NESTED) {
      throw new PdfParseError('pdf.limit', 'objects need each other too deeply to be read');
    }
    this.loading.add(num);
    this.nesting++;
    try {
      this.budget.spend();
      const value =
        entry.t === 'in' ? this.loadDirect(num, entry.offset) : this.loadCompressed(num, entry);
      this.cache.set(num, value);
      return value;
    } finally {
      this.nesting--;
      this.loading.delete(num);
    }
  }

  private loadDirect(num: number, offset: number): PdfValue {
    try {
      const found = this.readIndirect(offset, true);
      if (found.num === num) return found.value;
    } catch (error) {
      if (!(error instanceof PdfParseError) || error.code !== 'pdf.damaged') throw error;
    }
    // The offset is wrong: look for the objects once, and try again.
    this.rebuild();
    this.refuseEncrypted();
    const entry = this.entries.get(num);
    if (!entry || entry.t === 'free') return null;
    if (entry.t === 'objstm') return this.loadCompressed(num, entry);
    const found = this.readIndirect(entry.offset, true);
    if (found.num !== num) throw damaged(`object ${num} was not found`);
    return found.value;
  }

  private loadCompressed(num: number, entry: { stm: number; index: number }): PdfValue {
    const container = this.entries.get(entry.stm);
    if (container?.t !== 'in') throw damaged('an object stream is not a plain object');
    const info = this.objStms.get(entry.stm) ?? this.readObjStm(entry.stm);
    const i = info.nums[entry.index] === num ? entry.index : info.nums.indexOf(num);
    if (i < 0) throw damaged(`object ${num} is not in its object stream`);
    const lexer = new Lexer(info.data, info.first + (info.offsets[i] as number), this.budget);
    return lexer.value();
  }

  private readObjStm(num: number): ObjStm {
    const stream = this.load(num);
    if (!isStream(stream) || !isName(stream.dict.map.get('Type'), 'ObjStm')) {
      throw damaged('an object stream was expected');
    }
    const n = this.follow(stream.dict.map.get('N'));
    const first = this.follow(stream.dict.map.get('First'));
    if (
      typeof n !== 'number' ||
      typeof first !== 'number' ||
      !Number.isInteger(n) ||
      !Number.isInteger(first) ||
      n < 0 ||
      first < 0
    ) {
      throw damaged('an object stream has a bad N or First');
    }
    const data = decodeStream(stream, (v) => this.follow(v), this.budget);
    if (n > this.limits.maxObjects || n * 2 > data.length || first > data.length) {
      throw damaged('an object stream header does not fit');
    }
    const lexer = new Lexer(data, 0, this.budget);
    const nums: number[] = [];
    const offsets: number[] = [];
    for (let i = 0; i < n; i++) {
      nums.push(lexer.integer());
      offsets.push(lexer.integer());
    }
    const info = { nums, offsets, first, data };
    this.objStms.set(num, info);
    return info;
  }

  // ----- damaged files -----

  /** Finds the objects by looking for them, once, when the cross-reference data cannot be used. */
  private rebuild(): void {
    if (this.rebuilt) throw damaged('the file is too damaged to read');
    this.rebuilt = true;
    this.entries = new Map();
    this.cache = new Map();
    this.objStms = new Map();
    delete this.pages;
    const text = latin1(this.bytes);
    for (const m of text.matchAll(
      /(?<!\d)(\d{1,7})[\0\t\n\f\r ]+(\d{1,5})[\0\t\n\f\r ]+obj(?![A-Za-z])/g,
    )) {
      const num = Number(m[1]);
      if (num > MAX_NUMBER) continue;
      this.budget.spend();
      if (!this.entries.has(num) && this.entries.size >= this.limits.maxObjects) {
        throw new PdfParseError('pdf.limit', 'the file has too many objects');
      }
      // The last definition of an object is the one that counts.
      this.entries.set(num, { t: 'in', offset: m.index - this.base });
    }
    const taken = (value: PdfDict | undefined): void => {
      for (const key of KEYS) {
        const v = value?.map.get(key);
        if (v !== undefined && !this.trailer.has(key)) this.trailer.set(key, v);
      }
    };
    this.trailer.clear();
    const trailers: PdfDict[] = [];
    for (const m of text.matchAll(/trailer/g)) {
      try {
        const d = dictOf(new Lexer(this.bytes, m.index + 7, this.budget).value());
        if (d) trailers.push(d);
      } catch (error) {
        if (!(error instanceof PdfParseError) || error.code !== 'pdf.damaged') throw error;
      }
    }
    // The last trailer is the newest.
    for (const d of trailers.reverse()) taken(d);
    const streams: number[] = [];
    let catalog: number | undefined;
    for (const [num, entry] of [...this.entries]) {
      if (entry.t !== 'in') continue;
      try {
        const { value } = this.readIndirect(entry.offset, false);
        const d = dictOf(value);
        const type = d?.map.get('Type');
        if (isName(type, 'XRef')) taken(d);
        else if (isName(type, 'ObjStm') && isStream(value)) streams.push(num);
        else if (isName(type, 'Catalog')) catalog = num;
      } catch (error) {
        if (!(error instanceof PdfParseError) || error.code !== 'pdf.damaged') throw error;
      }
    }
    if (!this.trailer.has('Root') && catalog !== undefined)
      this.trailer.set('Root', { kind: 'ref', num: catalog, gen: 0 } satisfies PdfRef);
    if (!this.trailer.has('Root') && streams.length === 0)
      throw damaged('the file has no document catalog');
    this.refuseEncrypted();
    for (const stm of streams) {
      try {
        const info = this.readObjStm(stm);
        info.nums.forEach((n, index) => {
          if (n <= MAX_NUMBER && !this.entries.has(n))
            this.addEntry(n, { t: 'objstm', stm, index });
        });
        if (!this.trailer.has('Root')) {
          info.nums.forEach((n) => {
            const d = dictOf(this.load(n));
            if (isName(d?.map.get('Type'), 'Catalog'))
              this.trailer.set('Root', { kind: 'ref', num: n, gen: 0 });
          });
        }
      } catch (error) {
        if (!(error instanceof PdfParseError) || error.code !== 'pdf.damaged') throw error;
      }
    }
    if (!this.trailer.has('Root')) throw damaged('the file has no document catalog');
  }
}

export function parsePdf(bytes: Uint8Array, limits?: Partial<PdfLimits>): PdfDocument {
  return new PdfDocument(bytes, limits);
}

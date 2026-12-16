// Linearized ("fast web view") output, ISO 32000-1 Annex F: a finished file rewritten so the first page
// and the hint tables come first. The object order and hint values follow qpdf's reading of the
// annex, so `qpdf --check-linearization` accepts the result (adr/0127).

import { PdfError } from './error';
import { parsePdf } from './parse';
import { latin1, type PdfDocument } from './parse/document';
import { serializeValue } from './parse/serialize';
import { dictOf, isName, isRef, type PdfDict, type PdfRef, type PdfValue } from './parse/value';

// Lower values win when an object is reached from more than one place (qpdf's categories).
enum Part {
  Root,
  OpenDocument,
  FirstPageShared,
  FirstPagePrivate,
  OtherPageShared,
  OtherPagePrivate,
  PagesTree,
  OutlinesRoot,
  Outlines,
  Other,
}

interface Category {
  part: Part;
  /** The first page (from 0) that reaches the object, or -1. */
  page: number;
}

const OPEN_DOCUMENT = new Set([
  'ViewerPreferences',
  'PageMode',
  'Threads',
  'OpenAction',
  'AcroForm',
]);

/** Folds one more user into an object's category, as qpdf's `ObjCategory::update`. */
function update(current: Category, other: Category): Category {
  const low = Math.min(current.part, other.part) as Part;
  const high = Math.max(current.part, other.part) as Part;
  const page =
    current.page < 0 || other.page < 0
      ? Math.max(current.page, other.page)
      : Math.min(current.page, other.page);
  if (low <= Part.FirstPageShared) return { part: low, page };
  if (low === Part.FirstPagePrivate) {
    const elsewhere = high === Part.OtherPagePrivate || high === Part.OtherPageShared;
    return { part: elsewhere ? Part.FirstPageShared : Part.FirstPagePrivate, page };
  }
  if (low === Part.OtherPageShared) return { part: low, page };
  if (low === Part.OtherPagePrivate) {
    const shared = high === Part.OtherPagePrivate && current.page !== other.page;
    return { part: shared ? Part.OtherPageShared : Part.OtherPagePrivate, page };
  }
  return { part: low, page };
}

const nbits = (value: number): number => (value === 0 ? 0 : 32 - Math.clz32(value));

class BitWriter {
  private readonly bytes: number[] = [];
  private current = 0;
  private used = 0;

  write(value: number, bits: number): void {
    if (bits < 32 && value >= 2 ** bits) throw new PdfError('a hint value does not fit its bits');
    for (let i = bits - 1; i >= 0; i--) {
      this.current = (this.current << 1) | (Math.floor(value / 2 ** i) & 1);
      if (++this.used === 8) this.flush();
    }
  }

  /** Pads to a byte boundary. */
  flush(): void {
    if (this.used === 0) return;
    this.bytes.push((this.current << (8 - this.used)) & 255);
    this.current = 0;
    this.used = 0;
  }

  get length(): number {
    return this.bytes.length;
  }

  result(): Uint8Array {
    this.flush();
    return Uint8Array.from(this.bytes);
  }
}

/** Rewrites an unencrypted PDF as a linearized one. Unreachable objects are left out. */
export function linearizePdf(bytes: Uint8Array): Uint8Array {
  const doc = parsePdf(bytes);
  const root = doc.trailerValue('Root');
  if (!isRef(root)) throw new PdfError('the file has no document catalog to linearize');
  const pageCount = doc.pageCount;
  if (pageCount === 0) throw new PdfError('the file has no pages to linearize');
  const pages = Array.from({ length: pageCount }, (_, i) => doc.page(i + 1));
  const pageNums = new Set(pages.map((p) => p.ref.num));
  const categories = new Map<number, Category>();
  const pageObjects: Set<number>[] = pages.map(() => new Set());

  // Each page object carries what it inherits, so its resources count as the page's own.
  const pageDicts = new Map<number, PdfDict>();
  for (const page of pages) {
    const map = new Map(page.dict.map);
    if (!map.has('Resources')) map.set('Resources', page.resources);
    if (!map.has('MediaBox')) map.set('MediaBox', [...page.mediaBox]);
    if (!map.has('CropBox') && page.cropBox.some((v, i) => v !== page.mediaBox[i])) {
      map.set('CropBox', [...page.cropBox]);
    }
    if (!map.has('Rotate') && page.rotate !== 0) map.set('Rotate', page.rotate);
    pageDicts.set(page.ref.num, { kind: 'dict', map });
  }
  const objectAt = (num: number): PdfValue => pageDicts.get(num) ?? doc.get(num);

  const visit = (start: PdfValue, user: Category, pageIndex: number | undefined): void => {
    const seen = new Set<number>();
    const pending: { value: PdfValue; top: boolean }[] = [{ value: start, top: true }];
    while (pending.length > 0) {
      const { value: item, top } = pending.pop() as { value: PdfValue; top: boolean };
      let value = item;
      let isPage = false;
      if (isRef(item)) {
        if (seen.has(item.num)) continue;
        seen.add(item.num);
        value = objectAt(item.num);
        if (value === null) continue;
        if (typeof value === 'object' && !Array.isArray(value) && value.kind === 'dict') {
          const type = value.map.get('Type');
          if (isName(type, 'Page') || pageNums.has(item.num)) {
            isPage = true;
            if (!top) continue;
          } else if (pageIndex !== undefined && isName(type, 'Pages')) continue;
        }
        const own: Category =
          user.part === Part.Outlines && top ? { part: Part.OutlinesRoot, page: -1 } : user;
        categories.set(
          item.num,
          update(categories.get(item.num) ?? { part: Part.Other, page: -1 }, own),
        );
        if (pageIndex !== undefined) pageObjects[pageIndex]?.add(item.num);
      }
      if (Array.isArray(value)) {
        for (const v of value) pending.push({ value: v, top: false });
        continue;
      }
      const dict = dictOf(value);
      if (!dict) continue;
      for (const [key, v] of dict.map) {
        if (v === null || (isPage && key === 'Parent')) continue;
        pending.push({ value: v, top: false });
      }
    }
  };

  pages.forEach((page, i) => {
    const part = i === 0 ? Part.FirstPagePrivate : Part.OtherPagePrivate;
    visit(page.ref, { part, page: i }, i);
  });
  for (const key of ['Info', 'Encrypt']) {
    const value = doc.trailerValue(key);
    if (value != null) {
      visit(
        value,
        { part: key === 'Encrypt' ? Part.OpenDocument : Part.Other, page: -1 },
        undefined,
      );
    }
  }
  const catalog = doc.catalog();
  for (const [key, value] of catalog.map) {
    if (value === null) continue;
    const part = OPEN_DOCUMENT.has(key)
      ? Part.OpenDocument
      : key === 'Outlines'
        ? Part.Outlines
        : key === 'Pages'
          ? Part.PagesTree
          : Part.Other;
    visit(value, { part, page: -1 }, undefined);
  }
  categories.set(
    root.num,
    update(categories.get(root.num) ?? { part: Part.Other, page: -1 }, {
      part: Part.Root,
      page: -1,
    }),
  );

  // Parts, in object number order within each category (qpdf's order).
  const byPart = (part: Part) =>
    [...categories]
      .filter(([, c]) => c.part === part)
      .map(([num]) => num)
      .sort((a, b) => a - b);
  const first = pages[0]?.ref.num as number;
  const pageMode = catalog.map.get('PageMode');
  const outlinesFirst = isName(doc.follow(pageMode), 'UseOutlines') && catalog.map.has('Outlines');
  const part4 = [root.num, ...byPart(Part.OpenDocument)];
  const part6 = [
    first,
    ...byPart(Part.FirstPagePrivate).filter((n) => n !== first),
    ...byPart(Part.FirstPageShared),
  ];
  const outlines = [...byPart(Part.OutlinesRoot), ...byPart(Part.Outlines)];
  if (outlinesFirst) part6.push(...outlines);
  const part7: number[] = [];
  const pageCounts = [part6.length];
  const privates = byPart(Part.OtherPagePrivate);
  for (let i = 1; i < pageCount; i++) {
    const own = pages[i]?.ref.num as number;
    const mine = privates.filter((n) => n !== own && categories.get(n)?.page === i);
    part7.push(own, ...mine);
    pageCounts.push(1 + mine.length);
  }
  const part8 = byPart(Part.OtherPageShared);
  const part9 = [
    ...byPart(Part.PagesTree),
    ...(outlinesFirst ? [] : outlines),
    ...byPart(Part.Other),
  ];

  // Numbers: the second half from 1, then the linearization dictionary, part 4, the hint stream and
  // part 6.
  const renumber = new Map<number, number>();
  let next = 1;
  for (const num of [...part7, ...part8, ...part9]) renumber.set(num, next++);
  const secondHalfEnd = next - 1;
  const linNum = next++;
  for (const num of part4) renumber.set(num, next++);
  const hintNum = next++;
  for (const num of part6) renumber.set(num, next++);
  const firstHalfEnd = next - 1;
  const firstHalfStart = linNum;

  const ref = (r: PdfRef) => {
    const n = renumber.get(r.num);
    return n === undefined ? 'null' : `${n} 0 R`;
  };
  const encode = (num: number): Uint8Array =>
    serializeObject(renumber.get(num) as number, objectAt(num), ref);
  const bodies = new Map<number, Uint8Array>();
  for (const num of renumber.keys()) bodies.set(num, encode(num));
  const len = (num: number) => (bodies.get(num) as Uint8Array).length;

  // Layout without the hint stream: hint table offsets leave it out (Annex F.4).
  const header = headerOf(bytes);
  const LIN_SIZE = 200;
  const firstXref = (prev: number) => {
    let text = `xref\n${firstHalfStart} ${firstHalfEnd - firstHalfStart + 1}\n`;
    text += '0000000000 00000 n \n'.repeat(firstHalfEnd - firstHalfStart + 1);
    text += `trailer\n<< /Size ${firstHalfEnd + 1} /Prev ${String(prev).padEnd(20, ' ')}${trailerRest(doc, ref)} >>\nstartxref\n0\n%%EOF\n`;
    return text;
  };
  const firstXrefSize = firstXref(0).length;
  const part4Start = header.length + LIN_SIZE + firstXrefSize;
  const offsetsNoHint = new Map<number, number>();
  let at = part4Start;
  for (const num of part4) {
    offsetsNoHint.set(num, at);
    at += len(num);
  }
  const hintAt = at;
  for (const num of [...part6, ...part7, ...part8, ...part9]) {
    offsetsNoHint.set(num, at);
    at += len(num);
  }

  // Page offset hint table (Table F.3).
  const pageStarts = [first, ...pages.slice(1).map((p) => p.ref.num)];
  const groupLength = (start: number, count: number, order: number[]) => {
    const from = order.indexOf(start);
    let total = 0;
    for (let i = from; i < from + count; i++) total += len(order[i] as number);
    return total;
  };
  const order = [...part6, ...part7];
  const pageLengths = pageStarts.map((num, i) => groupLength(num, pageCounts[i] as number, order));
  const shared = [...part6, ...part8];
  const sharedIndex = new Map(shared.map((num, i) => [num, i]));
  const sharedSet = new Set([...byPart(Part.FirstPageShared), ...part8]);
  const pageShared = pages.map((_, i) =>
    i === 0
      ? []
      : [...(pageObjects[i] as Set<number>)]
          .sort((a, b) => a - b)
          .filter((n) => sharedSet.has(n))
          .map((n) => sharedIndex.get(n) as number),
  );
  const minObjects = Math.min(...pageCounts);
  const minLength = Math.min(...pageLengths);
  const bitsObjects = nbits(Math.max(...pageCounts) - minObjects);
  const bitsLength = nbits(Math.max(...pageLengths) - minLength);
  const bitsShared = nbits(Math.max(...pageShared.map((s) => s.length)));
  const bitsSharedId = nbits(shared.length);
  const w = new BitWriter();
  w.write(minObjects, 32);
  w.write(offsetsNoHint.get(first) as number, 32);
  w.write(bitsObjects, 16);
  w.write(minLength, 32);
  w.write(bitsLength, 16);
  w.write(0, 32); // least content offset
  w.write(0, 16);
  w.write(minLength, 32); // content length as page length (implementation note 127)
  w.write(bitsLength, 16);
  w.write(bitsShared, 16);
  w.write(bitsSharedId, 16);
  w.write(0, 16); // numerator bits
  w.write(4, 16); // denominator
  const row = (values: number[], bits: number) => {
    for (const v of values) w.write(v, bits);
    w.flush();
  };
  row(
    pageCounts.map((c) => c - minObjects),
    bitsObjects,
  );
  row(
    pageLengths.map((l) => l - minLength),
    bitsLength,
  );
  row(
    pageShared.map((s) => s.length),
    bitsShared,
  );
  row(pageShared.flat(), bitsSharedId);
  w.flush(); // numerators: no bits
  row(
    pages.map(() => 0),
    0,
  );
  row(
    pageLengths.map((l) => l - minLength),
    bitsLength,
  );
  const sharedTableAt = w.length;

  // Shared object hint table (Table F.5), one object per group.
  const sharedLengths = shared.map(len);
  const minShared = Math.min(...sharedLengths);
  const firstShared = part8[0];
  w.write(firstShared === undefined ? 0 : (renumber.get(firstShared) as number), 32);
  w.write(firstShared === undefined ? 0 : (offsetsNoHint.get(firstShared) as number), 32);
  w.write(part6.length, 32);
  w.write(shared.length, 32);
  w.write(0, 16);
  w.write(minShared, 32);
  const bitsGroup = nbits(Math.max(...sharedLengths) - minShared);
  w.write(bitsGroup, 16);
  row(
    sharedLengths.map((l) => l - minShared),
    bitsGroup,
  );
  row(
    shared.map(() => 0),
    1,
  );

  // Outline hint table (Table F.9 generic): the outline objects in a row.
  let outlineTableAt: number | undefined;
  const outlineStart = outlines[0];
  if (outlineStart !== undefined) {
    outlineTableAt = w.length;
    w.write(renumber.get(outlineStart) as number, 32);
    w.write(offsetsNoHint.get(outlineStart) as number, 32);
    w.write(outlines.length, 32);
    w.write(
      outlines.reduce((sum, n) => sum + len(n), 0),
      32,
    );
  }
  const hintData = w.result();
  const hintObject = concatBytes([
    ascii(
      `${hintNum} 0 obj\n<< /S ${sharedTableAt}${outlineTableAt === undefined ? '' : ` /O ${outlineTableAt}`} /Length ${hintData.length} >>\nstream\n`,
    ),
    hintData,
    ascii('\nendstream\nendobj\n'),
  ]);
  const hintLength = hintObject.length;

  // Real offsets: everything from the hint stream on moves by its length.
  const offsets = new Map<number, number>();
  for (const [num, offset] of offsetsNoHint)
    offsets.set(num, offset >= hintAt ? offset + hintLength : offset);
  const mainXrefAt = at + hintLength;
  let mainXref = `xref\n0 ${secondHalfEnd + 1}`;
  const zeroAt = mainXrefAt + mainXref.length;
  mainXref += '\n0000000000 65535 f \n';
  const byNewNumber = new Map<number, number>();
  for (const [old, n] of renumber) byNewNumber.set(n, offsets.get(old) as number);
  for (let n = 1; n <= secondHalfEnd; n++) mainXref += entry(byNewNumber.get(n) as number);
  const firstXrefAt = header.length + LIN_SIZE;
  mainXref += `trailer\n<< /Size ${secondHalfEnd + 1} >>\nstartxref\n${firstXrefAt}\n%%EOF\n`;
  const fileLength = mainXrefAt + mainXref.length;

  const linAt = header.length;
  const endOfFirstPage =
    (offsets.get(part6.at(-1) as number) as number) + len(part6.at(-1) as number);
  const linDict = `${linNum} 0 obj\n<< /Linearized 1 /L ${fileLength} /H [ ${hintAt} ${hintLength} ] /O ${renumber.get(first)} /E ${endOfFirstPage} /N ${pageCount} /T ${zeroAt} >>`;
  const linEnd = '\nendobj\n';
  if (linDict.length + linEnd.length > LIN_SIZE) {
    throw new PdfError('the linearization dictionary is too long');
  }
  // Padded inside the object: PDF/A wants endobj followed by an end of line.
  const lin = linDict.padEnd(LIN_SIZE - linEnd.length, ' ') + linEnd;

  let first_ = firstXref(mainXrefAt);
  const entries: string[] = [entry(linAt)];
  for (const num of part4) entries.push(entry(offsets.get(num) as number));
  entries.push(entry(hintAt));
  for (const num of part6) entries.push(entry(offsets.get(num) as number));
  const headLine = `xref\n${firstHalfStart} ${firstHalfEnd - firstHalfStart + 1}\n`;
  first_ = headLine + entries.join('') + first_.slice(headLine.length + entries.length * 20);
  if (first_.length !== firstXrefSize) throw new PdfError('the first-page cross-reference moved');

  const out = concatBytes([
    header,
    ascii(lin),
    ascii(first_),
    ...part4.map((n) => bodies.get(n) as Uint8Array),
    hintObject,
    ...[...part6, ...part7, ...part8, ...part9].map((n) => bodies.get(n) as Uint8Array),
    ascii(mainXref),
  ]);
  if (out.length !== fileLength) throw new PdfError('the linearized file has the wrong length');
  return out;
}

const entry = (offset: number): string => `${String(offset).padStart(10, '0')} 00000 n \n`;

function trailerRest(doc: PdfDocument, ref: (r: PdfRef) => string): string {
  let out = ` /Root ${ref(doc.trailerValue('Root') as PdfRef)}`;
  const info = doc.trailerValue('Info');
  if (isRef(info)) out += ` /Info ${ref(info)}`;
  const id = doc.trailerValue('ID');
  if (Array.isArray(id)) out += ` /ID ${serializeValue(id)}`;
  return out;
}

/** The file's own header line and binary comment, or a PDF 1.7 one. */
function headerOf(bytes: Uint8Array): Uint8Array {
  const text = latin1(bytes.subarray(0, 64));
  const end = text.indexOf('\n');
  const version = text.startsWith('%PDF-') && end > 0 ? text.slice(0, end).trim() : '%PDF-1.7';
  return concatBytes([ascii(`${version}\n%`), Uint8Array.of(0xe2, 0xe3, 0xcf, 0xd3), ascii('\n')]);
}

function serializeObject(num: number, value: PdfValue, ref: (r: PdfRef) => string): Uint8Array {
  if (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    value.kind === 'stream'
  ) {
    const map = new Map(value.dict.map);
    map.set('Length', value.raw.length);
    return concatBytes([
      ascii(`${num} 0 obj\n${serializeValue({ kind: 'dict', map }, ref)}\nstream\n`),
      value.raw,
      ascii('\nendstream\nendobj\n'),
    ]);
  }
  return ascii(`${num} 0 obj\n${serializeValue(value, ref)}\nendobj\n`);
}

function ascii(text: string): Uint8Array {
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i);
  return out;
}

function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

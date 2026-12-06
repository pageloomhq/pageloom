import type { PdfDocument } from './document';
import { damaged, PdfParseError } from './error';
import { dictOf, isRef, type PdfDict, type PdfRef, type PdfValue } from './value';

export interface PageEntry {
  ref: PdfRef;
  dict: PdfDict;
  /** Resources, MediaBox, CropBox and Rotate from the page tree above. */
  inherited: Map<string, PdfValue>;
}

export type Box = [number, number, number, number];

export interface PdfPage {
  /** From 1. */
  number: number;
  ref: PdfRef;
  dict: PdfDict;
  mediaBox: Box;
  /** Inside the media box. */
  cropBox: Box;
  /** 0, 90, 180 or 270. */
  rotate: 0 | 90 | 180 | 270;
  userUnit: number;
  /** In points, as shown: the crop box times the user unit, turned by `rotate`. */
  width: number;
  height: number;
  /** A dictionary or a reference to one; the page's own or inherited. */
  resources: PdfValue;
  /** References to the content streams, in order. */
  contents: PdfRef[];
}

const INHERITED = ['Resources', 'MediaBox', 'CropBox', 'Rotate'];
/** The largest page PDF allows, in points. */
const LARGEST = 14_400;

export function collectPages(doc: PdfDocument): PageEntry[] {
  const root = doc.follow(doc.catalog().map.get('Pages'));
  const first = doc.catalog().map.get('Pages');
  if (!dictOf(root) || !isRef(first)) throw damaged('the file has no page tree');
  const pages: PageEntry[] = [];
  const seen = new Set<number>();
  const stack: { ref: PdfRef; inherited: Map<string, PdfValue>; depth: number }[] = [
    { ref: first, inherited: new Map(), depth: 0 },
  ];
  while (stack.length > 0) {
    const { ref, inherited, depth } = stack.pop() as (typeof stack)[number];
    if (seen.has(ref.num)) throw damaged('the page tree has a loop');
    seen.add(ref.num);
    doc.budget.spend();
    const dict = dictOf(doc.follow(ref));
    if (!dict) continue;
    const here = new Map(inherited);
    for (const key of INHERITED) {
      const v = dict.map.get(key);
      if (v !== undefined) here.set(key, v);
    }
    const kids = doc.follow(dict.map.get('Kids'));
    if (Array.isArray(kids)) {
      if (depth >= doc.limits.maxDepth)
        throw new PdfParseError('pdf.limit', 'the page tree is too deep');
      for (let i = kids.length - 1; i >= 0; i--) {
        const kid = kids[i];
        if (isRef(kid)) stack.push({ ref: kid, inherited: here, depth: depth + 1 });
      }
      continue;
    }
    if (pages.length >= doc.limits.maxPages)
      throw new PdfParseError('pdf.limit', 'the file has too many pages');
    pages.push({ ref, dict, inherited: here });
  }
  return pages;
}

function box(doc: PdfDocument, entry: PageEntry, key: string): Box | undefined {
  const v = doc.follow(entry.inherited.get(key));
  if (!Array.isArray(v) || v.length !== 4) return undefined;
  const n = v.map((item) => doc.follow(item));
  if (!n.every((x): x is number => typeof x === 'number' && Number.isFinite(x))) return undefined;
  const [a, b, c, d] = n as Box;
  return [Math.min(a, c), Math.min(b, d), Math.max(a, c), Math.max(b, d)];
}

export function pageInfo(doc: PdfDocument, entry: PageEntry, number: number): PdfPage {
  const mediaBox = box(doc, entry, 'MediaBox');
  if (!mediaBox) throw damaged(`page ${number} has no MediaBox`);
  let cropBox: Box = box(doc, entry, 'CropBox') ?? mediaBox;
  cropBox = [
    Math.max(cropBox[0], mediaBox[0]),
    Math.max(cropBox[1], mediaBox[1]),
    Math.min(cropBox[2], mediaBox[2]),
    Math.min(cropBox[3], mediaBox[3]),
  ];
  if (cropBox[2] <= cropBox[0] || cropBox[3] <= cropBox[1]) cropBox = mediaBox;
  const unit = doc.follow(entry.dict.map.get('UserUnit'));
  const userUnit = typeof unit === 'number' && unit > 0 && unit <= 75_000 ? unit : 1;
  const turn = doc.follow(entry.inherited.get('Rotate'));
  const degrees =
    typeof turn === 'number' && Number.isInteger(turn) && turn % 90 === 0
      ? ((turn % 360) + 360) % 360
      : 0;
  const wide = (cropBox[2] - cropBox[0]) * userUnit;
  const high = (cropBox[3] - cropBox[1]) * userUnit;
  const swap = degrees === 90 || degrees === 270;
  const width = swap ? high : wide;
  const height = swap ? wide : high;
  if (!(width > 0 && height > 0) || width > LARGEST * userUnit || height > LARGEST * userUnit) {
    throw damaged(`page ${number} has a size out of range`);
  }
  const resources = entry.inherited.get('Resources') ?? null;
  const contents = doc.follow(entry.dict.map.get('Contents'));
  const list = Array.isArray(contents) ? contents : [entry.dict.map.get('Contents')];
  return {
    number,
    ref: entry.ref,
    dict: entry.dict,
    mediaBox,
    cropBox,
    rotate: degrees as PdfPage['rotate'],
    userUnit,
    width,
    height,
    resources,
    contents: list.filter(isRef),
  };
}

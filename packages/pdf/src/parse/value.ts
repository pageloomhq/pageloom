export interface PdfName {
  readonly kind: 'name';
  readonly value: string;
}
export interface PdfString {
  readonly kind: 'string';
  readonly bytes: Uint8Array;
}
export interface PdfRef {
  readonly kind: 'ref';
  readonly num: number;
  readonly gen: number;
}
export interface PdfDict {
  readonly kind: 'dict';
  readonly map: Map<string, PdfValue>;
}
export interface PdfStream {
  readonly kind: 'stream';
  readonly dict: PdfDict;
  /** The data as stored, still encoded. */
  readonly raw: Uint8Array;
}
export type PdfValue =
  | null
  | boolean
  | number
  | PdfName
  | PdfString
  | PdfRef
  | PdfDict
  | PdfStream
  | PdfValue[];

export const isRef = (v: PdfValue | undefined): v is PdfRef =>
  typeof v === 'object' && v !== null && !Array.isArray(v) && v.kind === 'ref';

export const isName = (v: PdfValue | undefined, value?: string): v is PdfName =>
  typeof v === 'object' &&
  v !== null &&
  !Array.isArray(v) &&
  v.kind === 'name' &&
  (value === undefined || v.value === value);

/** The dictionary of a dictionary or a stream. */
export function dictOf(v: PdfValue | undefined): PdfDict | undefined {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return undefined;
  if (v.kind === 'dict') return v;
  return v.kind === 'stream' ? v.dict : undefined;
}

export const isStream = (v: PdfValue | undefined): v is PdfStream =>
  typeof v === 'object' && v !== null && !Array.isArray(v) && v.kind === 'stream';

export const ref = (num: number, gen = 0): PdfRef => ({ kind: 'ref', num, gen });

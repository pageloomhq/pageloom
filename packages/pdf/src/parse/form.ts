// The interactive form fields of a PDF (AcroForm), for importing a fillable PDF as a template
// (build item 3.10, adr/0146). Reads names, kinds, places and choices; never values or scripts.
import type { PdfDocument } from './document';
import { guard } from './error';
import { dictOf, isName, isRef, type PdfDict, type PdfString, type PdfValue } from './value';

export type FormFieldKind = 'text' | 'checkbox' | 'radio' | 'choice' | 'signature' | 'button';

export interface FormWidget {
  /** From 1. */
  page: number;
  /** Points from the page's top-left corner, as shown (the crop box), before any page rotation. */
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface FormField {
  /** The full name: the names of its parents and its own, joined by dots. */
  name: string;
  kind: FormFieldKind;
  widgets: FormWidget[];
  multiline: boolean;
  /** Choices of a list or combo box. */
  options: string[];
  maxLength?: number;
  /** From the default appearance (`/DA`), when it gives one other than 0 (auto). */
  fontSize?: number;
}

/** The most fields and widgets one import reads. */
export const MOST_FORM_FIELDS = 2_000;

const MULTILINE = 1 << 12;
const RADIO = 1 << 15;
const PUSHBUTTON = 1 << 16;

/** A PDF text string: UTF-16 with a byte order mark, else PDFDocEncoding read as Latin-1. */
export function textString(value: PdfValue | undefined): string {
  if (!value || typeof value !== 'object' || Array.isArray(value) || value.kind !== 'string') {
    return '';
  }
  const { bytes } = value as PdfString;
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    let out = '';
    for (let i = 2; i + 1 < bytes.length; i += 2) {
      out += String.fromCharCode((bytes[i] as number) * 256 + (bytes[i + 1] as number));
    }
    return out;
  }
  let out = '';
  for (const byte of bytes) out += String.fromCharCode(byte);
  return out;
}

/** The fields of the document's form, in the order the form lists them; empty without a form. */
export function formFields(doc: PdfDocument): FormField[] {
  return guard(() => {
    const form = dictOf(doc.resolve(doc.catalog().map.get('AcroForm')));
    const top = form ? doc.resolve(form.map.get('Fields')) : null;
    if (!Array.isArray(top)) return [];
    // Pages by the number of their object, for widgets that name theirs, and by their annotations.
    const pages = new Map<number, { number: number; x0: number; y1: number }>();
    const onPage = new Map<number, number>();
    for (let n = 1; n <= doc.pageCount; n += 1) {
      const page = doc.page(n);
      const place = { number: n, x0: page.cropBox[0], y1: page.cropBox[3] };
      pages.set(page.ref.num, place);
      const annots = doc.resolve(page.dict.map.get('Annots'));
      if (Array.isArray(annots)) {
        for (const annot of annots) if (isRef(annot)) onPage.set(annot.num, n);
      }
    }
    const fields: FormField[] = [];
    let budget = MOST_FORM_FIELDS;
    const seen = new Set<number>();

    const widgetOf = (dict: PdfDict, num: number | undefined): FormWidget | undefined => {
      const rect = doc.resolve(dict.map.get('Rect'));
      if (!Array.isArray(rect) || rect.length !== 4) return undefined;
      const [a, b, c, d] = rect.map((v) => (typeof v === 'number' ? v : Number.NaN)) as number[];
      if (![a, b, c, d].every((v) => Number.isFinite(v))) return undefined;
      const p = dict.map.get('P');
      const pageNumber =
        (isRef(p) ? pages.get(p.num)?.number : undefined) ??
        (num !== undefined ? onPage.get(num) : undefined);
      if (pageNumber === undefined) return undefined;
      const place = [...pages.values()].find((one) => one.number === pageNumber);
      if (!place) return undefined;
      const left = Math.min(a as number, c as number);
      const right = Math.max(a as number, c as number);
      const bottom = Math.min(b as number, d as number);
      const topEdge = Math.max(b as number, d as number);
      return {
        page: pageNumber,
        x: left - place.x0,
        y: place.y1 - topEdge,
        width: right - left,
        height: topEdge - bottom,
      };
    };

    const walk = (
      value: PdfValue,
      parent: {
        name: string;
        type?: string | undefined;
        flags: number;
        da?: string | undefined;
        opt?: PdfValue | undefined;
      },
      depth: number,
    ) => {
      if (depth > 32 || budget <= 0) return;
      const num = isRef(value) ? value.num : undefined;
      if (num !== undefined) {
        if (seen.has(num)) return;
        seen.add(num);
      }
      const dict = dictOf(doc.resolve(value));
      if (!dict) return;
      budget -= 1;
      const own = textString(doc.resolve(dict.map.get('T')));
      const name = own ? (parent.name ? `${parent.name}.${own}` : own) : parent.name;
      const ft = doc.resolve(dict.map.get('FT'));
      const ff = doc.resolve(dict.map.get('Ff'));
      const da = textString(doc.resolve(dict.map.get('DA')));
      const here = {
        name,
        type: isName(ft) ? ft.value : parent.type,
        flags: typeof ff === 'number' ? ff : parent.flags,
        ...((da || parent.da) && { da: da || parent.da }),
        opt: dict.map.get('Opt') ?? parent.opt,
      };
      const kids = doc.resolve(dict.map.get('Kids'));
      // Kids with names are fields of their own; kids without are this field's widgets.
      const kidList = Array.isArray(kids) ? kids : [];
      const childFields = kidList.filter((kid) => {
        const kidDict = dictOf(doc.resolve(kid));
        return kidDict?.map.has('T');
      });
      if (childFields.length > 0) {
        for (const kid of childFields) walk(kid, here, depth + 1);
        return;
      }
      const widgets: FormWidget[] = [];
      if (kidList.length > 0) {
        for (const kid of kidList) {
          const kidDict = dictOf(doc.resolve(kid));
          const widget = kidDict && widgetOf(kidDict, isRef(kid) ? kid.num : undefined);
          if (widget) widgets.push(widget);
        }
      } else {
        const widget = widgetOf(dict, num);
        if (widget) widgets.push(widget);
      }
      if (!name || !here.type || widgets.length === 0) return;
      const kind: FormFieldKind =
        here.type === 'Tx'
          ? 'text'
          : here.type === 'Ch'
            ? 'choice'
            : here.type === 'Sig'
              ? 'signature'
              : here.flags & PUSHBUTTON
                ? 'button'
                : here.flags & RADIO
                  ? 'radio'
                  : 'checkbox';
      const opt = doc.resolve(here.opt);
      const options = Array.isArray(opt)
        ? opt.map((item) => {
            const resolved = doc.resolve(item);
            return Array.isArray(resolved)
              ? textString(doc.resolve(resolved[1]))
              : textString(resolved);
          })
        : [];
      const maxLen = doc.resolve(dict.map.get('MaxLen'));
      // `/Helv 12 Tf 0 g`: the number before `Tf`.
      const tokens = (here.da ?? '').split(' ').filter((token) => token.length > 0);
      const at = tokens.indexOf('Tf');
      const size = at > 0 ? Number(tokens[at - 1]) : 0;
      const fontSize = Number.isFinite(size) ? size : 0;
      fields.push({
        name,
        kind,
        widgets,
        multiline: kind === 'text' && (here.flags & MULTILINE) !== 0,
        options,
        ...(typeof maxLen === 'number' && maxLen > 0 && { maxLength: maxLen }),
        ...(fontSize > 0 && { fontSize }),
      });
    };
    for (const field of top) walk(field, { name: '', flags: 0 }, 0);
    return fields;
  });
}

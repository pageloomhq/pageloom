// Fillable form fields (adr/0176): each field is one widget annotation that is also the field, with
// appearance streams that show what it holds. A starting value is shown as the engine set it, in the
// document's embedded fonts; what the reader types is drawn by the reader with its own Helvetica.
import type { FormFieldSpec } from '@pageloom/display-list';
import type { PageField } from './content';
import { PdfError } from './error';
import { textString } from './metadata';
import type { ObjectBody } from './object';
import { formatNumber } from './syntax';

/** The field flags of ISO 32000-1, table 221, 226 and 228. */
const READ_ONLY = 1;
const REQUIRED = 1 << 1;
const MULTILINE = 1 << 12;
const COMBO = 1 << 17;

/** The Helvetica the form's default text names, for what the reader types. */
export const HELVETICA_FONT =
  '/Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding';

export interface FieldObjects {
  /** The widget, which is also the field, without its `/StructParent`. */
  dict: string;
  /** Its appearance streams, by object number. */
  streams: { id: number; body: ObjectBody }[];
  /** Whether a value is left for the reader to draw. */
  needsAppearance: boolean;
}

/** An appearance that draws nothing: the page draws the field's box. */
const blank = (width: number, height: number): ObjectBody => ({
  dict: `/Type /XObject /Subtype /Form /BBox [0 0 ${formatNumber(width)} ${formatNumber(height)}]`,
  stream: new Uint8Array(0),
});

/** A tick, drawn as a path, so that no font is needed. */
function tick(width: number, height: number): ObjectBody {
  const side = Math.min(width, height);
  const [x0, y0] = [(width - side) / 2, (height - side) / 2];
  const at = (x: number, y: number) =>
    `${formatNumber(x0 + x * side)} ${formatNumber(y0 + y * side)}`;
  const line = formatNumber(Math.max(0.5, side * 0.12));
  return {
    dict: `/Type /XObject /Subtype /Form /BBox [0 0 ${formatNumber(width)} ${formatNumber(height)}]`,
    stream: new TextEncoder().encode(
      `q 0 G ${line} w 1 J 1 j ${at(0.2, 0.52)} m ${at(0.42, 0.28)} l ${at(0.8, 0.75)} l S Q\n`,
    ),
  };
}

/**
 * The objects of one field: the widget dictionary, whose number the caller has, and its appearance
 * streams, numbered with `take`. `resources` is the document's resource dictionary, whose fonts the
 * value is shown in.
 */
export function fieldObjects(
  { rect, field, shown }: PageField,
  name: string,
  page: number,
  resources: number,
  take: () => number,
  pdfA: boolean,
): FieldObjects {
  const [left, bottom, right, top] = rect;
  const width = right - left;
  const height = top - bottom;
  const area = rect.map(formatNumber).join(' ');
  let flags = (field.readOnly ? READ_ONLY : 0) | (field.required ? REQUIRED : 0);
  const entries = [
    '/Type /Annot /Subtype /Widget /F 4',
    `/Rect [${area}] /P ${page} 0 R /T ${textString(name)}`,
    ...(field.label !== undefined ? [`/TU ${textString(field.label)}`] : []),
  ];
  const streams: FieldObjects['streams'] = [];
  const stream = (body: ObjectBody) => {
    const id = take();
    streams.push({ id, body });
    return id;
  };
  let needsAppearance = false;
  const size = field.fontSize ?? 0;
  if (field.kind === 'checkbox') {
    const state = field.checked ? '/Yes' : '/Off';
    const yes = stream(tick(width, height));
    const off = stream(blank(width, height));
    entries.push(
      `/FT /Btn /V ${state} /AS ${state} /DA (/Helv 0 Tf 0 g) /MK << /CA (4) >>`,
      `/AP << /N << /Yes ${yes} 0 R /Off ${off} 0 R >> >>`,
    );
  } else if (field.kind === 'signature') {
    entries.push(`/FT /Sig /AP << /N ${stream(blank(width, height))} 0 R >>`);
  } else {
    const multiline = field.kind === 'multiline';
    const value = field.value === '' ? undefined : field.value;
    // The value as the engine set it, in the document's own fonts, moved from page space into the box.
    const appearance =
      shown !== undefined && shown !== ''
        ? {
            dict: `/Type /XObject /Subtype /Form /BBox [0 0 ${formatNumber(width)} ${formatNumber(height)}] /Resources ${resources} 0 R`,
            stream: new TextEncoder().encode(
              `/Tx BMC\nq 1 1 ${formatNumber(Math.max(0, width - 2))} ${formatNumber(Math.max(0, height - 2))} re W n\n1 0 0 1 ${formatNumber(-left)} ${formatNumber(-bottom)} cm\n${shown}Q\nEMC\n`,
            ),
          }
        : blank(width, height);
    if (value !== undefined && (shown === undefined || shown === '')) {
      // Nothing set it: the reader draws it, which an archival file may not leave to it.
      if (pdfA) throw new PdfError('a PDF/A form field needs its value laid out to show it');
      needsAppearance = true;
    }
    if (field.kind === 'choice') {
      flags |= COMBO;
      const options = (field.options ?? []).map(textString).join(' ');
      entries.push(`/FT /Ch /Opt [${options}]`);
    } else {
      if (multiline) flags |= MULTILINE;
      entries.push('/FT /Tx');
      if (field.maxLength !== undefined) entries.push(`/MaxLen ${field.maxLength}`);
    }
    if (value !== undefined) entries.push(`/V ${textString(value)}`);
    entries.push(`/DA (/Helv ${formatNumber(size)} Tf 0 g) /AP << /N ${stream(appearance)} 0 R >>`);
  }
  if (flags !== 0) entries.push(`/Ff ${flags}`);
  return { dict: entries.join(' '), streams, needsAppearance };
}

/** Field names in the order shown, made unique with a number where one repeats. */
export function fieldNamer(): (name: string) => string {
  const used = new Set<string>();
  return (name) => {
    let unique = name;
    for (let n = 2; used.has(unique); n++) unique = `${name}_${n}`;
    used.add(unique);
    return unique;
  };
}

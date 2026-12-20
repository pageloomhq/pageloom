// .xlsx (Office Open XML spreadsheets) for bulk generation (adr/0168): the sheets' cells as strings,
// numbers, booleans, and dates as ISO text. Formulas give their cached values. Size limits stop
// zip bombs before anything is inflated past them.
import { unzipSync } from 'fflate';
import type { Cell } from './csv';
import { scanXml } from './xml';

/** Bytes one part of the file may inflate to, and all parts together. */
const MOST_PART = 64 * 1024 * 1024;
const MOST_TOTAL = 128 * 1024 * 1024;

export class SpreadsheetError extends Error {
  override name = 'SpreadsheetError';
}

export interface Workbook {
  sheets: string[];
  /** The rows of a sheet (by name; the first when left out), as cells. */
  rows(sheet?: string, maxRows?: number): Cell[][];
}

const decoder = new TextDecoder();

/** Column letters of a cell reference (`AB12`) as a 0-based index. */
function columnOf(ref: string): number {
  let n = 0;
  for (const ch of ref) {
    const code = ch.charCodeAt(0);
    if (code < 65 || code > 90) break;
    n = n * 26 + (code - 64);
  }
  return n - 1;
}

/** Built-in number formats that show dates and times (ECMA-376 18.8.30). */
const DATE_FORMATS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);

/** Whether a custom format code shows a date: d, m, y, h or s outside quotes and brackets. */
function isDateCode(code: string): boolean {
  let quoted = false;
  let bracket = false;
  for (let i = 0; i < code.length; i += 1) {
    const ch = (code[i] as string).toLowerCase();
    if (ch === '"') quoted = !quoted;
    else if (quoted) continue;
    else if (ch === '\\') i += 1;
    else if (ch === '[') bracket = true;
    else if (ch === ']') bracket = false;
    else if (!bracket && 'dmyhs'.includes(ch)) return true;
  }
  return false;
}

/** An Excel serial day as ISO text: a date, or a date and time when it has a fraction. */
export function serialToIso(serial: number, date1904: boolean): string {
  const epoch = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
  const ms = Math.round(serial * 86_400_000);
  const iso = new Date(epoch + ms).toISOString();
  return Number.isInteger(serial) ? iso.slice(0, 10) : `${iso.slice(0, 19)}Z`;
}

export function readXlsx(bytes: Uint8Array): Workbook {
  let total = 0;
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, {
      filter: (file) => {
        if (
          !file.name.startsWith('xl/') ||
          (!file.name.endsWith('.xml') && !file.name.endsWith('.rels'))
        ) {
          return false;
        }
        total += file.originalSize;
        if (file.originalSize > MOST_PART || total > MOST_TOTAL) {
          throw new SpreadsheetError('The spreadsheet is too large once unpacked.');
        }
        return true;
      },
    });
  } catch (error) {
    if (error instanceof SpreadsheetError) throw error;
    throw new SpreadsheetError('The file is not a readable .xlsx workbook.');
  }
  const text = (name: string) => {
    const file = files[name];
    return file ? decoder.decode(file) : undefined;
  };
  const workbook = text('xl/workbook.xml');
  if (!workbook) throw new SpreadsheetError('The file is not a readable .xlsx workbook.');

  // Sheets in order, with the part each is stored in.
  const relTargets = new Map<string, string>();
  scanXml(text('xl/_rels/workbook.xml.rels') ?? '', (e) => {
    if (e.kind === 'open' && e.name === 'Relationship' && e.attrs.Id && e.attrs.Target) {
      const target = e.attrs.Target.startsWith('/')
        ? e.attrs.Target.slice(1)
        : `xl/${e.attrs.Target}`;
      relTargets.set(e.attrs.Id, target);
    }
  });
  const sheets: { name: string; part: string }[] = [];
  let date1904 = false;
  scanXml(workbook, (e) => {
    if (e.kind !== 'open') return;
    if (e.name === 'workbookPr') date1904 = e.attrs.date1904 === '1' || e.attrs.date1904 === 'true';
    if (e.name === 'sheet' && e.attrs.name && e.attrs.id) {
      const part = relTargets.get(e.attrs.id);
      if (part) sheets.push({ name: e.attrs.name, part });
    }
  });
  if (sheets.length === 0) throw new SpreadsheetError('The workbook has no sheets.');

  // Shared strings: rich text runs joined, phonetic hints left out.
  const shared: string[] = [];
  {
    let current: string | null = null;
    let inText = false;
    let phonetic = 0;
    scanXml(text('xl/sharedStrings.xml') ?? '', (e) => {
      if (e.kind === 'open' && e.name === 'si') current = '';
      else if (e.kind === 'close' && e.name === 'si') {
        shared.push(current ?? '');
        current = null;
      } else if (e.name === 'rPh')
        phonetic += e.kind === 'open' && !e.selfClosing ? 1 : e.kind === 'close' ? -1 : 0;
      else if (e.name === 't') inText = e.kind === 'open' && !e.selfClosing;
      else if (e.kind === 'text' && inText && phonetic === 0 && current !== null) current += e.text;
    });
  }

  // Which cell styles show dates.
  const customDates = new Set<number>();
  const dateStyles: boolean[] = [];
  {
    let inXfs = false;
    scanXml(text('xl/styles.xml') ?? '', (e) => {
      if (e.kind === 'open' && e.name === 'numFmt' && e.attrs.numFmtId && e.attrs.formatCode) {
        if (isDateCode(e.attrs.formatCode)) customDates.add(Number(e.attrs.numFmtId));
      }
      if (e.name === 'cellXfs') inXfs = e.kind === 'open' && !e.selfClosing;
      else if (inXfs && e.kind === 'open' && e.name === 'xf') {
        const id = Number(e.attrs.numFmtId ?? 0);
        dateStyles.push(DATE_FORMATS.has(id) || customDates.has(id));
      }
    });
  }

  return {
    sheets: sheets.map((s) => s.name),
    rows(name, maxRows = Number.POSITIVE_INFINITY) {
      const sheet = name === undefined ? sheets[0] : sheets.find((s) => s.name === name);
      if (!sheet) throw new SpreadsheetError(`The workbook has no sheet named "${name}".`);
      const xml = text(sheet.part);
      if (xml === undefined)
        throw new SpreadsheetError(`The sheet "${sheet.name}" could not be read.`);
      const rows: Cell[][] = [];
      let row: Cell[] | null = null;
      let rowIndex = -1;
      let col = -1;
      let type = 'n';
      let style = 0;
      let value: string | null = null;
      let inValue = false;
      let inInline = false;
      scanXml(xml, (e) => {
        if (e.kind === 'open' && e.name === 'row') {
          const r = Number(e.attrs.r);
          rowIndex = Number.isInteger(r) && r > 0 ? r - 1 : rowIndex + 1;
          if (rowIndex >= maxRows) throw new RangeError('too many rows');
          row = [];
          rows[rowIndex] = row;
          col = -1;
          if (e.selfClosing) row = null;
        } else if (e.kind === 'close' && e.name === 'row') {
          row = null;
        } else if (e.kind === 'open' && e.name === 'c' && row) {
          col = e.attrs.r ? columnOf(e.attrs.r) : col + 1;
          type = e.attrs.t ?? 'n';
          style = Number(e.attrs.s ?? 0);
          value = null;
          if (e.selfClosing) value = null;
        } else if (e.kind === 'close' && e.name === 'c' && row) {
          let cell: Cell = null;
          if (value !== null) {
            if (type === 's') cell = shared[Number(value)] ?? '';
            else if (type === 'str' || type === 'inlineStr') cell = value;
            else if (type === 'b') cell = value === '1';
            else if (type === 'e') cell = null;
            else if (type === 'd') cell = value;
            else {
              const n = Number(value);
              cell = !Number.isFinite(n) ? value : dateStyles[style] ? serialToIso(n, date1904) : n;
            }
          }
          if (col >= 0 && col < 1000) row[col] = cell;
        } else if (e.name === 'v') {
          inValue = e.kind === 'open' && !e.selfClosing;
          if (inValue) value = '';
        } else if (e.name === 'is') {
          inInline = e.kind === 'open' && !e.selfClosing;
          if (inInline) value = '';
        } else if (e.kind === 'text' && (inValue || inInline) && value !== null) {
          value += e.text;
        }
      });
      // Missing rows and cells are empty.
      const out: Cell[][] = [];
      for (let r = 0; r < rows.length; r += 1) {
        const cells = rows[r] ?? [];
        out.push(Array.from({ length: cells.length }, (_, i) => cells[i] ?? null));
      }
      return out;
    },
  };
}

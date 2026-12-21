// Reads a spreadsheet into records for a template (build item 5.2, adr/0168): a dry run that changes
// and charges nothing. The records then go to `POST .../jobs` as they are.
import type { DataSchemaNode, PageloomError } from '@pageloom/core';
import { pinned } from '../../common/api-key';
import { type Cell, readCsv } from '../../common/spreadsheet/csv';
import { fieldsOf, rowsToRecords, suggestMapping } from '../../common/spreadsheet/records';
import { SpreadsheetError as ReadError, readXlsx } from '../../common/spreadsheet/xlsx';
import { dataErrors } from '../generate/generate.service';
import { MOST_RECORDS } from '../jobs/jobs.schema';
import { templatesService } from '../templates/templates.service';
import type { ReadSpreadsheet } from './spreadsheets.schema';
import { SpreadsheetError } from './spreadsheets.schema';

/** Rows one sheet may have (records can be fewer when rows are grouped). */
const MOST_ROWS = 50_000;
const MOST_PROBLEMS = 100;

const isZip = (bytes: Uint8Array) => bytes[0] === 0x50 && bytes[1] === 0x4b;

function sheetRows(bytes: Uint8Array, sheet: string | undefined) {
  if (isZip(bytes)) {
    const book = readXlsx(bytes);
    const name = sheet ?? (book.sheets[0] as string);
    return { sheets: book.sheets, sheet: name, rows: book.rows(name, MOST_ROWS + 1) };
  }
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    // Older exports in Windows-1252.
    text = new TextDecoder('windows-1252').decode(bytes);
  }
  if (text.includes('\u0000')) throw new ReadError('not text');
  return { sheets: [], sheet: null, rows: readCsv(text, { maxRows: MOST_ROWS + 1 }) as Cell[][] };
}

function parseMapping(given: string | unknown[], columns: number): (string | null)[] {
  let value: unknown = given;
  if (typeof given === 'string') {
    try {
      value = JSON.parse(given);
    } catch {
      throw SpreadsheetError.MAPPING_INVALID();
    }
  }
  if (
    !Array.isArray(value) ||
    value.length > columns ||
    !value.every((v) => v === null || (typeof v === 'string' && v.length <= 300))
  ) {
    throw SpreadsheetError.MAPPING_INVALID();
  }
  return Array.from({ length: columns }, (_, i) => (value as (string | null)[])[i] ?? null);
}

export const spreadsheetsService = {
  /** A file's records for a template: the shared step of a read and of a scheduled run. */
  records(
    bytes: Uint8Array,
    template: unknown,
    options: {
      sheet?: string | undefined;
      mapping?: string | unknown[] | undefined;
      groupBy?: number | undefined;
    },
  ) {
    let read: ReturnType<typeof sheetRows>;
    try {
      read = sheetRows(bytes, options.sheet);
    } catch (error) {
      if (error instanceof RangeError) {
        throw SpreadsheetError.SPREADSHEET_TOO_LARGE(`A sheet may have at most ${MOST_ROWS} rows.`);
      }
      if (error instanceof ReadError) throw SpreadsheetError.SPREADSHEET_UNREADABLE(error.message);
      throw SpreadsheetError.SPREADSHEET_UNREADABLE();
    }
    return this.rowsRecords(read, template, options);
  },

  /** Rows (a header row first) to records for a template: mapping and grouping as for a file. */
  rowsRecords<R extends { rows: Cell[][] }>(
    read: R,
    template: unknown,
    options: { mapping?: string | unknown[] | undefined; groupBy?: number | undefined },
  ) {
    if (read.rows.length > MOST_ROWS + 1) {
      throw SpreadsheetError.SPREADSHEET_TOO_LARGE(`A sheet may have at most ${MOST_ROWS} rows.`);
    }
    const [header, ...data] = read.rows;
    if (!header || header.every((c) => c === null || c === ''))
      throw SpreadsheetError.SPREADSHEET_EMPTY();
    const columns = header.map((c) => (c === null ? '' : String(c).trim()));
    const fields = fieldsOf((template as { dataSchema?: DataSchemaNode }).dataSchema);
    const mapping =
      options.mapping === undefined
        ? suggestMapping(columns, fields)
        : parseMapping(options.mapping, columns.length);
    const known = new Set(fields.map((f) => f.path));
    for (const path of mapping) {
      if (path !== null && !known.has(path)) {
        throw SpreadsheetError.MAPPING_INVALID(`The template's data has no field "${path}".`);
      }
    }
    const groupBy =
      options.groupBy !== undefined && options.groupBy < columns.length
        ? options.groupBy
        : undefined;
    const records = rowsToRecords(data, { mapping, fields, groupBy });
    if (records.length > MOST_RECORDS) {
      throw SpreadsheetError.SPREADSHEET_TOO_LARGE(
        `One job takes at most ${MOST_RECORDS} records.`,
      );
    }
    return { read, columns, data, fields, mapping, groupBy, records };
  },

  async read(body: typeof ReadSpreadsheet.static) {
    const pin = pinned({
      ...(body.environment !== undefined && { environment: body.environment }),
      ...(body.version !== undefined && { version: body.version }),
    });
    const version = await templatesService.resolve(
      body.templateId,
      pin.environment === undefined && pin.version === undefined
        ? { environment: 'production' }
        : pin,
    );
    const bytes = new Uint8Array(await body.file.arrayBuffer());
    const { read, columns, data, fields, mapping, groupBy, records } = this.records(
      bytes,
      version.template,
      body,
    );
    const problems: { record: number; code: string; message: string; path?: string }[] = [];
    let more = false;
    for (let i = 0; i < records.length; i += 1) {
      for (const error of dataErrors(version.template, records[i]) as PageloomError[]) {
        if (problems.length === MOST_PROBLEMS) {
          more = true;
          break;
        }
        problems.push({
          record: i,
          code: error.code,
          message: error.message,
          ...(error.path !== undefined && { path: error.path }),
        });
      }
      if (more) break;
    }
    return {
      sheets: read.sheets,
      sheet: read.sheet,
      columns,
      rows: data.filter((row) => row.some((c) => c !== null && c !== '')).length,
      fields: fields.map((f) => ({ path: f.path, type: f.type ?? null })),
      mapping,
      groupBy: groupBy ?? null,
      records,
      problems,
      more,
    };
  },
};

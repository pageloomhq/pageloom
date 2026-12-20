import { errors, t } from 'temenos';
import { Environment } from '../templates/templates.schema';

export const ReadSpreadsheet = t.Object({
  /** CSV, TSV or .xlsx, at most 10 MB. */
  file: t.File({ maxSize: '10m' }),
  templateId: t.String(),
  /** The deployed version to read for (production when neither this nor `version` is given). */
  environment: t.Optional(Environment),
  version: t.Optional(t.Numeric({ minimum: 1 })),
  /** For a workbook: the sheet; the first when left out. */
  sheet: t.Optional(t.String({ maxLength: 200 })),
  /** JSON: one field path or null per column, such as `["number","items[].qty",null]`. Suggested when left out. */
  // A form field that reads as JSON arrives parsed: either shape is taken, and checked in the service.
  mapping: t.Optional(
    t.Union([t.String({ maxLength: 100_000 }), t.Array(t.Unknown(), { maxItems: 1000 })]),
  ),
  /** The column (0-based) whose equal values join rows into one record. */
  groupBy: t.Optional(t.Numeric({ minimum: 0, maximum: 999 })),
});

export const SpreadsheetField = t.Object({
  path: t.String(),
  type: t.Union([t.String(), t.Null()]),
});

export const SpreadsheetProblem = t.Object({
  /** The record's place (0-based) in `records`. */
  record: t.Integer(),
  code: t.String(),
  message: t.String(),
  path: t.Optional(t.String()),
});

export const SpreadsheetRead = t.Object({
  sheets: t.Array(t.String()),
  sheet: t.Union([t.String(), t.Null()]),
  /** The header row. */
  columns: t.Array(t.String()),
  /** Data rows read (empty rows left out). */
  rows: t.Integer(),
  /** The fields a column can fill. */
  fields: t.Array(SpreadsheetField),
  /** The field of each column; null leaves it out. */
  mapping: t.Array(t.Union([t.String(), t.Null()])),
  groupBy: t.Union([t.Integer(), t.Null()]),
  /** The records, ready for `POST .../jobs`. */
  records: t.Array(t.Unknown()),
  /** The data check's problems, at most 100. */
  problems: t.Array(SpreadsheetProblem),
  /** More problems than listed. */
  more: t.Boolean(),
});

export const SpreadsheetError = errors({
  SPREADSHEET_UNREADABLE: [422, 'The file could not be read as CSV or .xlsx.'],
  SPREADSHEET_EMPTY: [422, 'The sheet has no header row.'],
  SPREADSHEET_TOO_LARGE: [422, 'The sheet has too many rows or records for one job.'],
  MAPPING_INVALID: [400, 'The mapping must be a JSON list with a field path or null per column.'],
});

# 0168. Bulk generation from spreadsheets and schedules

- Status: accepted
- Date: 2026-12-20

## Context

Build item 5.2: bulk spreadsheets and scheduled generation. Bulk jobs (adr/0136) take JSON records;
people have their data in spreadsheets (CSV exports, Excel workbooks), often one row per invoice line.
No new dependency: fflate 0.8.3 (approved, used by pdf and the worker) unpacks .xlsx.

## Decision

- **One dry-run route**, `POST /v1/workspaces/:w/spreadsheets/read` (multipart `file` up to 10 MB,
  `templateId`, a version or environment (production by default), `sheet`, `mapping`, `groupBy`).
  It answers the header row, the fields a column can fill, the mapping, the records and the data
  check's first 100 problems. It changes and charges nothing; the records then go to
  `POST .../jobs` as they are, so jobs keep one input format. Same access as starting a job
  (editors, keys with `generate`).
- **Readers in `apps/api/src/common/spreadsheet/`**, our own code without regular expressions:
  CSV/TSV (RFC 4180; delimiter `,`, `;` or tab sniffed from the first line; BOM; Windows-1252 when
  not UTF-8) and .xlsx (shared and inline strings, numbers, booleans, cached formula values, dates
  from date-formatted cells as ISO text, the 1904 date system; a small XML scanner that refuses
  DTDs). A part may unpack to 64 MB and the file to 128 MB, checked before inflating; a sheet may
  have 50,000 rows and give at most 10,000 records (one job).
- **Mapping:** a column fills a scalar field at any depth (`customer.name`) or a field of the items
  of a list of objects (`items[].qty`); one level of lists. Suggested by the header read as letters
  and digits only, matched to a field's path, or else to its last name when only one field has it,
  each field once. Values take the field's type: numbers (`1,234.50` too), integers, booleans
  (`yes`/`no`, `true`/`false`, `1`/`0`); text fields take numbers as written. Values that do not
  fit stay as they are, for the data check to report.
- **Grouping:** with `groupBy`, rows with the same value in that column are one record, in order of
  first appearance; its own fields come from its first row, and each row with a list value adds one
  item to that list.

- **Schedules** (`schedule` table, routes `/v1/workspaces/:w/schedules`): a template's deployment
  (production or staging) run as a bulk job on a five-field cron expression in an IANA time zone.
  Our own parser (`common/cron.ts`): numbers, `*`, ranges, steps, lists, day of month or day of
  week as in Vixie cron; one minute only, so at most once an hour. Data from kept records (stored
  encrypted, never shown again, only counted) or a data link fetched at each run through the
  SSRF-safe fetcher (JSON list or `{ records }`, or CSV/.xlsx read with the schedule's sheet,
  mapping and grouping). A minutely cron (`run-schedules`, in the worker) claims each due schedule
  by moving its next run with a compare-and-set, then starts the job as the schedule's maker; a run
  that cannot start (link down, data problems, too few credits) keeps `lastError` and sends a
  `schedule.failed` webhook. `POST .../schedules/:id/run` runs one now. Same access as jobs.

## Consequences

- A number Excel stored as a number (a postal code `02134`) arrives without its leading zero; the
  person formats that column as text.
- Formulas are read from their cached values; a workbook saved without them gives empty cells.
- A run time skipped by a daylight-saving change does not run that day; a repeated hour runs once.
- Delivery of a scheduled job's file is the `job.succeeded` webhook for now; mail and storage
  delivery come with 5.3.

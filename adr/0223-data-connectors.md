# 0223. Data connectors

- Status: accepted (built while Akhil was away; choices listed for his review)
- Date: 2026-12-21

## Context

Phase 7 lists data connectors: pull a job's records from where they already live instead of sending
JSON. Schedules could already fetch a data link (adr/0168), but each schedule held its own link, a
link could carry no key, and jobs could not use one at all. No outside account is set up until the
product is complete, so connectors may only use what a customer brings: a link, a token, a shared
sheet.

## Decision

- A workspace keeps data connectors (`data_connector`, row-level security, migration 0029). Three
  kinds:
  - `link`: an https link answering JSON records (a list or `{ records }`), CSV or .xlsx, with an
    optional secret header (such as `Authorization`).
  - `airtable`: base, table, optional view and a personal access token; read 100 records a page
    through the REST API's `offset`.
  - `google-sheets`: a sheet shared with "Anyone with the link"; one tab (`gid`) is exported as CSV.
    An answer that is a sign-in page is refused with a hint to share the sheet.
- Tables (CSV, .xlsx, Airtable, Google Sheets) go through the spreadsheet step of adr/0168: columns
  matched to the template's data fields by name, or by a given `mapping`, with `groupBy`. Airtable
  lists become comma-separated words; attachments give their link. JSON records are used as they are.
- Secrets (the header value, the Airtable token) are encrypted (`ENCRYPTION_KEY`, as delivery target secrets), never
  returned (`hasSecret` only), never logged or audited. With a secret, redirects are refused so the
  secret never reaches another host. The secret cannot go in `Host`, `Cookie`, `Content-Length` and
  similar headers.
- Every read goes through the SSRF-safe fetcher (10 MB, 15 s). `AIRTABLE_API_ORIGIN` and
  `GOOGLE_SHEETS_ORIGIN` exist for tests' stand-ins; production keeps the defaults.
- Use: `POST .../jobs` takes `connector: { id, mapping?, groupBy?, sheet? }` instead of `records`;
  schedules take `connectorId` (source `connector`) and read it at each run. A connector a schedule
  reads cannot be deleted (`409 CONNECTOR_IN_USE`, and a restricting foreign key).
- `POST .../data-connectors/:id/preview` reads for a template and answers columns, mapping, count and
  the first 20 records. It changes and charges nothing.
- Billing: reading is free; the job made from the records is charged as any job. Read failures
  (`502 CONNECTOR_READ_FAILED`, `422 CONNECTOR_DATA_INVALID`) happen before any charge. The last
  failure is kept on the connector until a read succeeds.
- Managing connectors takes the workspace `update` permission (owners and admins, like delivery
  targets, adr/0169); a preview takes the role that starts a job.

## Left for later (for Akhil's review)

- Database connectors (PostgreSQL, MySQL): they would let a workspace reach database hosts from our
  servers, need network rules of their own and probably a driver dependency. Not built.
- Google Sheets and Airtable sign-in with OAuth (private sheets, no token copying): needs registered
  apps with Google and Airtable, which wait for launch.
- Renaming fields for JSON records (a mapping for objects, not only columns).
- No plan gate: every plan may make connectors.

## Consequences

- Schedules keep `url` as before; its reading now shares the connector code (error codes
  `LINK_FAILED` / `LINK_INVALID` unchanged).
- `NewJob.records` is optional in the API schema; giving both or neither is `400 RECORDS_REQUIRED`.

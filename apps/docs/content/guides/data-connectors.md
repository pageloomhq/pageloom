# Data connectors

A data connector is a saved place a workspace's records come from: a web link, an Airtable table or
a Google Sheets tab. A bulk job or a schedule names the connector instead of sending records, and it
is read each time. Reading is free; the documents made from the records are charged as usual.

## Make one

```http
POST /v1/workspaces/{workspaceId}/data-connectors
```

```json
{ "name": "Customers", "settings": { "kind": "google-sheets", "url": "https://docs.google.com/spreadsheets/d/1AbC.../edit#gid=0" } }
```

The kinds:

- `link`: `url` answering JSON records (a list, or `{ "records": [...] }`), CSV or .xlsx. Add
  `header` and `secret` to send a key, such as `"header": "Authorization", "secret": "Bearer ..."`.
- `airtable`: `base` (`app...`), `table`, an optional `view`, and `token`, a personal access token
  with `data.records:read`.
- `google-sheets`: the sheet's link. Share the sheet with "Anyone with the link"; the tab in the link
  (`gid`) is read.

Secrets and tokens are kept encrypted and never shown again; the connector says `hasSecret`. When a
link sends a secret, it must answer directly: a redirect is refused so the secret goes nowhere else.
Only owners and admins can make, change or delete connectors.

## Columns and fields

Tables (CSV, .xlsx, Airtable, Google Sheets) are read like an uploaded spreadsheet: columns go to the
template's data fields whose names match, unless you give `mapping` (one data field or `null` per
column). `groupBy` makes rows with the same value in that column one record. Airtable lists become
comma-separated words, attachments their link. JSON records are used as they are.

Check what a job would get, without starting one:

```http
POST /v1/workspaces/{workspaceId}/data-connectors/{connectorId}/preview
```

```json
{ "templateId": "...", "environment": "production" }
```

The answer lists the columns, the field each went to, how many records there are and the first 20.

## Use one

A bulk job:

```json
{ "templateId": "...", "environment": "production", "output": "zip", "connector": { "id": "..." } }
```

A schedule: give `connectorId` instead of `records` or `url`. It is read at each run. A connector a
schedule reads cannot be deleted until the schedule uses another source.

If a read fails, the job or run is not started and nothing is charged. The connector keeps the last
failure in `lastError` until a read succeeds.

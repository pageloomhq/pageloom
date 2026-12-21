import { errors, t } from 'temenos';

const name = t.String({ minLength: 1, maxLength: 100 });

export const LinkSettings = t.Object({
  kind: t.Literal('link'),
  /** https link answering JSON records (a list or `{ records }`), CSV or .xlsx. */
  url: t.String({ minLength: 8, maxLength: 2000 }),
  /** The header `secret` is sent in, such as `Authorization`. */
  header: t.Optional(
    t.Union([t.String({ minLength: 1, maxLength: 100, pattern: '^[A-Za-z0-9-]+$' }), t.Null()]),
  ),
  /** The header's value, such as `Bearer ...`. Kept encrypted and never shown again. */
  secret: t.Optional(t.String({ minLength: 1, maxLength: 4000 })),
});

export const AirtableSettings = t.Object({
  kind: t.Literal('airtable'),
  /** Base ID, from the base's API page: `app` and 14 letters or digits. */
  base: t.String({ pattern: '^app[A-Za-z0-9]{14}$' }),
  /** Table name or ID. */
  table: t.String({ minLength: 1, maxLength: 200 }),
  /** View name or ID: its filter and order are kept. */
  view: t.Optional(t.Union([t.String({ minLength: 1, maxLength: 200 }), t.Null()])),
  /** A personal access token with `data.records:read`. Kept encrypted and never shown again. */
  token: t.String({ minLength: 1, maxLength: 400 }),
});

export const GoogleSheetsSettings = t.Object({
  kind: t.Literal('google-sheets'),
  /** The sheet's link, shared with "Anyone with the link"; the tab in it (`gid`) is read. */
  url: t.String({ minLength: 8, maxLength: 2000 }),
});

export const NewConnector = t.Object({
  name,
  settings: t.Union([LinkSettings, AirtableSettings, GoogleSheetsSettings]),
});

/** Changes; `settings` replaces all of them (a secret or token left out keeps the old one). */
export const ConnectorChanges = t.Partial(
  t.Object({
    name,
    settings: t.Union([
      LinkSettings,
      t.Composite([
        t.Omit(AirtableSettings, ['token']),
        t.Partial(t.Pick(AirtableSettings, ['token'])),
      ]),
      GoogleSheetsSettings,
    ]),
  }),
);

export const ConnectorKind = t.Union([
  t.Literal('link'),
  t.Literal('airtable'),
  t.Literal('google-sheets'),
]);

export const Connector = t.Object({
  id: t.String(),
  name: t.String(),
  kind: ConnectorKind,
  /** The settings, without the secret. */
  settings: t.Record(t.String(), t.Unknown()),
  /** Whether a secret header value or token is kept. */
  hasSecret: t.Boolean(),
  /** The last read's failure, cleared by a success. */
  lastError: t.Union([t.Object({ code: t.String(), message: t.String() }), t.Null()]),
  lastReadAt: t.Union([t.Date(), t.Null()]),
  createdAt: t.Date(),
});

/** How a connector's rows become a template's records: as for a spreadsheet (adr/0168). */
export const ReadOptions = {
  /** For an .xlsx link: the sheet to read (default the first). */
  sheet: t.Optional(t.String({ maxLength: 200 })),
  /** Data field of each column, in order; null skips a column. Default: matched by name. */
  mapping: t.Optional(
    t.Array(t.Union([t.String({ maxLength: 300 }), t.Null()]), { maxItems: 500 }),
  ),
  /** A column whose equal values make one record, the other rows becoming its lists. */
  groupBy: t.Optional(t.Integer({ minimum: 0, maximum: 999 })),
};

export const ConnectorRead = t.Object({ id: t.String(), ...ReadOptions });

export const PreviewRequest = t.Object({
  templateId: t.String(),
  environment: t.Optional(t.Union([t.Literal('production'), t.Literal('staging')])),
  version: t.Optional(t.Integer({ minimum: 1 })),
  ...ReadOptions,
});

export const Preview = t.Object({
  /** The header row, for tables (CSV, .xlsx, Airtable, Google Sheets); null for JSON records. */
  columns: t.Union([t.Array(t.String()), t.Null()]),
  /** The data field each column went to; null for JSON records. */
  mapping: t.Union([t.Array(t.Union([t.String(), t.Null()])), t.Null()]),
  /** How many records were read. */
  count: t.Integer(),
  /** The first 20 records. */
  records: t.Array(t.Unknown()),
});

export const ConnectorParams = t.Object({ workspaceId: t.String(), connectorId: t.String() });

export const ConnectorError = errors({
  CONNECTOR_INVALID: [400, 'The data connector is not valid.'],
  CONNECTOR_NOT_FOUND: [404, 'Data connector not found.'],
  CONNECTOR_IN_USE: [409, 'A schedule reads this connector; change the schedule first.'],
  CONNECTOR_READ_FAILED: [502, 'The data could not be read.'],
  CONNECTOR_DATA_INVALID: [422, 'The data read is not a list of records.'],
});

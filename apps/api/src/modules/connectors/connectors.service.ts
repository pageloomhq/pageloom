// Data connectors (7.x, adr/0223): records read from a web link, an Airtable table or a Google
// Sheets tab instead of sent as JSON. Every read goes through the SSRF-safe fetcher; secrets are kept
// encrypted, never shown again, never logged, and never sent on to a redirect's host. Reading is free:
// only the documents a job makes from the records are charged.
import { type ConnectorConfig, dataConnector, schedule } from '@pageloom/db';
import { checkUrl, SafeFetchError, safeFetch } from '@pageloom/net';
import { asc, eq } from 'drizzle-orm';
import { type Static, transaction } from 'temenos';
import { decrypt, encrypt } from 'temenos/crypto';
import { pinned } from '../../common/api-key';
import { audit } from '../../common/audit';
import type { Cell } from '../../common/spreadsheet/csv';
import { env } from '../../config/env';
import { db } from '../../database/db';
import { MOST_RECORDS } from '../jobs/jobs.schema';
import { spreadsheetsService } from '../spreadsheets/spreadsheets.service';
import { templatesService } from '../templates/templates.service';
import {
  type ConnectorChanges,
  ConnectorError,
  type Connector as ConnectorView,
  type NewConnector,
  type Preview,
  type PreviewRequest,
  type ReadOptions,
} from './connectors.schema';

type Row = typeof dataConnector.$inferSelect;
type Options = { [K in keyof typeof ReadOptions]?: Static<(typeof ReadOptions)[K]> | undefined };

/** Bytes one answer may have. */
const MOST_BYTES = 10 * 1024 * 1024;
/** Airtable answers 100 records a page. */
const AIRTABLE_PAGE = 100;
const MOST_COLUMNS = 500;
const PREVIEW = 20;
/** Headers a link's secret may not be sent in: the fetcher or the request own them. */
const RESERVED = new Set([
  'host',
  'connection',
  'content-length',
  'transfer-encoding',
  'cookie',
  'user-agent',
]);

function view(row: Row): Static<typeof ConnectorView> {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind as ConnectorConfig['kind'],
    settings: row.config as unknown as Record<string, unknown>,
    hasSecret: row.secret !== null,
    lastError: row.lastError ?? null,
    lastReadAt: row.lastReadAt,
    createdAt: row.createdAt,
  };
}

async function connectorRow(id: string): Promise<Row> {
  const [found] = await transaction(() =>
    db.select().from(dataConnector).where(eq(dataConnector.id, id)),
  );
  if (!found) throw ConnectorError.CONNECTOR_NOT_FOUND();
  return found;
}

async function checkedLink(url: string): Promise<string> {
  try {
    const { url: parsed } = await checkUrl(url, { allowPrivate: env.ASSET_ALLOW_PRIVATE });
    if (parsed.protocol !== 'https:' && !env.ASSET_ALLOW_PRIVATE) {
      throw ConnectorError.CONNECTOR_INVALID('The link must be https.');
    }
    return parsed.toString();
  } catch (error) {
    if (error instanceof SafeFetchError) {
      throw ConnectorError.CONNECTOR_INVALID(`The link cannot be used: ${error.message}`);
    }
    throw error;
  }
}

/** A Google Sheets link's spreadsheet and tab: `.../spreadsheets/d/<id>/edit#gid=<tab>`. */
export function sheetOf(link: string): { spreadsheet: string; gid: string } {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    throw ConnectorError.CONNECTOR_INVALID('The Google Sheets link is not a link.');
  }
  const parts = url.pathname.split('/');
  const at = parts.indexOf('d');
  const spreadsheet = at > 0 && parts[at - 1] === 'spreadsheets' ? parts[at + 1] : undefined;
  if (
    url.hostname !== 'docs.google.com' ||
    !spreadsheet ||
    spreadsheet.length > 200 ||
    ![...spreadsheet].every((c) => /[A-Za-z0-9_-]/.test(c))
  ) {
    throw ConnectorError.CONNECTOR_INVALID(
      'Give the link of a Google Sheets spreadsheet: https://docs.google.com/spreadsheets/d/...',
    );
  }
  const fromHash = new URLSearchParams(url.hash.replace(/^#/, '')).get('gid');
  const gid = fromHash ?? url.searchParams.get('gid') ?? '0';
  if (!/^\d{1,12}$/.test(gid))
    throw ConnectorError.CONNECTOR_INVALID('The tab (gid) is not valid.');
  return { spreadsheet, gid };
}

async function settingsOf(
  settings:
    | Static<typeof NewConnector>['settings']
    | NonNullable<Static<typeof ConnectorChanges>['settings']>,
  before?: Row,
): Promise<{ config: ConnectorConfig; secret: string | null }> {
  const kept = before && before.kind === settings.kind ? before.secret : null;
  if (settings.kind === 'link') {
    const header = settings.header ?? null;
    if (header && RESERVED.has(header.toLowerCase())) {
      throw ConnectorError.CONNECTOR_INVALID(`The secret cannot be sent in the ${header} header.`);
    }
    if (!header && settings.secret !== undefined) {
      throw ConnectorError.CONNECTOR_INVALID('Name the header the secret is sent in.');
    }
    const secret = header
      ? settings.secret === undefined
        ? kept
        : encrypt(settings.secret)
      : null;
    if (header && secret === null) {
      throw ConnectorError.CONNECTOR_INVALID('Give the value of the header.');
    }
    return { config: { kind: 'link', url: await checkedLink(settings.url), header }, secret };
  }
  if (settings.kind === 'airtable') {
    const secret = settings.token === undefined ? kept : encrypt(settings.token);
    if (secret === null) throw ConnectorError.CONNECTOR_INVALID('Give an Airtable token.');
    return {
      config: {
        kind: 'airtable',
        base: settings.base,
        table: settings.table,
        view: settings.view ?? null,
      },
      secret,
    };
  }
  return { config: { kind: 'google-sheets', ...sheetOf(settings.url) }, secret: null };
}

async function fetchBytes(
  url: string,
  headers: Record<string, string>,
  what: string,
): Promise<{ bytes: Uint8Array; type: string }> {
  const secret = Object.keys(headers).length > 0;
  let response: Awaited<ReturnType<typeof safeFetch>>;
  try {
    response = await safeFetch(url, {
      maxBytes: MOST_BYTES,
      timeoutMs: 15_000,
      // A secret is never sent on to another host: with one, a redirect is refused.
      redirects: secret ? 0 : 3,
      headers: { 'user-agent': 'pageloom-fetcher/1.0', ...headers },
      allowPrivate: env.ASSET_ALLOW_PRIVATE,
    });
  } catch (error) {
    throw ConnectorError.CONNECTOR_READ_FAILED(
      `${what} could not be read: ${(error as Error).message}`,
    );
  }
  if (response.status === 401 || response.status === 403) {
    throw ConnectorError.CONNECTOR_READ_FAILED(
      `${what} refused the request (${response.status}): check the key, token or sharing.`,
    );
  }
  if (response.status < 200 || response.status >= 300) {
    throw ConnectorError.CONNECTOR_READ_FAILED(`${what} answered ${response.status}.`);
  }
  return { bytes: response.body, type: response.headers.get('content-type') ?? '' };
}

const looksLikeJson = (bytes: Uint8Array, type: string) => {
  const first = bytes.find((b) => ![0x20, 0x0a, 0x0d, 0x09, 0xef, 0xbb, 0xbf].includes(b));
  return type.includes('json') || first === 0x5b || first === 0x7b;
};

/** A table cell from any JSON value: lists of words are joined, attachments give their link. */
function cell(value: unknown): Cell {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (Array.isArray(value)) {
    const words = value
      .map((v) => cell(v))
      .filter((v) => v !== null && v !== '')
      .map(String);
    return words.length > 0 ? words.join(', ') : null;
  }
  const record = value as Record<string, unknown>;
  for (const key of ['url', 'name', 'email', 'text']) {
    if (typeof record[key] === 'string') return record[key] as string;
  }
  return null;
}

async function airtableRows(
  config: Extract<ConnectorConfig, { kind: 'airtable' }>,
  token: string,
): Promise<Cell[][]> {
  const header: string[] = [];
  const column = new Map<string, number>();
  const records: Record<string, unknown>[] = [];
  let offset: string | undefined;
  for (let page = 0; page < Math.ceil(MOST_RECORDS / AIRTABLE_PAGE) + 1; page += 1) {
    const query = new URLSearchParams({ pageSize: String(AIRTABLE_PAGE) });
    if (config.view) query.set('view', config.view);
    if (offset) query.set('offset', offset);
    const url = `${env.AIRTABLE_API_ORIGIN.replace(/\/$/, '')}/v0/${encodeURIComponent(config.base)}/${encodeURIComponent(config.table)}?${query}`;
    const { bytes } = await fetchBytes(url, { authorization: `Bearer ${token}` }, 'Airtable');
    let answer: { records?: unknown; offset?: unknown };
    try {
      answer = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      throw ConnectorError.CONNECTOR_DATA_INVALID('Airtable did not answer valid JSON.');
    }
    if (!Array.isArray(answer.records)) {
      throw ConnectorError.CONNECTOR_DATA_INVALID('Airtable answered without records.');
    }
    for (const item of answer.records) {
      const fields = ((item as { fields?: unknown })?.fields ?? {}) as Record<string, unknown>;
      for (const name of Object.keys(fields)) {
        if (!column.has(name) && header.length < MOST_COLUMNS) {
          column.set(name, header.length);
          header.push(name);
        }
      }
      records.push(fields);
    }
    if (records.length > MOST_RECORDS) {
      throw ConnectorError.CONNECTOR_DATA_INVALID(`One job takes at most ${MOST_RECORDS} records.`);
    }
    offset = typeof answer.offset === 'string' ? answer.offset : undefined;
    if (!offset) break;
  }
  return [header, ...records.map((fields) => header.map((name) => cell(fields[name])))];
}

interface Read {
  columns: string[] | null;
  mapping: (string | null)[] | null;
  records: unknown[];
}

function fromBytes(
  bytes: Uint8Array,
  type: string,
  template: unknown,
  options: Options,
  what: string,
): Read {
  if (looksLikeJson(bytes, type)) {
    let value: unknown;
    try {
      value = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      throw ConnectorError.CONNECTOR_DATA_INVALID(`${what} did not answer valid JSON.`);
    }
    const list = Array.isArray(value) ? value : (value as { records?: unknown })?.records;
    if (!Array.isArray(list)) {
      throw ConnectorError.CONNECTOR_DATA_INVALID(
        'The JSON is neither a list of records nor { "records": [...] }.',
      );
    }
    if (list.length > MOST_RECORDS) {
      throw ConnectorError.CONNECTOR_DATA_INVALID(`One job takes at most ${MOST_RECORDS} records.`);
    }
    return { columns: null, mapping: null, records: list };
  }
  const read = spreadsheetsService.records(bytes, template, options);
  return { columns: read.columns, mapping: read.mapping, records: read.records };
}

/** A web link's records: JSON, CSV or .xlsx, as a schedule's data link reads them (adr/0168). */
export async function linkRecords(
  url: string,
  template: unknown,
  options: Options,
  headers: Record<string, string> = {},
): Promise<Read> {
  const { bytes, type } = await fetchBytes(url, headers, 'The link');
  return fromBytes(bytes, type, template, options, 'The link');
}

async function readRow(found: Row, template: unknown, options: Options): Promise<Read> {
  const config = found.config;
  const secret = found.secret ? decrypt(found.secret) : null;
  if (config.kind === 'link') {
    return linkRecords(
      config.url,
      template,
      options,
      config.header && secret ? { [config.header]: secret } : {},
    );
  }
  if (config.kind === 'airtable') {
    const rows = await airtableRows(config, secret ?? '');
    const read = spreadsheetsService.rowsRecords({ rows }, template, options);
    return { columns: read.columns, mapping: read.mapping, records: read.records };
  }
  const url = `${env.GOOGLE_SHEETS_ORIGIN.replace(/\/$/, '')}/spreadsheets/d/${encodeURIComponent(config.spreadsheet)}/export?format=csv&gid=${config.gid}`;
  const { bytes, type } = await fetchBytes(url, {}, 'Google Sheets');
  if (type.includes('html')) {
    // A sheet that is not shared answers with a sign-in page.
    throw ConnectorError.CONNECTOR_READ_FAILED(
      'Google Sheets asked to sign in: share the sheet with "Anyone with the link".',
    );
  }
  return fromBytes(bytes, 'text/csv', template, { ...options, sheet: undefined }, 'Google Sheets');
}

async function note(id: string, failure: { code: string; message: string } | null) {
  await transaction(() =>
    db
      .update(dataConnector)
      .set({ lastError: failure, ...(failure === null && { lastReadAt: new Date() }) })
      .where(eq(dataConnector.id, id)),
  );
}

export const connectorsService = {
  async list() {
    const rows = await transaction(() =>
      db.select().from(dataConnector).orderBy(asc(dataConnector.createdAt)),
    );
    return rows.map(view);
  },

  async get(id: string) {
    return view(await connectorRow(id));
  },

  async create(userId: string, body: Static<typeof NewConnector>) {
    const { config, secret } = await settingsOf(body.settings);
    const id = Bun.randomUUIDv7();
    const [created] = await transaction(async () => {
      const inserted = await db
        .insert(dataConnector)
        .values({ id, name: body.name, kind: config.kind, config, secret, createdBy: userId })
        .returning();
      await audit({
        action: 'data_connector.created',
        target: { type: 'data_connector', id },
        changes: { name: { after: body.name }, kind: { after: config.kind } },
      });
      return inserted;
    });
    return view(created as Row);
  },

  async update(id: string, body: Static<typeof ConnectorChanges>) {
    const before = await connectorRow(id);
    const next = body.settings ? await settingsOf(body.settings, before) : null;
    if (next && next.config.kind !== before.kind) {
      throw ConnectorError.CONNECTOR_INVALID('A connector keeps its kind; make a new one instead.');
    }
    const [updated] = await transaction(async () => {
      const changed = await db
        .update(dataConnector)
        .set({
          ...(body.name !== undefined && { name: body.name }),
          ...(next && { config: next.config, secret: next.secret, lastError: null }),
        })
        .where(eq(dataConnector.id, id))
        .returning();
      await audit({
        action: 'data_connector.updated',
        target: { type: 'data_connector', id },
        changes: {
          ...(body.name !== undefined && { name: { before: before.name, after: body.name } }),
          // Settings are recorded as changed; the secret never is.
          ...(next && { settings: { after: 'changed' } }),
        },
      });
      return changed;
    });
    return view(updated as Row);
  },

  async remove(id: string) {
    const before = await connectorRow(id);
    const users = await transaction(() =>
      db.select({ id: schedule.id }).from(schedule).where(eq(schedule.connectorId, id)),
    );
    if (users.length > 0) {
      throw ConnectorError.CONNECTOR_IN_USE(
        users.length === 1
          ? 'A schedule reads this connector; change the schedule first.'
          : `${users.length} schedules read this connector; change them first.`,
      );
    }
    await transaction(async () => {
      await db.delete(dataConnector).where(eq(dataConnector.id, id));
      await audit({
        action: 'data_connector.deleted',
        target: { type: 'data_connector', id },
        changes: { name: { before: before.name } },
      });
    });
  },

  /** A connector's records for a template; the outcome is kept on the connector. */
  async read(id: string, template: unknown, options: Options = {}): Promise<Read> {
    const found = await connectorRow(id);
    try {
      const read = await readRow(found, template, options);
      await note(id, null);
      return read;
    } catch (error) {
      const e = error as { code?: unknown; message?: unknown };
      await note(id, {
        code: typeof e.code === 'string' ? e.code : 'CONNECTOR_READ_FAILED',
        message: typeof e.message === 'string' ? e.message.slice(0, 500) : 'The read failed.',
      });
      throw error;
    }
  },

  /** A dry run: what a job would get, for one template. Changes and charges nothing. */
  async preview(id: string, body: Static<typeof PreviewRequest>): Promise<Static<typeof Preview>> {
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
    const read = await this.read(id, version.template, body);
    return {
      columns: read.columns,
      mapping: read.mapping,
      count: read.records.length,
      records: read.records.slice(0, PREVIEW),
    };
  },
};

// The preparation stage (images design, sections 2, 5 and 6; adr/0143): before a render, every image
// a template and its data name becomes bytes the engine is handed, so the engine never fetches.
//   - `{ kind: 'asset' }` in the template and `"asset:<id>"` in data: the workspace's normalized file;
//   - `{ kind: 'url' }` in the template ("keep it linked") and https links in bound data fields:
//     fetched through the SSRF-safe fetcher (cached 24 hours, revalidated), cleaned;
//   - `data:image/...;base64,` in bound data fields (5 MB decoded): cleaned.
// Fetched and inline images get a made-up asset ID for this render only; `maxDpi` gives a smaller
// copy, never a larger one. A failure is a 422 with the data path, before anything is billed.
import { AsyncLocalStorage } from 'node:async_hooks';
import { asset } from '@pageloom/db';
import { presetSize } from '@pageloom/engine';
import { SafeFetchError, safeFetch } from '@pageloom/net';
import { AssetError as CleanError, cleanInThread, resampleTo } from '@pageloom/worker/assets';
import { and, eq, inArray } from 'drizzle-orm';
import { cache, currentTenant, storage, transaction } from 'temenos';
import { env } from '../config/env';
import { db } from '../database/db';
import { AssetError } from '../modules/assets/assets.schema';
import { fontsService } from '../modules/fonts/fonts.service';

export const MOST_INLINE_BYTES = 5 * 1024 * 1024;
export const MOST_FETCH_BYTES = 15 * 1024 * 1024;
/** Distinct images one document may use (images design, 4.1). */
export const MOST_IMAGES = 500;
/** Links one document may fetch, in how many seconds and bytes in all (adr/0150). */
export const MOST_REMOTE_IMAGES = 200;
export const FETCH_SECONDS = 60;
export const MOST_REMOTE_BYTES = 100 * 1024 * 1024;

interface FetchBudget {
  until: number;
  bytes: number;
  count: number;
}
const budgets = new AsyncLocalStorage<FetchBudget>();

/**
 * Runs `work` with one fetch budget for `documents` documents (at most 10 budgets' worth), so a
 * request cannot keep the server fetching for long, free validations included. A budget already
 * running is kept.
 */
export function withFetchBudget<T>(documents: number, work: () => Promise<T>): Promise<T> {
  if (budgets.getStore()) return work();
  const n = Math.min(10, Math.max(1, documents));
  return budgets.run(
    {
      until: Date.now() + FETCH_SECONDS * 1000 * n,
      bytes: MOST_REMOTE_BYTES * n,
      count: MOST_REMOTE_IMAGES * n,
    },
    work,
  );
}

/** Fetched images up to this size are kept in the cache for 24 hours. */
const MOST_CACHED_BYTES = 2 * 1024 * 1024;
const CACHE_SECONDS = 24 * 3600;

export interface PreparedRender {
  template: unknown;
  records: unknown[];
  images: { id: string; data: Uint8Array }[];
  /** PDF assets that section backgrounds name (adr/0146). */
  pdfs: { id: string; data: Uint8Array }[];
  /** Workspace font faces of the families the template names (adr/0144). */
  fonts: Awaited<ReturnType<typeof fontsService.facesOf>>;
}

type Json = Record<string, unknown>;

const rejected = (code: string, message: string, path?: string) =>
  AssetError.IMAGE_REJECTED(path ? `${path}: ${message}` : message, {
    details: { code, ...(path && { path }) },
  });

const sha = (bytes: Uint8Array | string) =>
  new Bun.CryptoHasher('sha256').update(bytes).digest('hex');

/** Points across the body of a section: its paper less the side margins. */
function bodyWidth(section: Json): number | undefined {
  const page = section.page as Json | undefined;
  if (!page) return undefined;
  const given = page.size;
  const size =
    typeof given === 'object' && given !== null
      ? (given as { width: number; height: number })
      : presetSize(given as never);
  if (!size) return undefined;
  const landscape = page.orientation === 'landscape';
  const width = landscape ? Math.max(size.width, size.height) : Math.min(size.width, size.height);
  const margins = (page.margins ?? {}) as { left?: number; right?: number };
  return width - (margins.left ?? 0) - (margins.right ?? 0);
}

/**
 * Walks the template: image blocks with `maxDpi` give a pixel cap for their image (an asset ID or a
 * bound data field), from the widest they can be placed; `maxDpi` is then taken out, as the engine
 * leaves resampling to the platform. Also lists the bound field names and the linked URLs.
 */
export function scanTemplate(template: unknown) {
  const assetCaps = new Map<string, number>();
  const fieldCaps = new Map<string, number>();
  const boundFields = new Set<string>();
  const urls = new Set<string>();
  const cap = (map: Map<string, number>, key: string, pixels: number) =>
    map.set(key, Math.min(map.get(key) ?? Number.POSITIVE_INFINITY, pixels));
  const walk = (value: unknown, width: number | undefined): unknown => {
    if (Array.isArray(value)) return value.map((item) => walk(item, width));
    if (!value || typeof value !== 'object') return value;
    const node = { ...(value as Json) };
    // A page item's frame is its own width.
    const frame = node.frame as { w?: number } | undefined;
    const here = typeof frame?.w === 'number' ? frame.w : width;
    if (node.t === 'image') {
      const source = node.source as Json | undefined;
      const field =
        source?.kind === 'binding'
          ? String(source.path)
              .split(/[.[\]]/)
              .filter(Boolean)
              .pop()
          : undefined;
      if (field) boundFields.add(field);
      if (source?.kind === 'url' && typeof source.url === 'string') urls.add(source.url);
      if (typeof node.maxDpi === 'number' && here) {
        const pixels = Math.ceil((here / 72) * node.maxDpi);
        if (source?.kind === 'asset') cap(assetCaps, String(source.assetId), pixels);
        else if (source?.kind === 'url') cap(assetCaps, `url:${source.url}`, pixels);
        else if (field) cap(fieldCaps, field, pixels);
      }
      delete node.maxDpi;
    }
    for (const [key, item] of Object.entries(node)) {
      if (key === 'page' || key === 'frame') continue;
      node[key] = walk(item, key === 'sections' ? undefined : here);
    }
    return node;
  };
  const doc = template as Json;
  const sections = Array.isArray(doc.sections)
    ? doc.sections.map((section) => walk(section, bodyWidth(section as Json)))
    : doc.sections;
  return { template: { ...doc, sections }, assetCaps, fieldCaps, boundFields, urls };
}

/** Fetches an image link, with the 24-hour cache per workspace revalidated by ETag or date. */
export async function fetchImage(url: string, path: string | undefined): Promise<Uint8Array> {
  const key = `image-fetch:${sha(`${currentTenant() ?? ''} ${url}`)}`;
  const cached = await cache.get<{ etag?: string; modified?: string; data: string }>(key);
  const headers: Record<string, string> = {
    'user-agent': 'pageloom-fetcher/1.0',
    accept: 'image/*',
  };
  if (cached?.etag) headers['if-none-match'] = cached.etag;
  if (cached?.modified) headers['if-modified-since'] = cached.modified;
  const budget = budgets.getStore();
  if (budget) {
    if (budget.count <= 0) {
      throw rejected(
        'image_too_large',
        `a document may fetch at most ${MOST_REMOTE_IMAGES} images`,
        path,
      );
    }
    if (budget.until - Date.now() <= 0) {
      throw rejected(
        'image_timeout',
        `fetching images took longer than ${FETCH_SECONDS} seconds`,
        path,
      );
    }
    budget.count -= 1;
  }
  let response: Awaited<ReturnType<typeof safeFetch>>;
  try {
    response = await safeFetch(url, {
      headers,
      maxBytes: Math.max(1, Math.min(MOST_FETCH_BYTES, budget?.bytes ?? MOST_FETCH_BYTES)),
      timeoutMs: Math.max(1, Math.min(10_000, budget ? budget.until - Date.now() : 10_000)),
      redirects: 3,
      allowPrivate: env.ASSET_ALLOW_PRIVATE === 'true',
    });
  } catch (error) {
    if (!(error instanceof SafeFetchError)) throw error;
    const code =
      error.code === 'TIMEOUT'
        ? 'image_timeout'
        : error.code === 'TOO_LARGE'
          ? 'image_too_large'
          : ['ADDRESS_REFUSED', 'SCHEME_REFUSED', 'PORT_REFUSED'].includes(error.code)
            ? 'image_blocked'
            : 'image_not_found';
    const message =
      code === 'image_timeout'
        ? 'the image server did not respond within 10 seconds'
        : code === 'image_too_large'
          ? 'the image is larger than 15 MB'
          : code === 'image_blocked'
            ? 'links to private or internal addresses are not allowed'
            : 'the image could not be downloaded';
    throw rejected(code, message, path);
  }
  if (budget) budget.bytes -= response.body.length;
  if (response.status === 304 && cached) return Buffer.from(cached.data, 'base64');
  if (response.status < 200 || response.status >= 300) {
    throw rejected(
      'image_not_found',
      `the image could not be downloaded (${response.status})`,
      path,
    );
  }
  const clean = await cleaned(response.body, path, true);
  const etag = response.headers.get('etag');
  const modified = response.headers.get('last-modified');
  if (clean.length <= MOST_CACHED_BYTES && (etag || modified)) {
    await cache.set(
      key,
      {
        ...(etag && { etag }),
        ...(modified && { modified }),
        data: Buffer.from(clean).toString('base64'),
      },
      { ttl: CACHE_SECONDS },
    );
  }
  return clean;
}

export async function cleaned(
  bytes: Uint8Array,
  path: string | undefined,
  fromLink = false,
): Promise<Uint8Array> {
  try {
    return (await cleanInThread(bytes)).data;
  } catch (error) {
    if (error instanceof CleanError) {
      const message =
        error.code === 'not_an_image' && fromLink
          ? 'this link points to a web page, not an image file'
          : error.message;
      throw rejected(error.code, message, path);
    }
    throw error;
  }
}

function inline(value: string, path: string): Uint8Array {
  const comma = value.indexOf(',');
  if (comma < 0 || !value.slice(0, comma).endsWith(';base64')) {
    throw rejected('image_corrupt', 'an inline image must be a base64 data URL', path);
  }
  // Checked before decoding: 4 characters make 3 bytes.
  if (((value.length - comma - 1) * 3) / 4 > MOST_INLINE_BYTES + 3) {
    throw rejected('image_too_large', 'an inline image may have at most 5 MB', path);
  }
  return new Uint8Array(Buffer.from(value.slice(comma + 1), 'base64'));
}

/** The workspace's PDF assets by ID, deleted ones too (published versions keep rendering). */
async function pdfsOf(ids: string[]): Promise<{ id: string; data: Uint8Array }[]> {
  if (ids.length === 0) return [];
  const rows = await transaction(() =>
    db
      .select({ id: asset.id, key: asset.normalizedKey })
      .from(asset)
      .where(and(inArray(asset.id, ids), eq(asset.kind, 'pdf'))),
  );
  const files = await Promise.all(
    rows.map(async ({ id, key }) => {
      const file = await storage.get(key);
      return file ? { id, data: new Uint8Array(await file.arrayBuffer()) } : undefined;
    }),
  );
  return files.filter((file) => file !== undefined);
}

/** Families of template fonts that are not built in: uploaded or copied into the workspace. */
export function ownFontFamilies(template: unknown): string[] {
  const fonts = (template as { fonts?: unknown } | null)?.fonts;
  if (!Array.isArray(fonts)) return [];
  const names = new Set<string>();
  for (const font of fonts as { family?: unknown; source?: unknown }[]) {
    if (typeof font?.family === 'string' && font.source !== 'builtin') names.add(font.family);
  }
  return [...names];
}

/** Prepares one render (or a job's records) in the current workspace. */
export function prepareRender(template: unknown, records: unknown[]): Promise<PreparedRender> {
  return withFetchBudget(records.length, () => prepareWithin(template, records));
}

async function prepareWithin(template: unknown, records: unknown[]): Promise<PreparedRender> {
  const scan = scanTemplate(template);
  /** Images of this render by ID; `wanted` are workspace assets to read. */
  const own = new Map<string, Uint8Array>();
  const wanted = new Set<string>();
  const caps = new Map<string, number>(scan.assetCaps);
  const cap = (id: string, pixels: number | undefined) => {
    if (pixels !== undefined)
      caps.set(id, Math.min(caps.get(id) ?? Number.POSITIVE_INFINITY, pixels));
  };
  const count = () => {
    if (own.size + wanted.size > MOST_IMAGES) {
      throw rejected('image_too_large', `a document may use at most ${MOST_IMAGES} images`);
    }
  };
  const remember = (data: Uint8Array) => {
    const id = `p-${sha(data).slice(0, 32)}`;
    own.set(id, data);
    count();
    return id;
  };

  const pdfIds = new Set<string>();
  // Linked template images.
  const linked = new Map<string, string>();
  for (const url of scan.urls) {
    const id = remember(await fetchImage(url, undefined));
    linked.set(url, id);
    cap(id, scan.assetCaps.get(`url:${url}`));
  }
  const relink = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(relink);
    if (!value || typeof value !== 'object') return value;
    const node = value as Json;
    if (node.kind === 'url' && typeof node.url === 'string' && linked.has(node.url)) {
      return { kind: 'asset', assetId: linked.get(node.url) };
    }
    if (node.kind === 'asset' && typeof node.assetId === 'string') wanted.add(node.assetId);
    const pdf = node.pdf as Json | undefined;
    if (pdf && typeof pdf === 'object' && typeof pdf.assetId === 'string') pdfIds.add(pdf.assetId);
    return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, relink(v)]));
  };
  const prepared = relink(scan.template);

  // Data: bound fields with a link or inline image, and asset names anywhere.
  const fetched = new Map<string, string>();
  const rewrite = async (
    value: unknown,
    path: string,
    field: string | undefined,
  ): Promise<unknown> => {
    if (typeof value === 'string') {
      if (value.startsWith('asset:')) {
        wanted.add(value.slice(6));
        count();
        cap(value.slice(6), field ? scan.fieldCaps.get(field) : undefined);
        return value;
      }
      if (!field || !scan.boundFields.has(field)) return value;
      if (value.startsWith('data:')) {
        const id = remember(await cleaned(inline(value, path), path));
        cap(id, scan.fieldCaps.get(field));
        return `asset:${id}`;
      }
      if (/^https?:\/\//i.test(value)) {
        let id = fetched.get(value);
        if (!id) {
          id = remember(await fetchImage(value, path));
          fetched.set(value, id);
        }
        cap(id, scan.fieldCaps.get(field));
        return `asset:${id}`;
      }
      return value;
    }
    if (Array.isArray(value)) {
      const out: unknown[] = [];
      for (const [i, item] of value.entries())
        out.push(await rewrite(item, `${path}[${i}]`, field));
      return out;
    }
    if (value && typeof value === 'object') {
      const out: Json = {};
      for (const [key, item] of Object.entries(value as Json)) {
        out[key] = await rewrite(item, path ? `${path}.${key}` : key, key);
      }
      return out;
    }
    return value;
  };
  const many = records.length > 1;
  const preparedRecords: unknown[] = [];
  for (const [i, record] of records.entries()) {
    preparedRecords.push(await rewrite(record, many ? `records[${i}]` : '', undefined));
  }

  // Workspace assets: deleted ones too, so a published version keeps rendering.
  const ids = [...wanted].filter((id) => !own.has(id));
  const rows =
    ids.length === 0
      ? []
      : await transaction(() =>
          db
            .select({ id: asset.id, key: asset.normalizedKey, checksum: asset.checksum })
            .from(asset)
            .where(and(inArray(asset.id, ids), eq(asset.kind, 'image'))),
        );
  const images = await Promise.all(
    rows.map(async ({ id, key, checksum }) => {
      const file = await storage.get(key);
      if (!file) return undefined;
      const data = new Uint8Array(await file.arrayBuffer());
      const pixels = caps.get(id);
      return { id, data: pixels ? resampleTo(data, pixels, checksum) : data };
    }),
  );
  for (const [id, data] of own) {
    const pixels = caps.get(id);
    images.push({ id, data: pixels ? resampleTo(data, pixels) : data });
  }
  return {
    template: prepared,
    records: preparedRecords,
    images: images.filter((image) => image !== undefined),
    pdfs: await pdfsOf([...pdfIds]),
    fonts: await fontsService.facesOf(ownFontFamilies(template)),
  };
}

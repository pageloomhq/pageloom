// Image assets (build item 3.8a, adr/0142): uploaded or imported once, cleaned, deduplicated by the
// SHA-256 of the normalized file, stored as original, normalized and thumbnail. Bytes are never
// logged.
import { asset, template, templateVersion } from '@pageloom/db';
import { SafeFetchError, safeFetch } from '@pageloom/net';
import { PdfParseError, parsePdf } from '@pageloom/pdf';
import { AssetError as CleanError, cleanInThread } from '@pageloom/worker/assets';
import { and, desc, eq, ilike, inArray, isNull, lt, or, type SQL, sql } from 'drizzle-orm';
import { NotFoundException, type Static, storage, transaction } from 'temenos';
import { audit } from '../../common/audit';
import { fetchImage } from '../../common/prepare';
import { env } from '../../config/env';
import { db } from '../../database/db';
import { type Asset, AssetError, type AssetPage, type AssetQuery } from './assets.schema';

type Row = typeof asset.$inferSelect;

/** Bytes one URL import may download (images design, 4.1). */
export const MOST_IMPORT_BYTES = 15 * 1024 * 1024;
const FOLDER = 'assets';

function shape(row: Row): Static<typeof Asset> {
  return {
    id: row.id,
    kind: row.kind === 'pdf' ? 'pdf' : 'image',
    name: row.name,
    checksum: row.checksum,
    mime: row.mime,
    width: row.width ?? 0,
    height: row.height ?? 0,
    hasAlpha: row.hasAlpha,
    bytes: row.bytes,
    sourceFormat: row.sourceFormat,
    source: row.source as Static<typeof Asset>['source'],
    createdAt: row.createdAt,
  };
}

const rejected = (code: string, message: string) =>
  AssetError.IMAGE_REJECTED(message, { details: { code } });

/** Fetch failures as the codes of section 5.1. */
function fetchFailed(error: unknown): never {
  if (!(error instanceof SafeFetchError)) throw error;
  switch (error.code) {
    case 'TIMEOUT':
      throw rejected('image_timeout', 'The image server did not answer within 10 seconds.');
    case 'TOO_LARGE':
      throw rejected('image_too_large', 'The image is larger than 15 MB.');
    case 'ADDRESS_REFUSED':
    case 'SCHEME_REFUSED':
    case 'PORT_REFUSED':
      throw rejected('image_blocked', 'Links to private or internal addresses are not allowed.');
    default:
      throw rejected('image_not_found', `The image could not be downloaded: ${error.message}`);
  }
}

async function activeRow(assetId: string): Promise<Row> {
  const [row] = await db
    .select()
    .from(asset)
    .where(
      and(eq(asset.id, assetId), inArray(asset.kind, ['image', 'pdf']), isNull(asset.deletedAt)),
    );
  if (!row) throw new NotFoundException('Asset not found');
  return row;
}

/** Who is asking: an embed token's template, or nobody in particular (the whole library). */
export type AssetScope = { embedTemplate?: string | undefined };

/** The asset ids the template's draft uses. */
async function usedByDraft(templateId: string): Promise<string[]> {
  const [row] = await db
    .select({ draft: template.draft })
    .from(template)
    .where(eq(template.id, templateId));
  if (!row) return [];
  try {
    return assetIdsOf(JSON.parse(row.draft));
  } catch {
    return [];
  }
}

/** An embed sees what it uploaded or imported and what its template uses (adr/0194). */
async function embedFilter(templateId: string): Promise<SQL> {
  const used = await usedByDraft(templateId);
  const mine = sql`${templateId} = any(${asset.embedTemplates})`;
  return used.length > 0 ? (or(mine, inArray(asset.id, used)) as SQL) : mine;
}

/** 404 for an asset outside an embed's reach, as for one of another workspace. */
async function checkScope(row: Row, scope: AssetScope): Promise<void> {
  const templateId = scope.embedTemplate;
  if (templateId === undefined || row.embedTemplates.includes(templateId)) return;
  if (!(await usedByDraft(templateId)).includes(row.id)) {
    throw new NotFoundException('Asset not found');
  }
}

/** Lets the embed of `templateId` see an asset it stored (a file the workspace had already too). */
async function grantEmbed(assetId: string, templateId: string | undefined): Promise<void> {
  if (templateId === undefined) return;
  await transaction(() =>
    db
      .update(asset)
      .set({ embedTemplates: sql`array_append(${asset.embedTemplates}, ${templateId})` })
      .where(and(eq(asset.id, assetId), sql`not (${templateId} = any(${asset.embedTemplates}))`)),
  );
}

/** The bytes of a PDF file start so (after at most 1 KB of anything, as readers allow). */
export function isPdf(bytes: Uint8Array): boolean {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 1024));
  return head.includes('%PDF-');
}

/** Page sizes of a PDF, in points; a 422 when it cannot be read (adr/0146). */
export function pdfPages(bytes: Uint8Array): { width: number; height: number }[] {
  try {
    const document = parsePdf(bytes);
    const pages: { width: number; height: number }[] = [];
    for (let i = 1; i <= document.pageCount; i += 1) {
      const { width, height } = document.page(i);
      pages.push({ width, height });
    }
    if (pages.length === 0) throw rejected('pdf_invalid', 'The PDF has no pages.');
    return pages;
  } catch (error) {
    if (error instanceof PdfParseError) {
      throw rejected('pdf_invalid', `The PDF cannot be read: ${error.message}`);
    }
    throw error;
  }
}

/** A PDF kept as it is, for section backgrounds (adr/0146). */
async function storePdf(
  userId: string,
  bytes: Uint8Array,
  meta: { name: string; source: 'upload' | 'url-import'; sourceUrl?: string },
): Promise<Static<typeof Asset>> {
  const [first] = pdfPages(bytes);
  const checksum = new Bun.CryptoHasher('sha256').update(bytes).digest('hex');
  const found = await transaction(async () => {
    const [row] = await db.select().from(asset).where(eq(asset.checksum, checksum));
    if (row?.deletedAt) {
      const [back] = await db
        .update(asset)
        .set({ deletedAt: null })
        .where(eq(asset.id, row.id))
        .returning();
      return back;
    }
    return row;
  });
  if (found) return shape(found);
  const file = await storage.put(bytes, { folder: FOLDER });
  const id = Bun.randomUUIDv7();
  const row = await transaction(async () => {
    const [inserted] = await db
      .insert(asset)
      .values({
        id,
        kind: 'pdf',
        name: meta.name,
        checksum,
        originalKey: file.key,
        normalizedKey: file.key,
        mime: 'application/pdf',
        width: Math.round(first?.width ?? 0),
        height: Math.round(first?.height ?? 0),
        bytes: bytes.length,
        sourceFormat: 'pdf',
        source: meta.source,
        sourceUrl: meta.sourceUrl ?? null,
        createdBy: userId,
      })
      .onConflictDoNothing()
      .returning();
    if (inserted) {
      await audit({
        action: meta.source === 'upload' ? 'asset.uploaded' : 'asset.imported',
        target: { type: 'asset', id },
        changes: { name: { after: meta.name }, mime: { after: 'application/pdf' } },
      });
    }
    return inserted;
  });
  if (row) {
    await storage.keep(file.key);
    return shape(row);
  }
  await storage.delete(file.key).catch(() => {});
  const [winner] = await transaction(() =>
    db.select().from(asset).where(eq(asset.checksum, checksum)),
  );
  return shape(winner as Row);
}

async function store(
  userId: string,
  original: Uint8Array,
  meta: { name: string; source: 'upload' | 'url-import'; sourceUrl?: string },
): Promise<Static<typeof Asset>> {
  if (isPdf(original)) return storePdf(userId, original, meta);
  let clean: Awaited<ReturnType<typeof cleanInThread>>;
  try {
    clean = await cleanInThread(original);
  } catch (error) {
    if (error instanceof CleanError) throw rejected(error.code, error.message);
    throw error;
  }
  const checksum = new Bun.CryptoHasher('sha256').update(clean.data).digest('hex');
  // The same file again is the same asset; a deleted one comes back.
  const found = await transaction(async () => {
    const [row] = await db.select().from(asset).where(eq(asset.checksum, checksum));
    if (row?.deletedAt) {
      const [back] = await db
        .update(asset)
        .set({ deletedAt: null })
        .where(eq(asset.id, row.id))
        .returning();
      return back;
    }
    return row;
  });
  if (found) return shape(found);
  // Bytes, not typed blobs: storage finds the type itself.
  const put = (bytes: Uint8Array) => storage.put(bytes, { folder: FOLDER });
  const [originalFile, normalizedFile, thumbFile] = await Promise.all([
    put(original),
    put(clean.data),
    put(clean.thumbnail),
  ]);
  const id = Bun.randomUUIDv7();
  const row = await transaction(async () => {
    const [inserted] = await db
      .insert(asset)
      .values({
        id,
        kind: 'image',
        name: meta.name,
        checksum,
        originalKey: originalFile.key,
        normalizedKey: normalizedFile.key,
        thumbKey: thumbFile.key,
        mime: clean.mime,
        width: clean.width,
        height: clean.height,
        hasAlpha: clean.hasAlpha,
        bytes: clean.data.length,
        sourceFormat: clean.source,
        source: meta.source,
        sourceUrl: meta.sourceUrl ?? null,
        createdBy: userId,
      })
      .onConflictDoNothing()
      .returning();
    if (inserted) {
      await audit({
        action: meta.source === 'upload' ? 'asset.uploaded' : 'asset.imported',
        target: { type: 'asset', id },
        changes: {
          name: { after: meta.name },
          mime: { after: clean.mime },
          bytes: { after: clean.data.length },
        },
      });
    }
    return inserted;
  });
  if (row) {
    // Stored outside the transaction: claimed now that the row exists.
    await Promise.all([originalFile, normalizedFile, thumbFile].map((f) => storage.keep(f.key)));
    return shape(row);
  }
  // Another request stored the same file first: keep theirs.
  await Promise.all(
    [originalFile, normalizedFile, thumbFile].map((f) => storage.delete(f.key).catch(() => {})),
  );
  const [winner] = await transaction(() =>
    db.select().from(asset).where(eq(asset.checksum, checksum)),
  );
  return shape(winner as Row);
}

/** The asset name from a URL's last path segment, or `image`. */
function nameFromUrl(url: string): string {
  try {
    const last = decodeURIComponent(new URL(url).pathname.split('/').pop() ?? '');
    return last.slice(0, 200) || 'image';
  } catch {
    return 'image';
  }
}

/** The asset IDs a template names: `{ kind: 'asset', assetId }` anywhere in it. */
export function assetIdsOf(template: unknown): string[] {
  const ids = new Set<string>();
  const walk = (value: unknown): void => {
    if (Array.isArray(value)) {
      for (const item of value) walk(item);
    } else if (value && typeof value === 'object') {
      const node = value as Record<string, unknown>;
      if (node.kind === 'asset' && typeof node.assetId === 'string') ids.add(node.assetId);
      for (const item of Object.values(node)) walk(item);
    }
  };
  walk(template);
  return [...ids];
}

export const assetsService = {
  /** Stores bytes another module has (an import's pictures and PDFs) as an uploaded asset. */
  add(userId: string, bytes: Uint8Array, name: string): Promise<Static<typeof Asset>> {
    return store(userId, bytes, { name, source: 'upload' });
  },

  /** The stored (normalized) file of an image or PDF asset of this workspace. */
  async bytesOf(assetId: string): Promise<{ kind: 'image' | 'pdf'; data: Uint8Array }> {
    const row = await transaction(() => activeRow(assetId));
    const file = await storage.get(row.normalizedKey);
    if (!file) throw new NotFoundException('The file is gone');
    return {
      kind: row.kind === 'pdf' ? 'pdf' : 'image',
      data: new Uint8Array(await file.arrayBuffer()),
    };
  },

  /** The file as it was uploaded, with its name (template bundles, adr/0192). */
  async originalOf(assetId: string): Promise<{ name: string; data: Uint8Array }> {
    const row = await transaction(() => activeRow(assetId));
    const file = await storage.get(row.originalKey);
    if (!file) throw new NotFoundException('The file is gone');
    return { name: row.name, data: new Uint8Array(await file.arrayBuffer()) };
  },

  async upload(
    userId: string,
    file: File,
    name?: string,
    scope: AssetScope = {},
  ): Promise<Static<typeof Asset>> {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const stored = await store(userId, bytes, {
      name: name ?? (file.name || 'image'),
      source: 'upload',
    });
    await grantEmbed(stored.id, scope.embedTemplate);
    return stored;
  },

  /** "Save a copy" of an image link: fetched once through the SSRF-safe fetcher. */
  async import(
    userId: string,
    url: string,
    name?: string,
    scope: AssetScope = {},
  ): Promise<Static<typeof Asset>> {
    const stored = await this.importUrl(userId, url, name);
    await grantEmbed(stored.id, scope.embedTemplate);
    return stored;
  },

  async importUrl(userId: string, url: string, name?: string): Promise<Static<typeof Asset>> {
    let body: Uint8Array;
    try {
      const response = await safeFetch(url, {
        maxBytes: MOST_IMPORT_BYTES,
        timeoutMs: 10_000,
        redirects: 3,
        headers: { 'user-agent': 'pageloom-fetcher/1.0', accept: 'image/*' },
        allowPrivate: env.ASSET_ALLOW_PRIVATE,
      });
      if (response.status < 200 || response.status >= 300) {
        throw rejected(
          'image_not_found',
          `The image could not be downloaded (${response.status}).`,
        );
      }
      body = response.body;
    } catch (error) {
      fetchFailed(error);
    }
    return store(userId, body, {
      name: name ?? nameFromUrl(url),
      source: 'url-import',
      sourceUrl: url,
    });
  },

  /** A linked picture's cleaned bytes (JPEG or PNG), fetched as generation fetches it. */
  async linked(url: string): Promise<Response> {
    const data = await fetchImage(url, undefined);
    const jpeg = data[0] === 0xff && data[1] === 0xd8;
    return new Response(data, {
      headers: {
        'content-type': jpeg ? 'image/jpeg' : 'image/png',
        'cache-control': 'private, max-age=300',
        'x-content-type-options': 'nosniff',
      },
    });
  },

  list(
    query: Static<typeof AssetQuery>,
    scope: AssetScope = {},
  ): Promise<Static<typeof AssetPage>> {
    const limit = query.limit ?? 50;
    return transaction(async () => {
      const filters: SQL[] = [
        inArray(asset.kind, query.kind ? [query.kind] : ['image', 'pdf']),
        isNull(asset.deletedAt),
      ];
      if (scope.embedTemplate !== undefined) filters.push(await embedFilter(scope.embedTemplate));
      if (query.q) filters.push(ilike(asset.name, `%${query.q.replace(/[\\%_]/g, '\\$&')}%`));
      if (query.before) filters.push(lt(asset.id, query.before));
      // Ids are UUIDv7, so they sort by creation time.
      const rows = await db
        .select()
        .from(asset)
        .where(and(...filters))
        .orderBy(desc(asset.id))
        .limit(limit + 1);
      const page = rows.slice(0, limit);
      return {
        assets: page.map(shape),
        next: rows.length > limit ? (page[page.length - 1] as Row).id : null,
      };
    });
  },

  get(assetId: string, scope: AssetScope = {}): Promise<Static<typeof Asset>> {
    return transaction(async () => {
      const row = await activeRow(assetId);
      await checkScope(row, scope);
      return shape(row);
    });
  },

  async content(
    assetId: string,
    variant: 'original' | 'normalized' | 'thumb' = 'normalized',
    scope: AssetScope = {},
  ) {
    const row = await transaction(async () => {
      const found = await activeRow(assetId);
      await checkScope(found, scope);
      return found;
    });
    const key =
      variant === 'original'
        ? row.originalKey
        : variant === 'thumb'
          ? row.thumbKey
          : row.normalizedKey;
    const file = key ? await storage.get(key) : null;
    if (!file) throw new NotFoundException('The file is gone');
    const type =
      row.kind === 'pdf'
        ? 'application/pdf'
        : variant === 'thumb'
          ? 'image/webp'
          : variant === 'normalized'
            ? row.mime
            : 'application/octet-stream';
    return new Response(file.stream(), {
      headers: {
        'content-type': type,
        'cache-control': 'private, max-age=3600',
        'x-content-type-options': 'nosniff',
        ...(variant === 'original' && { 'content-disposition': 'attachment' }),
      },
    });
  },

  /**
   * Soft delete, refused while a published version uses the asset; the files stay so that every
   * version that ever used it can still render.
   */
  remove(assetId: string): Promise<void> {
    return transaction(async () => {
      const row = await activeRow(assetId);
      const [used] = await db
        .select({ id: templateVersion.id })
        .from(templateVersion)
        .where(sql`strpos(${templateVersion.template}, ${`"assetId":"${row.id}"`}) > 0`)
        .limit(1);
      if (used) throw AssetError.ASSET_IN_USE();
      await db.update(asset).set({ deletedAt: new Date() }).where(eq(asset.id, row.id));
      await audit({ action: 'asset.deleted', target: { type: 'asset', id: row.id } });
    });
  },
};

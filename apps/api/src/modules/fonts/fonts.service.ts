// Workspace fonts (build item 3.8c, adr/0144): uploaded TTF, OTF, WOFF or WOFF2 files (adr/0151) and faces copied once from
// Google Fonts, kept as `asset` rows of kind `font` (one per face; `name` is the family). Rendering
// reads them from storage and never depends on Google.
import { asset, templateVersion, workspaceSettings } from '@pageloom/db';
import { SafeFetchError, safeFetch } from '@pageloom/net';
import { embeddingPermission, fontFace } from '@pageloom/pdf';
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { NotFoundException, type Static, storage, transaction } from 'temenos';
import { audit } from '../../common/audit';
import { unpackWebFont, WebFontError, webFontFormat } from '../../common/web-fonts';
import { env } from '../../config/env';
import { db } from '../../database/db';
import {
  type BrandFonts,
  FontError,
  type FontFace,
  type FontFamily,
  type FontList,
  type LibraryFamily,
  type LibraryPage,
  type LibraryQuery,
} from './fonts.schema';

type Row = typeof asset.$inferSelect;
type Face = Static<typeof FontFace>;

/** A font file may be this large (CJK families run to about 20 MB a face). */
export const MOST_FONT_BYTES = 30 * 1024 * 1024;
const FOLDER = 'fonts';

const rejected = (code: string, message: string) =>
  FontError.FONT_REJECTED(message, { details: { code } });

function shape(row: Row): Face {
  return {
    id: row.id,
    family: row.name,
    weight: row.fontWeight ?? 400,
    style: row.fontStyle === 'italic' ? 'italic' : 'normal',
    mime: row.mime,
    bytes: row.bytes,
    checksum: row.checksum,
    source: row.source === 'google' ? 'google' : 'upload',
    createdAt: row.createdAt,
  };
}

/**
 * What a font file is, from its bytes: a single TrueType or OpenType font that may be embedded.
 * Collections are refused; web fonts are unpacked before this (`plainFont`).
 */
export function checkFont(bytes: Uint8Array) {
  const tag = bytes.length >= 4 ? new DataView(bytes.buffer, bytes.byteOffset).getUint32(0) : 0;
  const mime =
    tag === 0x4f54544f ? 'font/otf' : tag === 0x00010000 || tag === 0x74727565 ? 'font/ttf' : '';
  if (!mime) {
    if (tag === 0x74746366)
      throw rejected(
        'font_collection',
        'Font collections (TTC) are not supported; upload one font.',
      );
    throw rejected('not_a_font', 'The file is not a TrueType or OpenType font.');
  }
  const face = fontFace(bytes);
  if (!face) throw rejected('font_invalid', 'The font file could not be read.');
  let allowed: boolean;
  try {
    allowed = embeddingPermission(bytes).allowed;
  } catch {
    throw rejected('font_invalid', 'The font file could not be read.');
  }
  if (!allowed) {
    throw rejected('font_embedding_forbidden', 'The font does not allow embedding in documents.');
  }
  const weight = Math.min(1000, Math.max(1, Math.round(face.weight || 400)));
  return { mime, family: face.family, weight, style: face.style };
}

/** A WOFF or WOFF2 file becomes the TrueType or OpenType font inside it (adr/0151). */
export async function plainFont(
  bytes: Uint8Array,
): Promise<{ bytes: Uint8Array; web: 'woff' | 'woff2' | null }> {
  const web = webFontFormat(bytes);
  if (!web) return { bytes, web };
  try {
    return { bytes: await unpackWebFont(bytes, MOST_FONT_BYTES), web };
  } catch (error) {
    if (error instanceof WebFontError) throw rejected(error.code, error.message);
    throw error;
  }
}

async function storeFace(
  userId: string,
  uploaded: Uint8Array,
  meta: { source: 'upload' | 'google'; family?: string; sourceUrl?: string },
): Promise<{ face: Face; created: boolean }> {
  const { bytes, web } = await plainFont(uploaded);
  const info = checkFont(bytes);
  const family = meta.family ?? info.family;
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
  if (found) {
    if (found.kind !== 'font') throw rejected('not_a_font', 'The file is not a font.');
    return { face: shape(found), created: false };
  }
  const file = await storage.put(bytes, { folder: FOLDER });
  const id = Bun.randomUUIDv7();
  const row = await transaction(async () => {
    const [inserted] = await db
      .insert(asset)
      .values({
        id,
        kind: 'font',
        name: family,
        checksum,
        originalKey: file.key,
        normalizedKey: file.key,
        mime: info.mime,
        bytes: bytes.length,
        sourceFormat: web ?? (info.mime === 'font/otf' ? 'otf' : 'ttf'),
        source: meta.source,
        sourceUrl: meta.sourceUrl ?? null,
        fontWeight: info.weight,
        fontStyle: info.style,
        createdBy: userId,
      })
      .onConflictDoNothing()
      .returning();
    if (inserted && meta.source === 'upload') {
      await audit({
        action: 'font.uploaded',
        target: { type: 'asset', id },
        changes: {
          family: { after: family },
          weight: { after: info.weight },
          style: { after: info.style },
        },
      });
    }
    return inserted;
  });
  if (row) {
    await storage.keep(file.key);
    return { face: shape(row), created: true };
  }
  await storage.delete(file.key).catch(() => {});
  const [winner] = await transaction(() =>
    db.select().from(asset).where(eq(asset.checksum, checksum)),
  );
  return { face: shape(winner as Row), created: false };
}

const byFace = (a: Face, b: Face) =>
  a.weight - b.weight || (a.style === b.style ? 0 : a.style === 'normal' ? -1 : 1);

function families(rows: Row[]): Static<typeof FontFamily>[] {
  const grouped = new Map<string, Face[]>();
  for (const row of rows) {
    const list = grouped.get(row.name) ?? [];
    list.push(shape(row));
    grouped.set(row.name, list);
  }
  return [...grouped]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([family, faces]) => ({
      family,
      source: faces.every((face) => face.source === 'google') ? 'google' : 'upload',
      faces: faces.sort(byFace),
    }));
}

// ---- The Google Fonts catalog ----

interface CatalogEntry {
  family: string;
  category: string;
  subsets: string[];
  variants: string[];
  files: Record<string, string>;
  /** A small file with the letters of the family's name (the API's `menu`). */
  menu?: string;
}

let catalog: { at: number; entries: CatalogEntry[] } | undefined;
const CATALOG_MS = 24 * 3600 * 1000;

/** The catalog, by popularity, fetched at most once a day per process. */
async function loadCatalog(): Promise<CatalogEntry[]> {
  if (catalog && Date.now() - catalog.at < CATALOG_MS) return catalog.entries;
  const key = env.GOOGLE_FONTS_API_KEY;
  if (!key) throw FontError.FONT_LIBRARY_UNAVAILABLE('The font library is not set up.');
  const url = new URL(env.GOOGLE_FONTS_API_URL);
  url.searchParams.set('key', key);
  url.searchParams.set('sort', 'popularity');
  let entries: CatalogEntry[];
  try {
    const response = await safeFetch(url.toString(), {
      maxBytes: 20 * 1024 * 1024,
      timeoutMs: 10_000,
      headers: { accept: 'application/json', 'user-agent': 'pageloom-fetcher/1.0' },
      allowPrivate: env.ASSET_ALLOW_PRIVATE,
    });
    if (response.status !== 200) throw new Error(String(response.status));
    const body = JSON.parse(new TextDecoder().decode(response.body)) as { items?: unknown };
    if (!Array.isArray(body.items)) throw new Error('no items');
    entries = (body.items as CatalogEntry[]).filter(
      (item) =>
        typeof item?.family === 'string' &&
        Array.isArray(item.variants) &&
        item.files !== null &&
        typeof item.files === 'object',
    );
  } catch (error) {
    // A stale catalog is better than none.
    if (catalog) return catalog.entries;
    // Never repeat the URL: it carries the key.
    throw FontError.FONT_LIBRARY_UNAVAILABLE(
      error instanceof SafeFetchError
        ? 'The font library did not answer.'
        : 'The font library answered with something unexpected.',
    );
  }
  catalog = { at: Date.now(), entries };
  return entries;
}

/** For tests: forget the catalog. */
export function forgetCatalog() {
  catalog = undefined;
  previews.clear();
}

/** `regular` is `400`, `italic` is `400italic`, `700italic` stays. */
const styleName = (variant: string) =>
  variant === 'regular' ? '400' : variant === 'italic' ? '400italic' : variant;

const libraryShape = (entry: CatalogEntry): Static<typeof LibraryFamily> => ({
  family: entry.family,
  category: entry.category ?? '',
  scripts: entry.subsets ?? [],
  styles: entry.variants.map(styleName),
  preview: typeof entry.menu === 'string',
});

/** Name previews by family: a few KB each, kept for the catalog's lifetime, oldest dropped first. */
const previews = new Map<string, Uint8Array>();
const MOST_PREVIEWS = 2000;
const MOST_PREVIEW_BYTES = 512 * 1024;

const fontMime = (bytes: Uint8Array) =>
  bytes[0] === 0x77 && bytes[1] === 0x4f && bytes[2] === 0x46 && bytes[3] === 0x32
    ? 'font/woff2'
    : bytes[0] === 0x77 && bytes[1] === 0x4f && bytes[2] === 0x46 && bytes[3] === 0x46
      ? 'font/woff'
      : bytes[0] === 0x4f && bytes[1] === 0x54 && bytes[2] === 0x54 && bytes[3] === 0x4f
        ? 'font/otf'
        : 'font/ttf';

/** Only the hosts Google serves font files from, over https. */
function fileUrl(raw: string): string {
  const allowPrivate = env.ASSET_ALLOW_PRIVATE;
  // The catalog may give http links; files are always fetched over https outside tests.
  const url = new URL(allowPrivate ? raw : raw.replace(/^http:\/\//, 'https://'));
  const hosts = env.GOOGLE_FONTS_FILE_HOSTS.split(',').map((host) => host.trim());
  if (!hosts.includes(url.host) || (url.protocol !== 'https:' && !allowPrivate)) {
    throw rejected('font_not_found', 'The library gave a file outside Google Fonts.');
  }
  return url.toString();
}

/** Template fonts that are not built in, by family, in versions of this workspace. */
async function familyInUse(family: string): Promise<boolean> {
  const rows = await db
    .select({ template: templateVersion.template })
    .from(templateVersion)
    .where(sql`strpos(${templateVersion.template}, ${JSON.stringify(family)}) > 0`);
  return rows.some(({ template }) => {
    try {
      const fonts = (JSON.parse(template) as { fonts?: { family?: string; source?: string }[] })
        .fonts;
      return (fonts ?? []).some((font) => font.family === family && font.source !== 'builtin');
    } catch {
      return false;
    }
  });
}

export const fontsService = {
  async upload(userId: string, file: File, family?: string): Promise<Face> {
    const bytes = new Uint8Array(await file.arrayBuffer());
    return (await storeFace(userId, bytes, { source: 'upload', ...(family && { family }) })).face;
  },

  list(): Promise<Static<typeof FontList>> {
    return transaction(async () => {
      const rows = await db
        .select()
        .from(asset)
        .where(and(eq(asset.kind, 'font'), isNull(asset.deletedAt)))
        .orderBy(asc(asset.name));
      const [settings] = await db
        .select({ brand: workspaceSettings.brandFonts })
        .from(workspaceSettings);
      return { families: families(rows), brand: settings?.brand ?? [] };
    });
  },

  /** Sets the brand fonts (adr/0160): names are kept as given, in order, without repeats. */
  setBrand(
    workspaceId: string,
    body: Static<typeof BrandFonts>,
  ): Promise<Static<typeof BrandFonts>> {
    const next = [...new Set(body.families.map((family) => family.trim()).filter(Boolean))];
    return transaction(async () => {
      const [before] = await db
        .select({ brand: workspaceSettings.brandFonts })
        .from(workspaceSettings)
        .where(eq(workspaceSettings.tenantId, workspaceId));
      if (!before) throw new NotFoundException('Workspace not found');
      if (before.brand.join('\u0000') !== next.join('\u0000')) {
        await db
          .update(workspaceSettings)
          .set({ brandFonts: next, updatedAt: new Date() })
          .where(eq(workspaceSettings.tenantId, workspaceId));
        await audit({
          action: 'font.brand_changed',
          target: { type: 'workspace', id: workspaceId },
          changes: { brandFonts: { before: before.brand, after: next } },
        });
      }
      return { families: next };
    });
  },

  /** The families of the workspace's fonts, deleted ones left out. */
  families(): Promise<string[]> {
    return transaction(async () => {
      const rows = await db
        .selectDistinct({ name: asset.name })
        .from(asset)
        .where(and(eq(asset.kind, 'font'), isNull(asset.deletedAt)));
      return rows.map((row) => row.name);
    });
  },

  async content(fontId: string): Promise<Response> {
    const row = await transaction(async () => {
      const [found] = await db
        .select()
        .from(asset)
        .where(and(eq(asset.id, fontId), eq(asset.kind, 'font'), isNull(asset.deletedAt)));
      if (!found) throw new NotFoundException('Font not found');
      return found;
    });
    const file = await storage.get(row.normalizedKey);
    if (!file) throw new NotFoundException('The file is gone');
    return new Response(file.stream(), {
      headers: {
        'content-type': row.mime,
        'cache-control': 'private, max-age=86400',
        'x-content-type-options': 'nosniff',
      },
    });
  },

  /** Soft delete, refused while a published version names the family; the file stays. */
  remove(fontId: string): Promise<void> {
    return transaction(async () => {
      const [row] = await db
        .select()
        .from(asset)
        .where(and(eq(asset.id, fontId), eq(asset.kind, 'font'), isNull(asset.deletedAt)));
      if (!row) throw new NotFoundException('Font not found');
      if (await familyInUse(row.name)) throw FontError.FONT_IN_USE();
      await db.update(asset).set({ deletedAt: new Date() }).where(eq(asset.id, row.id));
      await audit({ action: 'font.deleted', target: { type: 'asset', id: row.id } });
    });
  },

  async library(query: Static<typeof LibraryQuery>): Promise<Static<typeof LibraryPage>> {
    const entries = await loadCatalog();
    const q = query.q?.toLowerCase();
    let found = entries.filter(
      (entry) =>
        (!q || entry.family.toLowerCase().includes(q)) &&
        (!query.category || entry.category === query.category) &&
        (!query.script || (entry.subsets ?? []).includes(query.script)),
    );
    if (query.sort === 'alpha') {
      found = [...found].sort((a, b) => a.family.localeCompare(b.family));
    }
    const offset = query.offset ?? 0;
    const limit = query.limit ?? 50;
    return {
      families: found.slice(offset, offset + limit).map(libraryShape),
      total: found.length,
    };
  },

  /** The letters of a library family's name in that family, for the More fonts dialog. */
  async preview(family: string): Promise<Response> {
    let bytes = previews.get(family);
    if (!bytes) {
      const entry = (await loadCatalog()).find((item) => item.family === family);
      if (!entry || typeof entry.menu !== 'string') throw new NotFoundException('No preview');
      const url = fileUrl(entry.menu);
      try {
        const response = await safeFetch(url, {
          maxBytes: MOST_PREVIEW_BYTES,
          timeoutMs: 10_000,
          headers: { 'user-agent': 'pageloom-fetcher/1.0' },
          allowPrivate: env.ASSET_ALLOW_PRIVATE,
        });
        if (response.status !== 200) throw new Error(String(response.status));
        bytes = response.body;
      } catch {
        throw FontError.FONT_LIBRARY_UNAVAILABLE('The preview could not be downloaded.');
      }
      if (previews.size >= MOST_PREVIEWS) {
        const oldest = previews.keys().next().value;
        if (oldest !== undefined) previews.delete(oldest);
      }
      previews.set(family, bytes);
    }
    return new Response(bytes, {
      headers: {
        'content-type': fontMime(bytes),
        'cache-control': 'private, max-age=86400',
        'x-content-type-options': 'nosniff',
      },
    });
  },

  /** Copies a Google Fonts family (or some of its faces) into the workspace, once. */
  async add(userId: string, family: string, styles?: string[]): Promise<Static<typeof FontFamily>> {
    const entries = await loadCatalog();
    const entry = entries.find((item) => item.family === family);
    if (!entry) throw new NotFoundException('No such family in the library');
    const wanted = entry.variants.filter(
      (variant) => !styles || styles.includes(styleName(variant)),
    );
    if (wanted.length === 0) throw new NotFoundException('The family has none of those styles');
    const faces: Face[] = [];
    let added = 0;
    for (const variant of wanted) {
      const raw = entry.files[variant];
      if (typeof raw !== 'string') continue;
      const url = fileUrl(raw);
      let bytes: Uint8Array;
      try {
        const response = await safeFetch(url, {
          maxBytes: MOST_FONT_BYTES,
          timeoutMs: 20_000,
          headers: { 'user-agent': 'pageloom-fetcher/1.0' },
          allowPrivate: env.ASSET_ALLOW_PRIVATE,
        });
        if (response.status !== 200) throw new Error(String(response.status));
        bytes = response.body;
      } catch {
        throw rejected('font_not_found', `The ${styleName(variant)} face could not be downloaded.`);
      }
      const stored = await storeFace(userId, bytes, { source: 'google', family, sourceUrl: url });
      faces.push(stored.face);
      if (stored.created) added += 1;
    }
    if (added > 0) {
      await audit({
        action: 'font.added',
        target: { type: 'font_family', id: family },
        changes: { faces: { after: added } },
      });
    }
    return { family, source: 'google', faces: faces.sort(byFace) };
  },

  /**
   * The faces of the given families for a render (adr/0144): deleted faces still render, so a
   * published version keeps working.
   */
  async facesOf(
    familyNames: string[],
  ): Promise<
    { id: string; family: string; weight: number; style: 'normal' | 'italic'; data: Uint8Array }[]
  > {
    if (familyNames.length === 0) return [];
    const rows = await transaction(() =>
      db
        .select()
        .from(asset)
        .where(and(eq(asset.kind, 'font'), inArray(asset.name, familyNames))),
    );
    // One file per family, weight and style: the active one, else the newest.
    const chosen = new Map<string, Row>();
    for (const row of rows) {
      const key = `${row.name}\u0000${row.fontWeight}\u0000${row.fontStyle}`;
      const had = chosen.get(key);
      const better =
        !had ||
        (had.deletedAt !== null && row.deletedAt === null) ||
        ((had.deletedAt === null) === (row.deletedAt === null) && row.id > had.id);
      if (better) chosen.set(key, row);
    }
    return Promise.all(
      [...chosen.values()].map(async (row) => {
        const file = await storage.get(row.normalizedKey);
        if (!file) throw new Error(`font file missing for ${row.id}`);
        return {
          id: `font-${row.id}`,
          family: row.name,
          weight: row.fontWeight ?? 400,
          style: row.fontStyle === 'italic' ? ('italic' as const) : ('normal' as const),
          data: new Uint8Array(await file.arrayBuffer()),
        };
      }),
    );
  },
};

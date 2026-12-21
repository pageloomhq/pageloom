// Template marketplace (7.x, adr/0224): a workspace lists one published version of a template, as a
// bundle with its pictures and fonts (adr/0192) and a picture of its first page; any workspace browses
// the listed templates and installs a copy, which is imported like any bundle. Free sharing only.
import { marketplaceListing, organization } from '@pageloom/db';
import { and, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { currentTenant, type Static, storage, transaction, withTenant } from 'temenos';
import { audit } from '../../common/audit';
import { db } from '../../database/db';
import { bundlesService } from '../bundles/bundles.service';
import { importsService } from '../imports/imports.service';
import { templatesService } from '../templates/templates.service';
import {
  type CatalogueQuery,
  type Listing as ListingView,
  MarketplaceError,
  MOST_PREVIEW_BYTES,
  type NewListing,
} from './marketplace.schema';

type Row = typeof marketplaceListing.$inferSelect;

const FOLDER = 'marketplace';
const PAGE = 24;
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const MOST_SIDE = 2000;

function view(row: Row): Static<typeof ListingView> {
  const mine = row.tenantId === currentTenant();
  return {
    id: row.id,
    name: row.name,
    summary: row.summary,
    description: row.description,
    category: row.category as Static<typeof ListingView>['category'],
    tags: row.tags,
    publisher: row.publisher,
    version: row.version,
    installs: row.installs,
    mine,
    templateId: mine ? row.templateId : null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** A PNG's bytes, checked: signature, size, and the header's width and height. */
function previewBytes(base64: string): Uint8Array {
  let bytes: Uint8Array;
  try {
    bytes = Uint8Array.from(Buffer.from(base64, 'base64'));
  } catch {
    throw MarketplaceError.PREVIEW_INVALID();
  }
  if (bytes.length < 33 || bytes.length > MOST_PREVIEW_BYTES)
    throw MarketplaceError.PREVIEW_INVALID();
  if (!PNG.every((b, i) => bytes[i] === b)) throw MarketplaceError.PREVIEW_INVALID();
  const header = new DataView(bytes.buffer, bytes.byteOffset + 16, 8);
  const width = header.getUint32(0);
  const height = header.getUint32(4);
  if (width < 1 || height < 1 || width > MOST_SIDE || height > MOST_SIDE) {
    throw MarketplaceError.PREVIEW_INVALID();
  }
  return bytes;
}

async function ownListingOf(templateId: string): Promise<Row | undefined> {
  const [found] = await transaction(() =>
    db
      .select()
      .from(marketplaceListing)
      .where(
        and(
          eq(marketplaceListing.templateId, templateId),
          eq(marketplaceListing.tenantId, currentTenant() as string),
        ),
      ),
  );
  return found;
}

/** A listing this workspace may see: listed, or its own. */
async function visible(id: string): Promise<Row> {
  const [found] = await transaction(() =>
    db.select().from(marketplaceListing).where(eq(marketplaceListing.id, id)),
  );
  if (!found || (found.status !== 'listed' && found.tenantId !== currentTenant())) {
    throw MarketplaceError.LISTING_NOT_FOUND();
  }
  return found;
}

const forget = (keys: string[]) =>
  Promise.all(keys.map((key) => storage.delete(key).catch(() => {})));

export const marketplaceService = {
  /** Lists a published version, or replaces this template's listing with another version. */
  async publish(userId: string, templateId: string, body: Static<typeof NewListing>) {
    const template = await templatesService.get(templateId);
    // A version that was never published is refused here, with the templates module's error.
    await templatesService.version(templateId, body.version);
    const before = await ownListingOf(templateId);
    if (before?.status === 'removed') throw MarketplaceError.LISTING_REMOVED();
    const preview = previewBytes(body.preview);
    const { zip } = await bundlesService.pack(templateId, body.version);
    const bundle = await storage.put(zip, { folder: FOLDER });
    const picture = await storage.put(preview, { folder: FOLDER });
    const [workspace] = await transaction(() =>
      db
        .select({ name: organization.name })
        .from(organization)
        .where(eq(organization.id, currentTenant() as string)),
    );
    const values = {
      version: body.version,
      name: template.name,
      summary: body.summary,
      description: body.description ?? '',
      category: body.category,
      tags: body.tags ?? [],
      publisher: workspace?.name ?? '',
      bundleKey: bundle.key,
      previewKey: picture.key,
      updatedAt: new Date(),
    };
    const id = before?.id ?? Bun.randomUUIDv7();
    const [saved] = await transaction(async () => {
      const rows = before
        ? await db
            .update(marketplaceListing)
            .set(values)
            .where(eq(marketplaceListing.id, id))
            .returning()
        : await db
            .insert(marketplaceListing)
            .values({ id, templateId, createdBy: userId, ...values })
            .returning();
      await audit({
        action: 'marketplace_listing.published',
        target: { type: 'marketplace_listing', id },
        changes: {
          template: { after: templateId },
          version: { ...(before && { before: before.version }), after: body.version },
          category: { after: body.category },
        },
      });
      return rows;
    });
    if (before) await forget([before.bundleKey, before.previewKey]);
    return view(saved as Row);
  },

  async ofTemplate(templateId: string) {
    await templatesService.get(templateId);
    const found = await ownListingOf(templateId);
    if (!found) throw MarketplaceError.LISTING_NOT_FOUND();
    return view(found);
  },

  /** Takes this template off the marketplace; copies already installed stay. */
  async unlist(templateId: string) {
    await templatesService.get(templateId);
    const found = await ownListingOf(templateId);
    if (!found) throw MarketplaceError.LISTING_NOT_FOUND();
    if (found.status === 'removed') throw MarketplaceError.LISTING_REMOVED();
    await transaction(async () => {
      await db.delete(marketplaceListing).where(eq(marketplaceListing.id, found.id));
      await audit({
        action: 'marketplace_listing.unlisted',
        target: { type: 'marketplace_listing', id: found.id },
        changes: { template: { before: templateId } },
      });
    });
    await forget([found.bundleKey, found.previewKey]);
  },

  async catalogue(query: Static<typeof CatalogueQuery>): Promise<{
    items: Static<typeof ListingView>[];
    page: number;
    more: boolean;
  }> {
    const page = query.page ?? 1;
    const words = query.q?.trim();
    // The words are matched literally: ILIKE's own wildcards are escaped.
    const like = words ? `%${words.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
    const rows = await transaction(() =>
      db
        .select()
        .from(marketplaceListing)
        .where(
          and(
            eq(marketplaceListing.status, 'listed'),
            query.category ? eq(marketplaceListing.category, query.category) : undefined,
            like
              ? or(
                  ilike(marketplaceListing.name, like),
                  ilike(marketplaceListing.summary, like),
                  sql`${words?.toLowerCase()} = any(${marketplaceListing.tags})`,
                )
              : undefined,
          ),
        )
        .orderBy(
          ...(query.sort === 'new'
            ? [desc(marketplaceListing.createdAt)]
            : [desc(marketplaceListing.installs), desc(marketplaceListing.createdAt)]),
        )
        .limit(PAGE + 1)
        .offset((page - 1) * PAGE),
    );
    return { items: rows.slice(0, PAGE).map(view), page, more: rows.length > PAGE };
  },

  async get(id: string) {
    return view(await visible(id));
  },

  /** The first page's picture. */
  async preview(id: string): Promise<Response> {
    const found = await visible(id);
    const file = await storage.get(found.previewKey);
    if (!file) throw MarketplaceError.LISTING_NOT_FOUND();
    return new Response(await file.arrayBuffer(), {
      headers: {
        'content-type': 'image/png',
        'x-content-type-options': 'nosniff',
        'cache-control': 'private, max-age=300',
      },
    });
  },

  /** A copy of the listed version in this workspace, with its pictures and fonts. Free. */
  async install(userId: string, id: string, name?: string) {
    const found = await visible(id);
    const file = await storage.get(found.bundleKey);
    if (!file) throw MarketplaceError.LISTING_NOT_FOUND();
    const source = Buffer.from(await file.arrayBuffer()).toString('base64');
    const created = await importsService.import(userId, {
      name: name ?? found.name,
      format: 'bundle',
      source,
    });
    await transaction(async () => {
      // Counted on the publisher's row through its own policy (adr/0224).
      await db.execute(sql`select set_config('app.listing_install', ${id}, true)`);
      await db
        .update(marketplaceListing)
        .set({ installs: sql`${marketplaceListing.installs} + 1` })
        .where(and(eq(marketplaceListing.id, id), eq(marketplaceListing.status, 'listed')));
      await audit({
        action: 'marketplace_listing.installed',
        target: { type: 'template', id: created.id },
        changes: { listing: { after: id }, version: { after: found.version } },
      });
    });
    return created;
  },

  /** Platform staff take a listing down; the publisher cannot list that template again. */
  async remove(id: string) {
    const found = await visible(id);
    await withTenant(found.tenantId, () =>
      transaction(async () => {
        await db
          .update(marketplaceListing)
          .set({ status: 'removed', updatedAt: new Date() })
          .where(eq(marketplaceListing.id, id));
        await audit({
          action: 'marketplace_listing.removed',
          target: { type: 'marketplace_listing', id },
          changes: { status: { before: found.status, after: 'removed' } },
        });
      }),
    );
  },
};

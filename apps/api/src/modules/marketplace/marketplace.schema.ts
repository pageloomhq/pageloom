import { MARKETPLACE_CATEGORIES } from '@pageloom/db';
import { errors, t } from 'temenos';

export const Category = t.UnionEnum(MARKETPLACE_CATEGORIES);

/** Bytes the first page's picture may have. */
export const MOST_PREVIEW_BYTES = 1024 * 1024;

export const NewListing = t.Object({
  /** The published version to list; later versions are listed by listing again. */
  version: t.Integer({ minimum: 1 }),
  /** One line for the catalogue. */
  summary: t.String({ minLength: 1, maxLength: 160 }),
  description: t.Optional(t.String({ maxLength: 4000 })),
  category: Category,
  tags: t.Optional(
    t.Array(t.String({ minLength: 1, maxLength: 30 }), { maxItems: 8, uniqueItems: true }),
  ),
  /** The first page as a PNG, base64, drawn by the studio. */
  preview: t.String({ minLength: 44, maxLength: Math.ceil((MOST_PREVIEW_BYTES * 4) / 3) + 4 }),
  /** The workspace owns the design and lets anyone use copies of it. */
  agree: t.Literal(true),
});

export const Listing = t.Object({
  id: t.String(),
  name: t.String(),
  summary: t.String(),
  description: t.String(),
  category: Category,
  tags: t.Array(t.String()),
  /** The publishing workspace's name. */
  publisher: t.String(),
  version: t.Integer(),
  installs: t.Integer(),
  /** Listed by the workspace asking. */
  mine: t.Boolean(),
  /** The listed template, for its own workspace only. */
  templateId: t.Union([t.String(), t.Null()]),
  createdAt: t.Date(),
  updatedAt: t.Date(),
});

export const CatalogueQuery = t.Object({
  q: t.Optional(t.String({ maxLength: 100 })),
  /** One of the categories; another value finds nothing. */
  category: t.Optional(t.String({ maxLength: 30 })),
  /** `popular` (default) or `new`. */
  sort: t.Optional(t.String({ maxLength: 10 })),
  page: t.Optional(t.Integer({ minimum: 1, maximum: 100 })),
});

export const CataloguePage = t.Object({
  items: t.Array(Listing),
  page: t.Integer(),
  more: t.Boolean(),
});

export const InstallBody = t.Optional(
  t.Object({ name: t.Optional(t.String({ minLength: 1, maxLength: 200 })) }),
);

export const ListingParams = t.Object({ workspaceId: t.String(), listingId: t.String() });
export const TemplateListingParams = t.Object({ workspaceId: t.String(), templateId: t.String() });

export const MarketplaceError = errors({
  LISTING_NOT_FOUND: [404, 'Listing not found.'],
  PREVIEW_INVALID: [400, 'The preview must be a PNG of at most 1 MB and 2000 × 2000 points.'],
  LISTING_REMOVED: [
    403,
    'This template was removed from the marketplace by Pageloom staff; it cannot be listed again.',
  ],
});

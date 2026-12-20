import { errors, t } from 'temenos';

export const Asset = t.Object({
  id: t.String(),
  /** `pdf` for a PDF kept for section backgrounds (adr/0146); its size is that of page 1. */
  kind: t.Union([t.Literal('image'), t.Literal('pdf')]),
  name: t.String(),
  /** SHA-256 of the normalized file. */
  checksum: t.String(),
  /** Of the normalized file. */
  mime: t.String(),
  width: t.Integer(),
  height: t.Integer(),
  hasAlpha: t.Boolean(),
  bytes: t.Integer(),
  /** What was uploaded or imported, such as `webp`. */
  sourceFormat: t.Union([t.String(), t.Null()]),
  source: t.Union([t.Literal('upload'), t.Literal('url-import')]),
  createdAt: t.Date(),
});

export const Upload = t.Object({
  file: t.File({ maxSize: '20m' }),
  name: t.Optional(t.String({ minLength: 1, maxLength: 200 })),
});

export const Import = t.Object({
  /** An https link to an image; copied once ("Save a copy"). */
  url: t.String({ minLength: 8, maxLength: 2000 }),
  name: t.Optional(t.String({ minLength: 1, maxLength: 200 })),
});

export const LinkedQuery = t.Object({
  /** An https image link that a template keeps linked. */
  url: t.String({ minLength: 8, maxLength: 2000 }),
});

export const AssetQuery = t.Object({
  /** Part of the name. */
  q: t.Optional(t.String({ maxLength: 200 })),
  /** Assets made before this one (the `next` of the previous page). */
  before: t.Optional(t.String({ maxLength: 100 })),
  limit: t.Optional(t.Numeric({ minimum: 1, maximum: 100 })),
  /** Only images, or only PDFs; both when left out. */
  kind: t.Optional(t.Union([t.Literal('image'), t.Literal('pdf')])),
});

export const AssetPage = t.Object({
  assets: t.Array(Asset),
  next: t.Union([t.String(), t.Null()]),
});

export const ContentQuery = t.Object({
  variant: t.Optional(
    t.Union([t.Literal('original'), t.Literal('normalized'), t.Literal('thumb')]),
  ),
});

export const AssetParams = t.Object({ workspaceId: t.String(), assetId: t.String() });

// The codes of the images design, section 5.1, as one 422 with the code in `details`.
export const AssetError = errors({
  IMAGE_REJECTED: [422, 'The image could not be used; `details.code` says why.'],
  ASSET_IN_USE: [409, 'A published template version uses this asset.'],
});

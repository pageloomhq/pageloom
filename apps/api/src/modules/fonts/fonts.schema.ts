import { errors, t } from 'temenos';

export const FontFace = t.Object({
  id: t.String(),
  family: t.String(),
  weight: t.Integer(),
  style: t.Union([t.Literal('normal'), t.Literal('italic')]),
  /** `font/ttf` or `font/otf`. */
  mime: t.String(),
  bytes: t.Integer(),
  checksum: t.String(),
  source: t.Union([t.Literal('upload'), t.Literal('google')]),
  createdAt: t.Date(),
});

export const FontFamily = t.Object({
  family: t.String(),
  /** `google` when every face came from Google Fonts. */
  source: t.Union([t.Literal('upload'), t.Literal('google')]),
  /** Faces by weight, then normal before italic. */
  faces: t.Array(FontFace),
});

export const FontList = t.Object({
  families: t.Array(FontFamily),
  /** Brand fonts: families every template offers first, built-in or in My fonts (adr/0160). */
  brand: t.Array(t.String()),
});

export const BrandFonts = t.Object({
  families: t.Array(t.String({ minLength: 1, maxLength: 200 }), { maxItems: 20 }),
});

export const PreviewQuery = t.Object({ family: t.String({ minLength: 1, maxLength: 200 }) });

export const FontUpload = t.Object({
  file: t.File({ maxSize: '30m' }),
  /** The family the template names; default: the family the file says. */
  family: t.Optional(t.String({ minLength: 1, maxLength: 200 })),
});

export const LibraryQuery = t.Object({
  /** Part of the family name. */
  q: t.Optional(t.String({ maxLength: 200 })),
  /** `serif`, `sans-serif`, `display`, `handwriting` or `monospace`. */
  category: t.Optional(t.String({ maxLength: 40 })),
  /** A Google Fonts subset, such as `latin`, `cyrillic` or `devanagari`. */
  script: t.Optional(t.String({ maxLength: 40 })),
  sort: t.Optional(t.Union([t.Literal('popularity'), t.Literal('alpha')])),
  offset: t.Optional(t.Numeric({ minimum: 0 })),
  limit: t.Optional(t.Numeric({ minimum: 1, maximum: 100 })),
});

export const LibraryFamily = t.Object({
  family: t.String(),
  category: t.String(),
  scripts: t.Array(t.String()),
  /** Faces as weight and style, such as `400`, `700italic`. */
  styles: t.Array(t.String()),
  /** Whether `GET .../library/preview` has the letters of the name in this family. */
  preview: t.Boolean(),
});

export const LibraryPage = t.Object({
  families: t.Array(LibraryFamily),
  total: t.Integer(),
});

export const AddFamily = t.Object({
  family: t.String({ minLength: 1, maxLength: 200 }),
  /** Only these faces (`400`, `700italic`); default every face. */
  styles: t.Optional(t.Array(t.String({ maxLength: 20 }), { maxItems: 40 })),
});

export const FontParams = t.Object({ workspaceId: t.String(), fontId: t.String() });

export const FontError = errors({
  FONT_REJECTED: [422, 'The font could not be used; `details.code` says why.'],
  FONT_IN_USE: [409, 'A published template version uses this font family.'],
  FONT_LIBRARY_UNAVAILABLE: [503, 'The Google Fonts library is not set up or did not answer.'],
});

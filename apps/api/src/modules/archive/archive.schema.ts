import { errors, t } from 'temenos';

export const ArchivedDocument = t.Object({
  id: t.String(),
  templateId: t.Union([t.String(), t.Null()]),
  templateName: t.String(),
  version: t.Union([t.Integer(), t.Null()]),
  /** generate, job, form or html. */
  source: t.String(),
  sourceId: t.Union([t.String(), t.Null()]),
  reference: t.Union([t.String(), t.Null()]),
  fileName: t.String(),
  contentType: t.String(),
  bytes: t.Integer(),
  pages: t.Integer(),
  sha256: t.String(),
  createdAt: t.Date(),
  expiresAt: t.Date(),
});

export const ArchivePage = t.Object({
  documents: t.Array(ArchivedDocument),
  /** Pass as `before` for the next, older page; null on the last page. */
  next: t.Union([t.String(), t.Null()]),
});

export const ArchiveQuery = t.Object({
  templateId: t.Optional(t.String({ maxLength: 100 })),
  /** Exact match on the caller's reference. */
  reference: t.Optional(t.String({ maxLength: 200 })),
  from: t.Optional(t.Date()),
  to: t.Optional(t.Date()),
  /** The `next` of the page before. */
  before: t.Optional(t.String({ maxLength: 100 })),
  limit: t.Optional(t.Integer({ minimum: 1, maximum: 100 })),
});

export const ArchiveParams = t.Object({ workspaceId: t.String(), documentId: t.String() });

export const ArchiveError = errors({
  DOCUMENT_NOT_FOUND: [404, 'Archived document not found'],
  ARCHIVE_FAILED: [500, 'The PDF was made but could not be archived, so it was not sent.'],
});

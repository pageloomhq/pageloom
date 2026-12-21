// The document archive (build item 5.10c, adr/0187). A workspace with `archiveDays` keeps every PDF
// (or ZIP of PDFs) it generates live, with what made it: template, version, source, the caller's
// reference, size, pages and SHA-256, never the data. Owners and admins list, download and delete
// them; downloads and deletions are audited. A daily cron deletes those past their retention.
import { archivedDocument, template, workspaceSettings } from '@pageloom/db';
import { and, desc, eq, gte, lt, lte, type SQL } from 'drizzle-orm';
import { cron, type Static, storage, transaction } from 'temenos';
import { audit } from '../../common/audit';
import { eachWorkspace } from '../../common/each-workspace';
import { db } from '../../database/db';
import {
  type ArchivedDocument,
  ArchiveError,
  type ArchivePage,
  type ArchiveQuery,
} from './archive.schema';

type Row = typeof archivedDocument.$inferSelect;

const DAY = 86_400_000;

const shape = ({ tenantId: _t, fileKey: _k, ...row }: Row): Static<typeof ArchivedDocument> => row;

/** The workspace's retention in days, or null when it keeps nothing. Inside the workspace. */
export async function archiveDays(): Promise<number | null> {
  const [row] = await transaction(() =>
    db.select({ days: workspaceSettings.archiveDays }).from(workspaceSettings),
  );
  return row?.days ?? null;
}

export interface Keep {
  file: Uint8Array | Blob;
  contentType: 'application/pdf' | 'application/zip';
  fileName: string;
  pages: number;
  days: number;
  source: 'generate' | 'job' | 'form' | 'html';
  sourceId?: string | null | undefined;
  templateId?: string | null | undefined;
  version?: number | null | undefined;
  reference?: string | null | undefined;
  now?: Date;
}

export const archiveService = {
  /**
   * Keeps one file, inside the workspace. The same source and source ID (an idempotent retry) are
   * kept once.
   */
  async keep(input: Keep): Promise<string> {
    if (input.sourceId) {
      const [already] = await transaction(() =>
        db
          .select({ id: archivedDocument.id })
          .from(archivedDocument)
          .where(
            and(
              eq(archivedDocument.source, input.source),
              eq(archivedDocument.sourceId, input.sourceId as string),
            ),
          ),
      );
      if (already) return already.id;
    }
    const bytes =
      input.file instanceof Uint8Array
        ? input.file
        : new Uint8Array(await input.file.arrayBuffer());
    const sha256 = new Bun.CryptoHasher('sha256').update(bytes).digest('hex');
    const stored = await storage.put(bytes, { folder: 'archive', allow: [input.contentType] });
    const now = input.now ?? new Date();
    try {
      return await transaction(async () => {
        const [named] = input.templateId
          ? await db
              .select({ name: template.name })
              .from(template)
              .where(eq(template.id, input.templateId))
          : [];
        const id = Bun.randomUUIDv7();
        await db.insert(archivedDocument).values({
          id,
          templateId: input.templateId ?? null,
          templateName: named?.name ?? '',
          version: input.version ?? null,
          source: input.source,
          sourceId: input.sourceId ?? null,
          reference: input.reference ?? null,
          fileKey: stored.key,
          fileName: input.fileName,
          contentType: input.contentType,
          bytes: bytes.byteLength,
          pages: input.pages,
          sha256,
          createdAt: now,
          expiresAt: new Date(now.getTime() + input.days * DAY),
        });
        return id;
      });
    } catch (error) {
      await storage.delete(stored.key).catch(() => {});
      throw error;
    }
  },

  async list(query: Static<typeof ArchiveQuery>): Promise<Static<typeof ArchivePage>> {
    const limit = query.limit ?? 50;
    const where: SQL[] = [];
    if (query.templateId) where.push(eq(archivedDocument.templateId, query.templateId));
    if (query.reference) where.push(eq(archivedDocument.reference, query.reference));
    if (query.from) where.push(gte(archivedDocument.createdAt, query.from));
    if (query.to) where.push(lte(archivedDocument.createdAt, query.to));
    // IDs are UUIDv7: newer IDs sort later, so the cursor is the last ID shown.
    if (query.before) where.push(lt(archivedDocument.id, query.before));
    const rows = await transaction(() =>
      db
        .select()
        .from(archivedDocument)
        .where(and(...where))
        .orderBy(desc(archivedDocument.id))
        .limit(limit + 1),
    );
    const page = rows.slice(0, limit);
    return {
      documents: page.map(shape),
      next: rows.length > limit ? ((page.at(-1) as Row).id ?? null) : null,
    };
  },

  async file(documentId: string): Promise<Response> {
    const row = await transaction(async () => {
      const [found] = await db
        .select()
        .from(archivedDocument)
        .where(eq(archivedDocument.id, documentId));
      if (!found) throw ArchiveError.DOCUMENT_NOT_FOUND();
      // Who read which document is part of the record (regulated archives).
      await audit({
        action: 'archive.downloaded',
        target: { type: 'archived_document', id: documentId },
      });
      return found;
    });
    const file = await storage.get(row.fileKey);
    if (!file) throw ArchiveError.DOCUMENT_NOT_FOUND();
    return new Response(file.stream(), {
      headers: {
        'content-type': row.contentType,
        // Made safe when it was kept.
        'content-disposition': `attachment; filename="${row.fileName}"`,
        'x-content-type-options': 'nosniff',
        'cache-control': 'private, no-store',
        'x-pageloom-sha256': row.sha256,
      },
    });
  },

  async remove(documentId: string): Promise<Static<typeof ArchivedDocument>> {
    const row = await transaction(async () => {
      const [found] = await db
        .delete(archivedDocument)
        .where(eq(archivedDocument.id, documentId))
        .returning();
      if (!found) throw ArchiveError.DOCUMENT_NOT_FOUND();
      await audit({
        action: 'archive.deleted',
        target: { type: 'archived_document', id: documentId },
        changes: { sha256: { before: found.sha256 } },
      });
      return found;
    });
    await storage.delete(row.fileKey).catch(() => {});
    return shape(row);
  },

  /** Deletes documents past their retention in every workspace; returns how many. */
  async sweep(now = new Date()): Promise<number> {
    return eachWorkspace('archive-sweep', async () => {
      const rows = await transaction(() =>
        db
          .select({ id: archivedDocument.id, fileKey: archivedDocument.fileKey })
          .from(archivedDocument)
          .where(lt(archivedDocument.expiresAt, now)),
      );
      let gone = 0;
      for (const row of rows) {
        // The file first: a row is only deleted once its file is, so no file is left behind
        // unlisted. A file that cannot be deleted now is tried again tomorrow.
        try {
          await storage.delete(row.fileKey);
        } catch {
          continue;
        }
        await transaction(() => db.delete(archivedDocument).where(eq(archivedDocument.id, row.id)));
        gone += 1;
      }
      return gone;
    });
  },
};

export const archiveSweepCron = cron('archive-sweep', '45 2 * * *', async function sweepArchive() {
  await archiveService.sweep();
});

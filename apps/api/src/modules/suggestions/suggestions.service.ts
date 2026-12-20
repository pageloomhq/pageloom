// Suggested changes (build item 5.9b, adr/0184). Any member may suggest a whole draft made from a
// known draft revision, viewers too; API keys may not. Someone who may write content accepts it,
// which saves it as the draft only while the draft is still that revision, or rejects it. The author
// may withdraw an open suggestion. The audit log records who decided what, never the draft.
import { compareTemplates, type TemplateDocument } from '@pageloom/core';
import { template, templateSuggestion, user } from '@pageloom/db';
import { and, desc, eq } from 'drizzle-orm';
import { ForbiddenException, type Static, transaction } from 'temenos';
import { audit } from '../../common/audit';
import { db } from '../../database/db';
import { checked, templatesService } from '../templates/templates.service';
import {
  type NewSuggestion,
  type Suggestion,
  type SuggestionDetail,
  SuggestionError,
} from './suggestions.schema';

/** Open suggestions one template may have. */
export const MOST_OPEN = 50;

type Row = typeof templateSuggestion.$inferSelect;

function shape(row: Row, authorName: string | null, revision: number): Static<typeof Suggestion> {
  return {
    id: row.id,
    templateId: row.templateId,
    baseRevision: row.baseRevision,
    summary: row.summary,
    status: row.status as Static<typeof Suggestion>['status'],
    authorId: row.authorId,
    authorName,
    decidedBy: row.decidedBy,
    decidedAt: row.decidedAt,
    createdAt: row.createdAt,
    stale: row.status === 'open' && row.baseRevision !== revision,
  };
}

async function draftOf(templateId: string) {
  const [found] = await db
    .select({ draft: template.draft, revision: template.draftRevision })
    .from(template)
    .where(eq(template.id, templateId));
  if (!found) throw SuggestionError.SUGGESTION_NOT_FOUND();
  return found;
}

async function find(suggestionId: string) {
  const [found] = await db
    .select({ row: templateSuggestion, authorName: user.name })
    .from(templateSuggestion)
    .leftJoin(user, eq(user.id, templateSuggestion.authorId))
    .where(eq(templateSuggestion.id, suggestionId));
  if (!found) throw SuggestionError.SUGGESTION_NOT_FOUND();
  return found;
}

const isModel = (doc: unknown) => (doc as { kind?: unknown }).kind !== 'html';

/** What the suggestion changes in the current draft; HTML templates are one settings change. */
function changesOf(current: TemplateDocument, suggested: TemplateDocument) {
  if (!isModel(current) || !isModel(suggested)) {
    return JSON.stringify(current) === JSON.stringify(suggested)
      ? []
      : [{ kind: 'settings' as const, area: 'html' }];
  }
  return compareTemplates(current, suggested);
}

export const suggestionsService = {
  async list(templateId: string): Promise<Static<typeof Suggestion>[]> {
    await templatesService.get(templateId);
    return transaction(async () => {
      const { revision } = await draftOf(templateId);
      const rows = await db
        .select({ row: templateSuggestion, authorName: user.name })
        .from(templateSuggestion)
        .leftJoin(user, eq(user.id, templateSuggestion.authorId))
        .where(eq(templateSuggestion.templateId, templateId))
        .orderBy(desc(templateSuggestion.createdAt));
      return rows.map(({ row, authorName }) => shape(row, authorName, revision));
    });
  },

  get(suggestionId: string): Promise<Static<typeof SuggestionDetail>> {
    return transaction(async () => {
      const { row, authorName } = await find(suggestionId);
      const current = await draftOf(row.templateId);
      const suggested = JSON.parse(row.draft) as TemplateDocument;
      return {
        ...shape(row, authorName, current.revision),
        draft: suggested as unknown as Record<string, unknown>,
        changes: changesOf(JSON.parse(current.draft) as TemplateDocument, suggested),
      };
    });
  },

  async create(
    userId: string,
    templateId: string,
    body: Static<typeof NewSuggestion>,
  ): Promise<Static<typeof Suggestion>> {
    // A template of another workspace is a 404 here, before the foreign key sees it.
    await templatesService.get(templateId);
    const doc = checked(body.template);
    return transaction(async () => {
      const current = await draftOf(templateId);
      if (body.baseRevision !== current.revision) {
        throw SuggestionError.SUGGESTION_STALE();
      }
      if (changesOf(JSON.parse(current.draft) as TemplateDocument, doc).length === 0) {
        throw SuggestionError.NO_CHANGES();
      }
      const open = await db.$count(
        templateSuggestion,
        and(eq(templateSuggestion.templateId, templateId), eq(templateSuggestion.status, 'open')),
      );
      if (open >= MOST_OPEN) throw SuggestionError.TOO_MANY_SUGGESTIONS();
      const [row] = await db
        .insert(templateSuggestion)
        .values({
          id: Bun.randomUUIDv7(),
          templateId,
          baseRevision: body.baseRevision,
          draft: JSON.stringify(doc),
          summary: body.summary,
          authorId: userId,
        })
        .returning();
      const made = row as Row;
      await audit({
        action: 'suggestion.created',
        target: { type: 'suggestion', id: made.id },
        changes: {
          templateId: { after: templateId },
          baseRevision: { after: made.baseRevision },
        },
      });
      const [author] = await db.select({ name: user.name }).from(user).where(eq(user.id, userId));
      return shape(made, author?.name ?? null, current.revision);
    });
  },

  /** Saves the suggestion as the draft, if the draft is still the revision it was made from. */
  accept(userId: string, suggestionId: string): Promise<Static<typeof Suggestion>> {
    return transaction(async () => {
      const { row, authorName } = await find(suggestionId);
      if (row.status !== 'open') throw SuggestionError.SUGGESTION_CLOSED();
      const current = await draftOf(row.templateId);
      if (row.baseRevision !== current.revision) throw SuggestionError.SUGGESTION_STALE();
      const saved = await templatesService.saveDraft(row.templateId, {
        template: JSON.parse(row.draft),
        revision: row.baseRevision,
      });
      const [decided] = await db
        .update(templateSuggestion)
        .set({ status: 'accepted', decidedBy: userId, decidedAt: new Date() })
        .where(and(eq(templateSuggestion.id, suggestionId), eq(templateSuggestion.status, 'open')))
        .returning();
      if (!decided) throw SuggestionError.SUGGESTION_CLOSED();
      await audit({
        action: 'suggestion.accepted',
        target: { type: 'suggestion', id: suggestionId },
        changes: { revision: { before: row.baseRevision, after: saved.revision } },
      });
      return shape(decided, authorName, saved.revision);
    });
  },

  reject(userId: string, suggestionId: string): Promise<Static<typeof Suggestion>> {
    return close(suggestionId, 'rejected', userId);
  },

  async withdraw(userId: string, suggestionId: string): Promise<Static<typeof Suggestion>> {
    return close(suggestionId, 'withdrawn', userId, true);
  },
};

function close(
  suggestionId: string,
  status: 'rejected' | 'withdrawn',
  userId: string,
  authorOnly = false,
): Promise<Static<typeof Suggestion>> {
  return transaction(async () => {
    const { row, authorName } = await find(suggestionId);
    if (authorOnly && row.authorId !== userId) {
      throw new ForbiddenException('Only its author withdraws a suggestion.');
    }
    if (row.status !== 'open') throw SuggestionError.SUGGESTION_CLOSED();
    const [decided] = await db
      .update(templateSuggestion)
      .set({ status, decidedBy: userId, decidedAt: new Date() })
      .where(and(eq(templateSuggestion.id, suggestionId), eq(templateSuggestion.status, 'open')))
      .returning();
    if (!decided) throw SuggestionError.SUGGESTION_CLOSED();
    await audit({
      action: `suggestion.${status}`,
      target: { type: 'suggestion', id: suggestionId },
    });
    const { revision } = await draftOf(row.templateId);
    return shape(decided, authorName, revision);
  });
}

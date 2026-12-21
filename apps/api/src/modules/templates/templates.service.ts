import {
  build,
  canonicalTemplate,
  hashTemplate,
  type LintIssue,
  lintTemplate,
  type PageloomError,
  type TemplateDocument,
  validateTemplate,
} from '@pageloom/core';
import { template, templateDeployment, templateVersion } from '@pageloom/db';
import { checkRequires, computeRequires, engineVersion, LATEST_PROFILE } from '@pageloom/engine';
import { builtinPlugins } from '@pageloom/plugins';
import {
  and,
  arrayContains,
  asc,
  desc,
  eq,
  ilike,
  inArray,
  lt,
  max,
  or,
  type SQL,
  sql,
} from 'drizzle-orm';
import { NotFoundException, type Static, transaction } from 'temenos';
import { approvedRequest, markPublished } from '../../common/approval-gate';
import { audit } from '../../common/audit';
import { checkHtmlDocument, HtmlProblems, isHtmlDocument } from '../../common/html';
import { assertEditable } from '../../common/licence';
import { badCursor, DEFAULT_LIMIT, decodeCursor, encodeCursor } from '../../common/paging';
import { db } from '../../database/db';
import { checkDesign, designCheckService } from '../design-check/design-check.service';
import { schemaChanges } from '../regression/regression.service';
import { startersService } from '../starters/starters.service';
import { emitWebhook } from '../webhooks/webhooks.service';
import {
  type Deployment,
  type DraftSaved,
  type Environment,
  type LintIssue as LintIssueShape,
  type NewTemplate,
  type TemplateDetail,
  TemplateError,
  type TemplateListQuery,
  type TemplateSummary,
  type TemplateUpdate,
  type VersionDetail,
  type VersionSummary,
} from './templates.schema';

type Env = Static<typeof Environment>;

/** A new blank template sets its text in the bundled Noto Sans, so it renders as it is. */
const BUILTIN_FONTS = [{ id: 'body', family: 'Noto Sans', source: 'builtin' as const }];
const ENVIRONMENTS: Env[] = ['staging', 'production'];

// Every query runs inside `transaction()`, where row-level security shows only this workspace's
// rows; the routes reach this module only after `workspaceAccess()` checked membership.

/**
 * A template checked and in canonical form, or a 422 listing every problem. An HTML template
 * (`kind: 'html'`, adr/0145) is checked by the HTML reader; it is typed as a document only to pass
 * through.
 */
export function checked(input: unknown): TemplateDocument {
  if (isHtmlDocument(input)) {
    try {
      return checkHtmlDocument(input) as unknown as TemplateDocument;
    } catch (error) {
      if (!(error instanceof HtmlProblems)) throw error;
      throw TemplateError.TEMPLATE_INVALID(undefined, {
        details: { errors: error.problems.map((problem) => ({ ...problem, stage: 'template' })) },
      });
    }
  }
  const result = validateTemplate(input);
  if (!result.ok)
    throw TemplateError.TEMPLATE_INVALID(undefined, { details: { errors: result.errors } });
  return canonicalTemplate(result.template);
}

const toJson = (doc: TemplateDocument) => JSON.stringify(doc);

/** The linter reads designed templates; an HTML template's problems show when it renders. */
const lint = (doc: TemplateDocument): LintIssue[] => (isHtmlDocument(doc) ? [] : lintTemplate(doc));

const sha256 = (text: string) => new Bun.CryptoHasher('sha256').update(text).digest('hex');

const issues = (list: LintIssue[]): Static<typeof LintIssueShape>[] =>
  list.map(({ code, severity, message, path }) => ({
    code,
    severity,
    message,
    ...(path === undefined ? {} : { path }),
  }));

/** A new template's draft when none is given: one empty A4 section. */
function blank(): TemplateDocument {
  return build.template([build.section([])], { fonts: BUILTIN_FONTS });
}

/** Text for an `ilike` pattern, matched as written: `%`, `_` and `\\` lose their meaning. */
const likeText = (text: string) => text.replace(/[\\%_]/g, (char) => `\\${char}`);

/** Lower case, trimmed, each once, in the order given. */
const cleanTags = (tags: readonly string[]) => [
  ...new Set(tags.map((tag) => tag.trim().toLowerCase()).filter(Boolean)),
];

async function row(templateId: string) {
  const [found] = await db.select().from(template).where(eq(template.id, templateId));
  if (!found) throw new NotFoundException('Template not found');
  return found;
}

const notFoundVersion = (number: number) => new NotFoundException(`Version ${number} not found`);

/**
 * Which version each step of an environment's history left current. A deployment pushes its
 * version; a rollback takes the top one off. The last entry is what the environment serves.
 */
async function history(templateId: string, environment: Env) {
  const rows = await db
    .select({
      id: templateDeployment.id,
      versionId: templateDeployment.versionId,
      rollbackOf: templateDeployment.rollbackOf,
    })
    .from(templateDeployment)
    .where(
      and(
        eq(templateDeployment.templateId, templateId),
        eq(templateDeployment.environment, environment),
      ),
    )
    .orderBy(asc(templateDeployment.id));
  const stack: { id: string; versionId: string }[] = [];
  for (const entry of rows) {
    if (entry.rollbackOf) stack.pop();
    else stack.push({ id: entry.id, versionId: entry.versionId });
  }
  return stack;
}

async function versionNumber(versionId: string): Promise<number> {
  const [found] = await db
    .select({ number: templateVersion.number })
    .from(templateVersion)
    .where(eq(templateVersion.id, versionId));
  return found?.number ?? 0;
}

async function summary(
  found: typeof template.$inferSelect,
): Promise<Static<typeof TemplateSummary>> {
  const [latest] = await db
    .select({ number: max(templateVersion.number) })
    .from(templateVersion)
    .where(eq(templateVersion.templateId, found.id));
  const environments = { staging: null as number | null, production: null as number | null };
  for (const environment of ENVIRONMENTS) {
    const top = (await history(found.id, environment)).at(-1);
    if (top) environments[environment] = await versionNumber(top.versionId);
  }
  return {
    id: found.id,
    name: found.name,
    folder: found.folder,
    tags: found.tags,
    kind: found.draft.startsWith('{"kind":"html"') ? 'html' : 'designed',
    draftRevision: found.draftRevision,
    latestVersion: latest?.number ?? null,
    environments,
    updatedAt: found.updatedAt,
  };
}

/**
 * Summaries of many templates in three queries (latest versions, deployments) instead of several
 * per template. Deployments are replayed as `history` does: a rollback pops the one before it.
 */
async function summaries(
  rows: {
    id: string;
    name: string;
    folder: string;
    tags: string[];
    draftRevision: number;
    updatedAt: Date;
    head: string;
  }[],
): Promise<Static<typeof TemplateSummary>[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const latest = new Map(
    (
      await db
        .select({ templateId: templateVersion.templateId, number: max(templateVersion.number) })
        .from(templateVersion)
        .where(inArray(templateVersion.templateId, ids))
        .groupBy(templateVersion.templateId)
    ).map((r) => [r.templateId, r.number]),
  );
  const deployed = await db
    .select({
      templateId: templateDeployment.templateId,
      environment: templateDeployment.environment,
      rollbackOf: templateDeployment.rollbackOf,
      number: templateVersion.number,
    })
    .from(templateDeployment)
    .innerJoin(templateVersion, eq(templateVersion.id, templateDeployment.versionId))
    .where(inArray(templateDeployment.templateId, ids))
    .orderBy(asc(templateDeployment.id));
  const stacks = new Map<string, number[]>();
  for (const entry of deployed) {
    const key = `${entry.templateId}:${entry.environment}`;
    const stack = stacks.get(key) ?? [];
    if (entry.rollbackOf) stack.pop();
    else stack.push(entry.number);
    stacks.set(key, stack);
  }
  const top = (id: string, environment: Env) => stacks.get(`${id}:${environment}`)?.at(-1) ?? null;
  return rows.map((found) => ({
    id: found.id,
    name: found.name,
    folder: found.folder,
    tags: found.tags,
    kind: found.head.startsWith('{"kind":"html"') ? 'html' : 'designed',
    draftRevision: found.draftRevision,
    latestVersion: latest.get(found.id) ?? null,
    environments: { staging: top(found.id, 'staging'), production: top(found.id, 'production') },
    updatedAt: found.updatedAt,
  }));
}

function versionSummary(v: typeof templateVersion.$inferSelect): Static<typeof VersionSummary> {
  return {
    number: v.number,
    hash: v.hash,
    engineVersion: v.engineVersion,
    profile: v.profile,
    requires: v.requires as Static<typeof VersionSummary>['requires'],
    createdAt: v.createdAt,
  };
}

async function versionByNumber(templateId: string, number: number) {
  const [found] = await db
    .select()
    .from(templateVersion)
    .where(and(eq(templateVersion.templateId, templateId), eq(templateVersion.number, number)));
  return found;
}

export const templatesService = {
  /** A page of templates, last changed first, and the cursor of the next page (null: the end). */
  async list(
    query: Static<typeof TemplateListQuery> = {},
  ): Promise<{ items: Static<typeof TemplateSummary>[]; next: string | null }> {
    const where: SQL[] = [];
    if (query.q) where.push(ilike(template.name, `%${likeText(query.q)}%`));
    if (query.folder) {
      where.push(
        or(
          eq(template.folder, query.folder),
          ilike(template.folder, `${likeText(query.folder)}/%`),
        ) as SQL,
      );
    }
    if (query.tag) where.push(arrayContains(template.tags, [query.tag.toLowerCase()]));
    const after = decodeCursor(query.cursor, 2);
    if (after) {
      const [updatedAt, id] = after as [string, string];
      where.push(sql`(${template.updatedAt}, ${template.id}) < (${updatedAt}::timestamptz, ${id})`);
    }
    const limit = query.limit ?? DEFAULT_LIMIT;
    return transaction(async () => {
      // Without the draft (it can be large): its first characters tell an HTML template.
      const rows = await db
        .select({
          id: template.id,
          name: template.name,
          folder: template.folder,
          tags: template.tags,
          draftRevision: template.draftRevision,
          updatedAt: template.updatedAt,
          head: sql<string>`left(${template.draft}, 16)`,
        })
        .from(template)
        .where(where.length ? and(...where) : undefined)
        .orderBy(desc(template.updatedAt), desc(template.id))
        .limit(limit + 1);
      const page = rows.slice(0, limit);
      const items = await summaries(page);
      const last = page.at(-1);
      return {
        items,
        next:
          rows.length > limit && last
            ? encodeCursor([last.updatedAt.toISOString(), last.id])
            : null,
      };
    });
  },

  async create(
    userId: string,
    input: Static<typeof NewTemplate>,
  ): Promise<Static<typeof TemplateDetail>> {
    await assertEditable();
    if (input.template !== undefined && input.starter !== undefined)
      throw TemplateError.ONE_SOURCE();
    const doc =
      input.starter !== undefined
        ? startersService.template(input.starter)
        : input.template === undefined
          ? blank()
          : checked(input.template);
    return transaction(async () => {
      const [created] = await db
        .insert(template)
        .values({
          id: Bun.randomUUIDv7(),
          name: input.name,
          folder: input.folder ?? '',
          tags: cleanTags(input.tags ?? []),
          draft: toJson(doc),
          createdBy: userId,
        })
        .returning();
      const found = created as typeof template.$inferSelect;
      await audit({
        action: 'template.created',
        target: { type: 'template', id: found.id },
        changes: {
          name: { after: found.name },
          ...(input.starter !== undefined && { starter: { after: input.starter } }),
        },
      });
      return { ...(await summary(found)), draft: doc, warnings: issues(lint(doc)) };
    });
  },

  /** Renames, moves or relabels; only what changed is audited. */
  async update(
    templateId: string,
    input: Static<typeof TemplateUpdate>,
  ): Promise<Static<typeof TemplateSummary>> {
    await assertEditable();
    return transaction(async () => {
      const before = await row(templateId);
      const next = {
        name: input.name ?? before.name,
        folder: input.folder ?? before.folder,
        tags: input.tags === undefined ? before.tags : cleanTags(input.tags),
      };
      const changes: Record<string, { before: unknown; after: unknown }> = {};
      for (const key of ['name', 'folder', 'tags'] as const) {
        if (JSON.stringify(before[key]) !== JSON.stringify(next[key])) {
          changes[key] = { before: before[key], after: next[key] };
        }
      }
      if (Object.keys(changes).length === 0) return summary(before);
      const [updated] = await db
        .update(template)
        .set({ ...next, updatedAt: new Date() })
        .where(eq(template.id, templateId))
        .returning();
      await audit({
        action: 'template.updated',
        target: { type: 'template', id: templateId },
        changes,
      });
      return summary(updated as typeof template.$inferSelect);
    });
  },

  /** The draft as it is now. */
  async draftOf(templateId: string): Promise<TemplateDocument> {
    return transaction(async () => checked(JSON.parse((await row(templateId)).draft)));
  },

  async get(templateId: string): Promise<Static<typeof TemplateDetail>> {
    return transaction(async () => {
      const found = await row(templateId);
      const draft = JSON.parse(found.draft) as TemplateDocument;
      return { ...(await summary(found)), draft, warnings: issues(lint(draft)) };
    });
  },

  /** Saves over the draft if nobody else saved since `revision`. */
  async saveDraft(
    templateId: string,
    input: { template: Record<string, unknown>; revision: number },
  ): Promise<Static<typeof DraftSaved>> {
    await assertEditable();
    const doc = checked(input.template);
    return transaction(async () => {
      const [saved] = await db
        .update(template)
        .set({ draft: toJson(doc), draftRevision: input.revision + 1, updatedAt: new Date() })
        .where(and(eq(template.id, templateId), eq(template.draftRevision, input.revision)))
        .returning({ revision: template.draftRevision });
      if (!saved) {
        const found = await row(templateId);
        throw TemplateError.DRAFT_CHANGED(undefined, {
          details: { revision: found.draftRevision },
        });
      }
      // The draft itself is document content, so only its revision is recorded.
      await audit({
        action: 'template.draft_saved',
        target: { type: 'template', id: templateId },
        changes: { revision: { before: input.revision, after: saved.revision } },
      });
      return { revision: saved.revision, warnings: issues(lint(doc)) };
    });
  },

  /**
   * Publishes the draft as the next immutable version, recording the engine version and profile
   * it was checked with and what it requires of them. Linter errors stop it; warnings do not. A data
   * schema change that may refuse data the latest version accepted stops it unless `acceptBreaking`
   * (adr/0162).
   */
  async publish(
    templateId: string,
    userId: string,
    { acceptBreaking = false }: { acceptBreaking?: boolean } = {},
  ): Promise<Static<typeof VersionSummary>> {
    await assertEditable();
    // The design check lays the draft out with its sample data, outside the transaction (adr/0161). Its
    // errors stop publishing; a draft that cannot be laid out with its sample data is not judged.
    const [checkedDraft, settings] = await Promise.all([
      transaction(async () => (await row(templateId)).draft),
      designCheckService.settings(),
    ]);
    const designErrors = (await checkDesign(checked(JSON.parse(checkedDraft)), settings)).design
      .filter((issue) => issue.severity === 'error')
      .map(({ code, message, blockId }) => ({
        code,
        message,
        stage: 'template' as const,
        ...(blockId !== undefined && { path: blockId }),
      }));
    return transaction(async () => {
      const found = await row(templateId);
      if (found.draft !== checkedDraft) {
        throw TemplateError.DRAFT_CHANGED(undefined, {
          details: { revision: found.draftRevision },
        });
      }
      const doc = checked(JSON.parse(found.draft));
      const problems: (PageloomError | LintIssue)[] = lint(doc).filter(
        (issue) => issue.severity === 'error',
      );
      problems.push(...(designErrors as PageloomError[]));
      // An HTML template's blocks are made per record, so it records only the engine version.
      const { requires, errors } = isHtmlDocument(doc)
        ? { requires: { engine: engineVersion, plugins: {} }, errors: [] }
        : computeRequires(doc, builtinPlugins, engineVersion);
      problems.push(...errors);
      if (problems.length > 0) {
        throw TemplateError.TEMPLATE_NOT_PUBLISHABLE(undefined, { details: { errors: problems } });
      }
      const [latest] = await db
        .select({ number: max(templateVersion.number) })
        .from(templateVersion)
        .where(eq(templateVersion.templateId, templateId));
      const previous =
        latest?.number == null ? undefined : await versionByNumber(templateId, latest.number);
      const schema = schemaChanges(
        previous && (JSON.parse(previous.template) as TemplateDocument),
        doc,
      );
      if (schema.breaking && !acceptBreaking) {
        throw TemplateError.SCHEMA_BREAKING(undefined, {
          details: { changes: schema.changes.filter((change) => change.breaking) },
        });
      }
      const breaking = schema.changes.filter((change) => change.breaking).map((c) => c.path);
      // A template with an approval rule needs an approved request for this draft (adr/0185).
      const approval = await approvedRequest(templateId, found.draftRevision);
      if (approval === false) throw TemplateError.APPROVAL_REQUIRED();
      const [created] = await db
        .insert(templateVersion)
        .values({
          id: Bun.randomUUIDv7(),
          templateId,
          number: (latest?.number ?? 0) + 1,
          template: toJson(doc),
          hash: isHtmlDocument(doc) ? sha256(toJson(doc)) : await hashTemplate(doc),
          engineVersion,
          profile: LATEST_PROFILE.name,
          requires,
          publishedBy: userId,
        })
        .returning();
      const version = created as typeof templateVersion.$inferSelect;
      if (approval) await markPublished(approval, version.number);
      await audit({
        action: 'template.published',
        target: { type: 'template', id: templateId },
        changes: {
          version: { after: version.number },
          hash: { after: version.hash },
          ...(breaking.length > 0 && { breakingSchemaChanges: { after: breaking } }),
          ...(approval && { publishRequest: { after: approval } }),
        },
      });
      await emitWebhook('template.published', { templateId, version: version.number });
      return versionSummary(version);
    });
  },

  /** A page of versions, newest first, and the cursor of the next page (null: the end). */
  async versions(
    templateId: string,
    query: { limit?: number | undefined; cursor?: string | undefined } = {},
  ): Promise<{ items: Static<typeof VersionSummary>[]; next: string | null }> {
    const after = decodeCursor(query.cursor, 1);
    const below = after ? Number(after[0]) : null;
    if (below !== null && !Number.isInteger(below)) throw badCursor();
    const limit = query.limit ?? DEFAULT_LIMIT;
    return transaction(async () => {
      await row(templateId);
      const rows = await db
        .select()
        .from(templateVersion)
        .where(
          and(
            eq(templateVersion.templateId, templateId),
            ...(below !== null ? [lt(templateVersion.number, below)] : []),
          ),
        )
        .orderBy(desc(templateVersion.number))
        .limit(limit + 1);
      const page = rows.slice(0, limit);
      const last = page.at(-1);
      return {
        items: page.map(versionSummary),
        next: rows.length > limit && last ? encodeCursor([String(last.number)]) : null,
      };
    });
  },

  /** A published version, with its template exactly as published. */
  async version(templateId: string, number: number): Promise<Static<typeof VersionDetail>> {
    return transaction(async () => {
      await row(templateId);
      const found = await versionByNumber(templateId, number);
      if (!found) throw notFoundVersion(number);
      return { ...versionSummary(found), template: JSON.parse(found.template) };
    });
  },

  async deployments(templateId: string): Promise<Static<typeof Deployment>[]> {
    return transaction(async () => {
      await row(templateId);
      const rows = await db
        .select({
          environment: templateDeployment.environment,
          number: templateVersion.number,
          rollbackOf: templateDeployment.rollbackOf,
          createdAt: templateDeployment.createdAt,
        })
        .from(templateDeployment)
        .innerJoin(templateVersion, eq(templateVersion.id, templateDeployment.versionId))
        .where(eq(templateDeployment.templateId, templateId))
        .orderBy(desc(templateDeployment.id));
      return rows.map((r) => ({
        environment: r.environment as Env,
        version: r.number,
        rollback: r.rollbackOf !== null,
        createdAt: r.createdAt,
      }));
    });
  },

  /** Makes `environment` serve version `number`. */
  async deploy(
    templateId: string,
    environment: Env,
    number: number,
    userId: string,
  ): Promise<Static<typeof Deployment>> {
    return transaction(async () => {
      await row(templateId);
      const found = await versionByNumber(templateId, number);
      if (!found) throw notFoundVersion(number);
      const serving = (await history(templateId, environment)).at(-1);
      const before = serving ? await versionNumber(serving.versionId) : null;
      const [created] = await db
        .insert(templateDeployment)
        .values({
          id: Bun.randomUUIDv7(),
          templateId,
          environment,
          versionId: found.id,
          deployedBy: userId,
        })
        .returning({ createdAt: templateDeployment.createdAt });
      await audit({
        action: 'template.deployed',
        target: { type: 'template', id: templateId },
        changes: { [environment]: { before, after: number } },
      });
      await emitWebhook('template.deployed', {
        templateId,
        environment,
        version: number,
        rollback: false,
      });
      return {
        environment,
        version: number,
        rollback: false,
        createdAt: (created as { createdAt: Date }).createdAt,
      };
    });
  },

  /** Puts `environment` back on the version it served before its current one. */
  async rollback(
    templateId: string,
    environment: Env,
    userId: string,
  ): Promise<Static<typeof Deployment>> {
    return transaction(async () => {
      await row(templateId);
      const stack = await history(templateId, environment);
      const current = stack.at(-1);
      const previous = stack.at(-2);
      if (!current) throw TemplateError.NOT_DEPLOYED();
      if (!previous) throw TemplateError.NOTHING_TO_ROLL_BACK();
      const [created] = await db
        .insert(templateDeployment)
        .values({
          id: Bun.randomUUIDv7(),
          templateId,
          environment,
          versionId: previous.versionId,
          rollbackOf: current.id,
          deployedBy: userId,
        })
        .returning({ createdAt: templateDeployment.createdAt });
      const back = await versionNumber(previous.versionId);
      await audit({
        action: 'template.rolled_back',
        target: { type: 'template', id: templateId },
        changes: { [environment]: { before: await versionNumber(current.versionId), after: back } },
      });
      await emitWebhook('template.deployed', {
        templateId,
        environment,
        version: back,
        rollback: true,
      });
      return {
        environment,
        version: back,
        rollback: true,
        createdAt: (created as { createdAt: Date }).createdAt,
      };
    });
  },

  /**
   * The version a render uses, pinned to an environment or a version number, checked against this
   * engine and its plugins (adr/0055). Generation (3.3) starts here.
   */
  async resolve(
    templateId: string,
    pin: { environment?: Env | undefined; version?: number | undefined },
  ): Promise<Static<typeof VersionDetail>> {
    if ((pin.environment === undefined) === (pin.version === undefined))
      throw TemplateError.PIN_ONE();
    return transaction(async () => {
      await row(templateId);
      let found: typeof templateVersion.$inferSelect | undefined;
      if (pin.environment) {
        const top = (await history(templateId, pin.environment)).at(-1);
        if (!top) throw TemplateError.NOT_DEPLOYED();
        [found] = await db
          .select()
          .from(templateVersion)
          .where(eq(templateVersion.id, top.versionId));
      } else {
        found = await versionByNumber(templateId, pin.version as number);
        if (!found) throw notFoundVersion(pin.version as number);
      }
      const v = found as typeof templateVersion.$inferSelect;
      const errors = checkRequires(v.requires, builtinPlugins, engineVersion);
      if (errors.length > 0) {
        throw TemplateError.TEMPLATE_CANNOT_RENDER(undefined, { details: { errors } });
      }
      return { ...versionSummary(v), template: JSON.parse(v.template) };
    });
  },
};

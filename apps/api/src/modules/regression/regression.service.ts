// Regression checks before publishing (docs/design/engine.md, guarantee 3; adr/0162). The draft's sample
// data sets are the test cases: each is laid out with the published version as it renders today and with
// the draft as it would publish, and the pages, warnings and design issues are compared. The data schemas
// are compared for breaking changes, and a newer compatibility profile is laid out on its own so its
// changes show apart from the draft's.
import {
  compareDataSchemas,
  type DataSchemaNode,
  type JsonValue,
  type SchemaChange,
  type TemplateDocument,
} from '@pageloom/core';
import { template, templateVersion } from '@pageloom/db';
import { encodeDisplayList } from '@pageloom/display-list';
import {
  type DesignSettings,
  engineVersion,
  LATEST_PROFILE,
  profileNotes,
  RenderError,
} from '@pageloom/engine';
import { layoutVersion } from '@pageloom/worker/render';
import { and, desc, eq } from 'drizzle-orm';
import { NotFoundException, transaction } from 'temenos';
import { HtmlProblems, isHtmlDocument, prepareOne } from '../../common/html';
import { db } from '../../database/db';
import { designCheckService } from '../design-check/design-check.service';

export interface Note {
  code: string;
  message: string;
  path?: string;
}

/** One layout of one data set. */
export interface Side {
  pages: number;
  /** SHA-256 of each page's display list: equal hashes draw equal pages. */
  pageHashes: string[];
  warnings: Note[];
  /** Why it could not be laid out; then it has no pages. */
  errors: (Note & { stage: string })[];
}

export interface SetResult {
  id: string;
  name: string;
  /** The published version with this data; absent when nothing is published. */
  before?: Side;
  after: Side;
  /** Page numbers, from 1, that draw differently (or are on one side only). */
  changedPages: number[];
  newWarnings: Note[];
  goneWarnings: Note[];
}

export interface EngineNotes {
  from?: { version: string; profile: string };
  to: { version: string; profile: string };
  /** What publishing again changes in the engine's behaviour, in words. */
  notes: string[];
  /** When the profile changes: the published version laid out with both, set by set. */
  sets: {
    id: string;
    name: string;
    changedPages: number[];
    pagesBefore: number;
    pagesAfter: number;
  }[];
}

export interface Regression {
  draftRevision: number;
  against?: { number: number; engineVersion: string; profile: string };
  schema: { changes: SchemaChange[]; breaking: boolean };
  engine: EngineNotes;
  sets: SetResult[];
}

/** The draft's data sets: its sample data first, then its named sets. */
export function dataSets(doc: TemplateDocument): { id: string; name: string; data: JsonValue }[] {
  return [
    { id: 'sample', name: 'Sample data', data: (doc.sampleData ?? {}) as JsonValue },
    ...(doc.sampleSets ?? []).map((set) => ({
      id: set.id,
      name: set.name,
      data: set.data as JsonValue,
    })),
  ];
}

const sha256 = (bytes: Uint8Array) => new Bun.CryptoHasher('sha256').update(bytes).digest('hex');

const schemaOf = (doc: TemplateDocument): DataSchemaNode | undefined =>
  isHtmlDocument(doc) ? undefined : (doc.dataSchema as DataSchemaNode | undefined);

/** The schema changes from a published template to the draft; nothing when none is published. */
export function schemaChanges(
  published: TemplateDocument | undefined,
  draft: TemplateDocument,
): { changes: SchemaChange[]; breaking: boolean } {
  if (!published) return { changes: [], breaking: false };
  const changes = compareDataSchemas(schemaOf(published), schemaOf(draft));
  return { changes, breaking: changes.some((change) => change.breaking) };
}

/** Lays one template out with one data set as generation would, with the design check. */
async function layOut(
  doc: TemplateDocument,
  data: JsonValue,
  profile: string,
  settings: DesignSettings,
): Promise<Side> {
  try {
    const prepared = await prepareOne(doc, data);
    const laidOut = await layoutVersion({
      template: prepared.template,
      images: prepared.images,
      fonts: prepared.fonts,
      pdfs: prepared.pdfs,
      data: prepared.data as JsonValue,
      profile,
      now: new Date(0),
      designCheck: settings,
    });
    const warnings: Note[] = [
      ...prepared.warnings.map(({ code, message, selector }) => ({
        code,
        message,
        ...(selector !== undefined && { path: selector }),
      })),
      ...laidOut.report.warnings.map(({ code, message, path }) => ({
        code,
        message,
        ...(path !== undefined && { path }),
      })),
      ...(laidOut.report.design ?? []).map(({ code, message, blockId }) => ({
        code,
        message,
        ...(blockId !== undefined && { path: blockId }),
      })),
    ];
    return {
      pages: laidOut.displayLists.length,
      pageHashes: laidOut.displayLists.map((list) => sha256(encodeDisplayList(list))),
      warnings,
      errors: [],
    };
  } catch (error) {
    const problems =
      error instanceof RenderError
        ? error.errors
        : error instanceof HtmlProblems
          ? error.problems.map((problem) => ({ ...problem, stage: 'render' }))
          : undefined;
    if (!problems) throw error;
    return {
      pages: 0,
      pageHashes: [],
      warnings: [],
      errors: problems.map(({ code, message, path, stage }) => ({
        code,
        message,
        stage: stage ?? 'render',
        ...(path !== undefined && { path }),
      })),
    };
  }
}

/** Pages, from 1, whose drawings differ, counting pages on one side only. */
export function changedPages(before: string[], after: string[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < Math.max(before.length, after.length); i++)
    if (before[i] !== after[i]) out.push(i + 1);
  return out;
}

// Design messages carry measured values, so a design issue is the same issue on the same block.
const keyOf = (note: Note) =>
  note.code.startsWith('design.')
    ? `${note.code}|${note.path ?? ''}`
    : `${note.code}|${note.path ?? ''}|${note.message}`;

function difference(a: Note[], b: Note[]): Note[] {
  const seen = new Set(b.map(keyOf));
  const out = new Map<string, Note>();
  for (const note of a) if (!seen.has(keyOf(note))) out.set(keyOf(note), note);
  return [...out.values()];
}

/** The draft and its latest (or a given) published version, read in the open transaction. */
export async function readPair(templateId: string, against?: number) {
  const [found] = await db
    .select({ draft: template.draft, draftRevision: template.draftRevision })
    .from(template)
    .where(eq(template.id, templateId));
  if (!found) throw new NotFoundException('Template not found');
  const [version] = await db
    .select()
    .from(templateVersion)
    .where(
      against === undefined
        ? eq(templateVersion.templateId, templateId)
        : and(eq(templateVersion.templateId, templateId), eq(templateVersion.number, against)),
    )
    .orderBy(desc(templateVersion.number))
    .limit(1);
  if (against !== undefined && !version)
    throw new NotFoundException(`Version ${against} not found`);
  return { draft: found.draft, draftRevision: found.draftRevision, version };
}

/**
 * Compares a checked draft with a published version. Each data set is laid out up to three times: the
 * published version with its own profile (what it serves today), the draft with the latest profile, and,
 * when the profiles differ, the published version with the latest profile, for the engine notes.
 */
export async function compareWithPublished(
  draft: TemplateDocument,
  draftRevision: number,
  published:
    | { number: number; engineVersion: string; profile: string; template: TemplateDocument }
    | undefined,
  settings: DesignSettings,
): Promise<Regression> {
  const latest = LATEST_PROFILE.name;
  const profileChanges = published !== undefined && published.profile !== latest;
  const engine: EngineNotes = {
    ...(published && { from: { version: published.engineVersion, profile: published.profile } }),
    to: { version: engineVersion, profile: latest },
    notes: [],
    sets: [],
  };
  if (published && published.engineVersion !== engineVersion) {
    engine.notes.push(
      `Version ${published.number} was published with engine ${published.engineVersion}; this draft publishes with engine ${engineVersion}.`,
    );
  }
  if (published && profileChanges) {
    engine.notes.push(
      `Version ${published.number} lays out with profile ${published.profile}; this draft publishes with profile ${latest}.`,
      ...profileNotes(published.profile),
    );
  }

  const sets: SetResult[] = [];
  for (const set of dataSets(draft)) {
    const after = await layOut(draft, set.data, latest, settings);
    if (!published) {
      sets.push({
        id: set.id,
        name: set.name,
        after,
        changedPages: [],
        newWarnings: [],
        goneWarnings: [],
      });
      continue;
    }
    const before = await layOut(published.template, set.data, published.profile, settings);
    sets.push({
      id: set.id,
      name: set.name,
      before,
      after,
      changedPages: changedPages(before.pageHashes, after.pageHashes),
      newWarnings: difference(after.warnings, before.warnings),
      goneWarnings: difference(before.warnings, after.warnings),
    });
    if (profileChanges && before.errors.length === 0) {
      const upgraded = await layOut(published.template, set.data, latest, settings);
      engine.sets.push({
        id: set.id,
        name: set.name,
        changedPages: changedPages(before.pageHashes, upgraded.pageHashes),
        pagesBefore: before.pages,
        pagesAfter: upgraded.pages,
      });
    }
  }
  return {
    draftRevision,
    ...(published && {
      against: {
        number: published.number,
        engineVersion: published.engineVersion,
        profile: published.profile,
      },
    }),
    schema: schemaChanges(published?.template, draft),
    engine,
    sets,
  };
}

export const regressionService = {
  /**
   * The draft against its latest published version, or version `against`. Layouts run outside the
   * transaction, as the design check's do.
   */
  async compare(templateId: string, against?: number): Promise<Regression> {
    const pair = await transaction(() => readPair(templateId, against));
    const draft = JSON.parse(pair.draft) as TemplateDocument;
    const published = pair.version && {
      number: pair.version.number,
      engineVersion: pair.version.engineVersion,
      profile: pair.version.profile,
      template: JSON.parse(pair.version.template) as TemplateDocument,
    };
    return compareWithPublished(
      draft,
      pair.draftRevision,
      published,
      await designCheckService.settings(),
    );
  },
};

// The design check of a draft and the workspace's settings for it (docs/specs/design-check.md; adr/0161).
// A draft is laid out with its sample data and the workspace's fonts and pictures, as generation would.
import {
  type JsonValue,
  type LintIssue,
  lintTemplate,
  type PageloomError,
  type TemplateDocument,
} from '@pageloom/core';
import { workspaceSettings } from '@pageloom/db';
import {
  type DesignIssue,
  type DesignSettings,
  LATEST_PROFILE,
  RenderError,
} from '@pageloom/engine';
import { layoutVersion } from '@pageloom/worker/render';
import { eq } from 'drizzle-orm';
import { NotFoundException, type Static, transaction } from 'temenos';
import { audit } from '../../common/audit';
import { HtmlProblems, isHtmlDocument, prepareOne } from '../../common/html';
import { db } from '../../database/db';
import type { DesignCheck } from './design-check.schema';

/** The workspace's settings, in the transaction already open. */
async function settingsHere(): Promise<DesignSettings> {
  const [row] = await db
    .select({ settings: workspaceSettings.designCheck })
    .from(workspaceSettings);
  return (row?.settings ?? {}) as DesignSettings;
}

export interface DraftCheck {
  design: DesignIssue[];
  errors: PageloomError[];
  pages?: number;
}

/**
 * Lays the template out with its sample data and runs the design check. A draft that cannot be laid out
 * has no design results, only the reasons.
 */
export async function checkDesign(
  doc: TemplateDocument,
  settings: DesignSettings,
): Promise<DraftCheck> {
  const data = (doc.sampleData ?? {}) as JsonValue;
  let prepared: Awaited<ReturnType<typeof prepareOne>>;
  try {
    prepared = await prepareOne(doc, data);
  } catch (error) {
    if (!(error instanceof HtmlProblems)) throw error;
    // The problems of an HTML document, as engine errors.
    const errors = error.problems.map(
      (problem) => ({ ...problem, stage: 'render' }) as PageloomError,
    );
    return { design: [], errors };
  }
  try {
    const laidOut = await layoutVersion({
      template: prepared.template,
      images: prepared.images,
      fonts: prepared.fonts,
      pdfs: prepared.pdfs,
      data: prepared.data as JsonValue,
      profile: LATEST_PROFILE.name,
      now: new Date(0),
      designCheck: settings,
    });
    return { design: laidOut.report.design ?? [], errors: [], pages: laidOut.pages.length };
  } catch (error) {
    if (!(error instanceof RenderError)) throw error;
    return { design: [], errors: error.errors };
  }
}

const lintOf = (doc: TemplateDocument): LintIssue[] =>
  isHtmlDocument(doc) ? [] : lintTemplate(doc);

export const designCheckService = {
  settings(): Promise<DesignSettings> {
    return transaction(settingsHere);
  },

  setSettings(workspaceId: string, next: DesignSettings): Promise<DesignSettings> {
    return transaction(async () => {
      const [before] = await db
        .select({ settings: workspaceSettings.designCheck })
        .from(workspaceSettings)
        .where(eq(workspaceSettings.tenantId, workspaceId));
      if (!before) throw new NotFoundException('Workspace not found');
      if (JSON.stringify(before.settings) !== JSON.stringify(next)) {
        await db
          .update(workspaceSettings)
          .set({ designCheck: next as Record<string, unknown>, updatedAt: new Date() })
          .where(eq(workspaceSettings.tenantId, workspaceId));
        await audit({
          action: 'workspace.design_check_changed',
          target: { type: 'workspace', id: workspaceId },
          changes: { designCheck: { before: before.settings, after: next } },
        });
      }
      return next;
    });
  },

  /** The linter and the design check of a template, with the workspace's settings. */
  async check(doc: TemplateDocument): Promise<Static<typeof DesignCheck>> {
    const settings = await this.settings();
    const lint = lintOf(doc);
    const found = await checkDesign(doc, settings);
    const ok =
      found.errors.length === 0 &&
      !lint.some((issue) => issue.severity === 'error') &&
      !found.design.some((issue) => issue.severity === 'error');
    return {
      ok,
      lint: lint.map(({ code, severity, message, path }) => ({
        code,
        severity,
        message,
        ...(path === undefined ? {} : { path }),
      })),
      design: found.design,
      errors: found.errors.map(({ code, message, path, stage }) => ({
        code,
        message,
        stage,
        ...(path === undefined ? {} : { path }),
      })),
      ...(found.pages !== undefined && { pages: found.pages }),
      settings,
    };
  },
};

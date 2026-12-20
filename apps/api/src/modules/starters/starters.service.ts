// Starter templates (build item 4.12, adr/0163; as code from 4.16, adr/0165): the studio's gallery for a new template, and what
// `POST .../templates` copies with `starter`. They are the same for everyone and never change at run time.
import type { PageSetup, TemplateDocument } from '@pageloom/core';
import { presetSize } from '@pageloom/engine';
import { type Starter, starterById, starters } from '@pageloom/templates';
import type { Static } from 'temenos';
import { type StarterDetail, StarterError, type StarterSummary } from './starters.schema';

/** The page's size in points, turned for landscape. */
export function pageSize(page: PageSetup): { width: number; height: number } {
  const { width, height } =
    (typeof page.size === 'string' ? presetSize(page.size) : page.size) ??
    ({ width: 595.28, height: 841.89 } as const);
  return page.orientation === 'landscape' ? { width: height, height: width } : { width, height };
}

const summary = ({ template, ...starter }: Starter): Static<typeof StarterSummary> => ({
  ...starter,
  page: pageSize((template.sections[0] as TemplateDocument['sections'][number]).page),
});

export const startersService = {
  list(): Static<typeof StarterSummary>[] {
    return starters().map(summary);
  },

  get(id: string): Static<typeof StarterDetail> {
    const starter = starterById(id);
    if (!starter) throw StarterError.STARTER_NOT_FOUND();
    return { ...summary(starter), template: structuredClone(starter.template) };
  },

  /** A copy of the starter's template, for a new template. */
  template(id: string): TemplateDocument {
    const starter = starterById(id);
    if (!starter) throw StarterError.STARTER_NOT_FOUND();
    return structuredClone(starter.template);
  },
};

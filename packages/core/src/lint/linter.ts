// The template linter (docs/design/model.md, "Template JSON quality"). Rules for bindings, page
// geometry and accessibility are added with the features they check.
import type { TemplateDocument } from '../model/types';
import { indexTemplate } from './index-template';
import type { LintIssue, Rule } from './issue';
import { componentCycles } from './rules/component-cycles';
import { expandedLimits } from './rules/expanded-limits';
import { expressions } from './rules/expressions';
import { footnotes } from './rules/footnotes';
import { formats } from './rules/formats';
import { imageAlt } from './rules/image-alt';
import { languages } from './rules/languages';
import { links } from './rules/links';
import { references } from './rules/references';
import { uniqueIds } from './rules/unique-ids';

export type { LintIssue, LintSeverity } from './issue';

const RULES: Rule[] = [
  uniqueIds,
  references,
  links,
  expressions,
  formats,
  componentCycles,
  expandedLimits,
  imageAlt,
  footnotes,
];

/** The template must already have passed `validateTemplate`. */
export function lintTemplate(template: TemplateDocument): LintIssue[] {
  const index = indexTemplate(template);
  return [...RULES.flatMap((rule) => rule(index)), ...languages(template)];
}

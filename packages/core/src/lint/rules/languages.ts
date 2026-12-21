import { isLanguageTag, translatableIds } from '../../commands/translations';
import type { TemplateDocument } from '../../model/types';
import { type LintIssue, lintError, lintWarning } from '../issue';

/** Language tags must be BCP 47; a translation for a block that is gone is reported (adr/0173). */
export function languages(template: TemplateDocument): LintIssue[] {
  const issues: LintIssue[] = [];
  if (template.language !== undefined && !isLanguageTag(template.language))
    issues.push(lintError('lint.language', 'language'));
  // An accessible PDF names its language (adr/0228): without one every render is refused.
  if (template.pdfUA !== undefined && template.language === undefined && !template.languageFrom)
    issues.push(lintWarning('lint.accessible_pdf', 'pdfUA'));
  const translations = template.translations ?? {};
  if (Object.keys(translations).length === 0) return issues;
  const ids = translatableIds(template);
  for (const [tag, texts] of Object.entries(translations)) {
    if (!isLanguageTag(tag)) issues.push(lintError('lint.language', `translations.${tag}`));
    for (const id of Object.keys(texts))
      if (!ids.has(id))
        issues.push(lintWarning('lint.unknown_translation', `translations.${tag}.${id}`));
  }
  return issues;
}

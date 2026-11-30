import type { Found } from '../index-template';
import { type LintIssue, lintError, type Rule } from '../issue';

/** Styles, fonts, components and cross-reference targets must exist in the template. */
export const references: Rule = (index) => {
  const { template } = index;
  const styles = new Set(Object.keys(template.styles ?? {}));
  const fonts = new Set((template.fonts ?? []).map((font) => font.id));
  const components = new Set(index.components.keys());
  const componentUses = [index.sections, ...index.components.values()].flatMap((tree) => tree.uses);

  const unknown = (
    code: Parameters<typeof lintError>[0],
    uses: Found[],
    known: Set<string>,
  ): LintIssue[] =>
    uses
      .filter(({ name }) => !known.has(name))
      .map(({ name, path }) => lintError(code, path, { name }));

  return [
    ...unknown('lint.unknown_style', index.styleUses, styles),
    ...unknown('lint.unknown_font', index.fontUses, fonts),
    ...unknown('lint.unknown_component', componentUses, components),
    ...unknown('lint.unknown_target', index.targetUses, index.blockIds),
  ];
};

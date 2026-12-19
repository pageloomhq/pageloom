// Section commands. Each is pure: it returns a new template and leaves its input as it was.
import type { PageSetup, TemplateDocument } from '../model/types';
import { validateTemplate } from '../model/validate';
import { CommandError } from './error';
import { survey, updateAt } from './locate';

export type UpdatePageSetupArgs = {
  section: string;
  /** Page setup properties to replace. `margins` replaces all four sides. */
  set?: Partial<PageSetup>;
  /** Page setup properties to remove, so that their defaults apply. */
  unset?: readonly (keyof PageSetup)[];
};

/** Changes the page size, orientation, margins or other page setup of one section. */
export function updatePageSetup(
  template: TemplateDocument,
  args: UpdatePageSetupArgs,
): TemplateDocument {
  const { section, set = {}, unset = [] } = args;
  const index = survey(template).sections.get(section);
  if (index === undefined) throw new CommandError('command.unknown_target', { id: section });
  const old = template.sections[index]?.page as PageSetup;
  const page = Object.fromEntries(
    Object.entries({ ...old, ...set }).filter(
      ([key, value]) => value !== undefined && !unset.includes(key as keyof PageSetup),
    ),
  ) as PageSetup;
  const changed = updateAt(template, ['sections', index, 'page'], () => page);
  const result = validateTemplate(changed);
  if (!result.ok) throw new CommandError('command.invalid_value', { errors: result.errors });
  return changed;
}

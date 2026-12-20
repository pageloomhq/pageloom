// Section commands. Each is pure: it returns a new template and leaves its input as it was.
import type {
  Block,
  HeaderFooterSet,
  LineNumbers,
  NumberScope,
  PageSetup,
  Section,
  TemplateDocument,
} from '../model/types';
import { validateTemplate } from '../model/validate';
import { CommandError } from './error';
import { checkPlacement, subtree, survey, updateAt } from './locate';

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

/** A header or a footer. */
export type RunningArea = 'header' | 'footer';
/** Which pages of a section a header or footer variant stands on (see `HeaderFooterSet`). */
export type RunningVariant = keyof HeaderFooterSet;

const sectionIndex = (template: TemplateDocument, id: string) => {
  const index = survey(template).sections.get(id);
  if (index === undefined) throw new CommandError('command.unknown_target', { id });
  return index;
};

const checked = (template: TemplateDocument) => {
  const result = validateTemplate(template);
  if (!result.ok) throw new CommandError('command.invalid_value', { errors: result.errors });
  return template;
};

export type EnableHeaderVariantArgs = {
  section: string;
  area: RunningArea;
  variant: RunningVariant;
  /** Its content, with IDs new to the template; `null` shows nothing (not for `default`). */
  blocks: Block[] | null;
};

/**
 * Gives a section's header or footer a variant (docs/design/pagination.md, "Editing headers and
 * footers"): different first, even or last pages, or the default. A variant it had is replaced.
 */
export function enableHeaderVariant(
  template: TemplateDocument,
  args: EnableHeaderVariantArgs,
): TemplateDocument {
  const { area, variant, blocks } = args;
  if (blocks === null && variant === 'default') {
    throw new CommandError('command.invalid_value', { variant });
  }
  const index = sectionIndex(template, args.section);
  const section = template.sections[index] as Section;
  const old = section[area]?.[variant];
  const found = survey(template);
  const replaced: string[] = [];
  for (const block of old ?? []) replaced.push(...subtree(block).ids);
  for (const block of blocks ?? []) checkPlacement(found, block, 0, replaced);
  return checked(
    updateAt(template, ['sections', index], (part) => {
      const current = part as Section;
      return { ...current, [area]: { ...current[area], [variant]: blocks } };
    }),
  );
}

/** Takes a variant away from a section's header or footer: those pages show the default again. */
export function removeHeaderVariant(
  template: TemplateDocument,
  args: { section: string; area: RunningArea; variant: RunningVariant },
): TemplateDocument {
  const index = sectionIndex(template, args.section);
  return checked(
    updateAt(template, ['sections', index], (part) => {
      const current = part as Section;
      const { [args.variant]: _gone, ...rest } = current[args.area] ?? {};
      const { [args.area]: _area, ...others } = current;
      return Object.keys(rest).length > 0 ? { ...others, [args.area]: rest } : others;
    }),
  );
}

/** How far a header stands from the top edge, or a footer from the bottom edge, in points. */
export function setHeaderDistance(
  template: TemplateDocument,
  args: { section: string; area: RunningArea; distance: number },
): TemplateDocument {
  const key = args.area === 'header' ? 'headerDistance' : 'footerDistance';
  return updatePageSetup(template, { section: args.section, set: { [key]: args.distance } });
}

/**
 * Links a section's headers and footers to the section before (its own variants then stand in for
 * those of the section before; linking removes them), or unlinks them so that it has only its own.
 * The first section has no section before.
 */
export function setLinkToPrevious(
  template: TemplateDocument,
  args: { section: string; link: boolean },
): TemplateDocument {
  const index = sectionIndex(template, args.section);
  if (index === 0) throw new CommandError('command.invalid_value', { section: args.section });
  return checked(
    updateAt(template, ['sections', index], (part) => {
      const { linkToPrevious: _link, header: _h, footer: _f, ...rest } = part as Section;
      const own = part as Section;
      return args.link
        ? rest
        : {
            ...rest,
            ...(own.header && { header: own.header }),
            ...(own.footer && { footer: own.footer }),
            linkToPrevious: false,
          };
    }),
  );
}

/**
 * How a section numbers its pages: `numbering` `section` (or `record`) starts again at
 * `firstNumber`; leaving both out continues the document's count.
 */
export function setPageNumbering(
  template: TemplateDocument,
  args: { section: string; numbering?: NumberScope; firstNumber?: number },
): TemplateDocument {
  const index = sectionIndex(template, args.section);
  return checked(
    updateAt(template, ['sections', index], (part) => {
      const { numbering: _n, firstNumber: _f, ...rest } = part as Section;
      return {
        ...rest,
        ...(args.numbering !== undefined && { numbering: args.numbering }),
        ...(args.firstNumber !== undefined && { firstNumber: args.firstNumber }),
      };
    }),
  );
}

/** Numbers beside the section's body lines, or none with `undefined` (adr/0181). */
export function setLineNumbers(
  template: TemplateDocument,
  args: { section: string; lineNumbers?: LineNumbers },
): TemplateDocument {
  const index = sectionIndex(template, args.section);
  return checked(
    updateAt(template, ['sections', index], (part) => {
      const { lineNumbers: _l, ...rest } = part as Section;
      return { ...rest, ...(args.lineNumbers && { lineNumbers: args.lineNumbers }) };
    }),
  );
}

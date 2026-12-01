// Sections and the finished template. IDs left empty are numbered in document order, so the same
// code always builds the same template.
import type { PageloomError } from '../errors/catalog';
import { lintTemplate } from '../lint/linter';
import type { Block, PageSetup, Section, TemplateDocument } from '../model/types';
import { validateTemplate } from '../model/validate';
import { canonicalTemplate } from '../serialize/canonical';

export class BuilderError extends Error {
  override readonly name = 'BuilderError';

  constructor(readonly errors: PageloomError[]) {
    const first = errors[0];
    super(`The built template is not valid: ${first?.message} (${first?.path})`);
  }
}

export type SectionOptions = Omit<Section, 'id' | 'body' | 'page'> & {
  id?: string;
  /** Over an A4 portrait page with 2 cm margins. */
  page?: Partial<PageSetup>;
};

export function section(body: Block[], options: SectionOptions = {}): Section {
  const { id = '', page, ...rest } = options;
  const margins = { top: 56.69, right: 56.69, bottom: 56.69, left: 56.69 };
  return { id, page: { size: 'A4', margins, ...page }, ...rest, body };
}

/** Properties holding free JSON, in which nothing is a block. */
const FREE_JSON = new Set(['meta', 'sampleData', 'dataSchema', 'props']);
/** Maps whose keys are chosen by the author. */
const NAMED_MAPS = new Set(['styles', 'components']);

type Obj = Record<string, unknown>;

/** Copies the template, giving every block with an empty ID the ID returned by `next`. */
function copy(value: unknown, next: (id: unknown) => unknown, named = false): unknown {
  if (Array.isArray(value)) return value.map((item) => copy(item, next));
  if (typeof value !== 'object' || value === null) return value;
  const object = value as Obj;
  // The ID is taken first, so that a block is numbered before the blocks inside it.
  const id = !named && typeof object.t === 'string' ? next(object.id) : undefined;
  return Object.fromEntries(
    Object.entries(object).map(([key, child]) => {
      if (id !== undefined && key === 'id') return [key, id];
      if (!named && (FREE_JSON.has(key) || key.startsWith('x-'))) return [key, child];
      return [key, copy(child, next, !named && NAMED_MAPS.has(key))];
    }),
  );
}

function assignIds(document: TemplateDocument): TemplateDocument {
  const taken = new Set<unknown>(document.sections.map((s) => s.id));
  copy(document, (id) => {
    taken.add(id);
    return id;
  });

  const counter = (prefix: string) => {
    let n = 0;
    return () => {
      do n += 1;
      while (taken.has(`${prefix}${n}`));
      return `${prefix}${n}`;
    };
  };
  const nextSection = counter('s');
  const nextBlock = counter('b');
  const sections = document.sections.map((s) => ({ ...s, id: s.id || nextSection() }));
  return copy({ ...document, sections }, (id) => id || nextBlock()) as TemplateDocument;
}

export type TemplateOptions = Omit<TemplateDocument, 'formatVersion' | 'sections'>;

/**
 * The finished template, in canonical form. Throws a `BuilderError` if it fails validation or the
 * linter reports an error.
 */
export function template(sections: Section[], options: TemplateOptions = {}): TemplateDocument {
  const built = assignIds({ formatVersion: 2, sections, ...options });
  const result = validateTemplate(built);
  if (!result.ok) throw new BuilderError(result.errors);
  const errors = lintTemplate(result.template).filter((issue) => issue.severity === 'error');
  if (errors.length > 0) throw new BuilderError(errors);
  return canonicalTemplate(result.template);
}

// Formatting commands for the rich text editor (docs/specs/rich-text-editor.md, milestone E2): marks on a
// range, paragraph settings, named styles and the fonts a template lists. Each is pure: it returns a new
// template and leaves its input as it was.
import type {
  Block,
  FontRef,
  Marks,
  ParagraphFormat,
  Run,
  Style,
  TemplateDocument,
} from '../model/types';
import { validateTemplate } from '../model/validate';
import { CommandError } from './error';
import { findText, type MarksPatch, setRunMarks, type TextTarget } from './inline';
import { findBlock, getAt, survey, updateAt } from './locate';
import { splitRuns } from './text';

const valid = (template: TemplateDocument): TemplateDocument => {
  const result = validateTemplate(template);
  if (!result.ok) throw new CommandError('command.invalid_value', { errors: result.errors });
  return template;
};

const marked = (run: Run): run is Extract<Run, { r: 'text' | 'field' }> =>
  run.r === 'text' || run.r === 'field';

/**
 * The marks every text and field run between two offsets shares, with the same value. A mark that
 * differs, or that some runs lack, is left out: the toolbar shows it as mixed or off.
 */
export function rangeMarks(runs: readonly Run[], from: number, to: number): Marks {
  const [head] = splitRuns(runs, to);
  const [, middle] = splitRuns(head, from);
  const all = middle.filter(marked).filter((run) => run.r !== 'text' || run.text.length > 0);
  const [first, ...rest] = all;
  if (!first) return {};
  const shared: Record<string, unknown> = { ...first.marks };
  for (const run of rest) {
    for (const key of Object.keys(shared)) {
      const own = (run.marks as Record<string, unknown> | undefined)?.[key];
      if (JSON.stringify(own) !== JSON.stringify(shared[key])) delete shared[key];
    }
  }
  return shared as Marks;
}

export type ToggleMarkArgs = {
  target: TextTarget;
  from: number;
  to: number;
  mark: 'bold' | 'italic' | 'underline' | 'strike';
};

/** Turns a mark off where all the range has it, else on for all of it (word processors do the same). */
export function toggleMark(template: TemplateDocument, args: ToggleMarkArgs): TemplateDocument {
  const { target, from, to, mark } = args;
  const on = rangeMarks(findText(template, target).runs, from, to)[mark] === true;
  return setRunMarks(template, { target, from, to, marks: { [mark]: on ? null : true } });
}

/** Marks clear formatting keeps: they say what the text is, not how it looks. */
const KEPT: readonly (keyof Marks)[] = ['link', 'lang'];

export type ClearFormattingArgs = { target: TextTarget; from: number; to: number };

/** Removes the marks that change how text looks, leaving links and languages. */
export function clearFormatting(
  template: TemplateDocument,
  args: ClearFormattingArgs,
): TemplateDocument {
  const { target, from, to } = args;
  const [head] = splitRuns(findText(template, target).runs, to);
  const [, middle] = splitRuns(head, from);
  const keys = new Set<string>();
  for (const run of middle.filter(marked)) {
    for (const key of Object.keys(run.marks ?? {})) {
      if (!KEPT.includes(key as keyof Marks)) keys.add(key);
    }
  }
  if (keys.size === 0) return template;
  const marks = Object.fromEntries([...keys].map((key) => [key, null])) as MarksPatch;
  return setRunMarks(template, { target, from, to, marks });
}

type TextBlock = Extract<Block, { t: 'paragraph' | 'heading' }>;

function textBlock(template: TemplateDocument, id: string) {
  const { trail } = findBlock(survey(template), id);
  const block = getAt(template, trail) as Block;
  if (block.t !== 'paragraph' && block.t !== 'heading') {
    throw new CommandError('command.invalid_position', { id });
  }
  return { trail, block: block as TextBlock };
}

/** `null` removes a setting, so that the style's or the default applies. */
export type ParagraphPatch = { [K in keyof ParagraphFormat]?: ParagraphFormat[K] | null };

export type SetParagraphFormatArgs = { ids: readonly string[]; set: ParagraphPatch };

/** Alignment, line spacing, space before and after, indents and direction of paragraphs and headings. */
export function setParagraphFormat(
  template: TemplateDocument,
  args: SetParagraphFormatArgs,
): TemplateDocument {
  let next = template;
  for (const id of args.ids) {
    const { trail, block } = textBlock(next, id);
    const format: Record<string, unknown> = { ...block.paragraph };
    for (const [key, value] of Object.entries(args.set)) {
      if (value === undefined) continue;
      if (value === null) delete format[key];
      else format[key] = value;
    }
    next = updateAt(next, trail, (old) => {
      const { paragraph: _, ...rest } = old as TextBlock;
      return Object.keys(format).length > 0 ? { ...rest, paragraph: format } : rest;
    });
  }
  return next === template ? template : valid(next);
}

/** The styles of the style menu, in its order; a template gets one the first time it is used. */
export const TEXT_STYLES = [
  'Normal',
  'Title',
  'Subtitle',
  'Heading 1',
  'Heading 2',
  'Heading 3',
  'Heading 4',
  'Heading 5',
  'Heading 6',
  'Quote',
] as const;
export type TextStyleName = (typeof TEXT_STYLES)[number];

/** What a menu style looks like in a template that does not define it yet. Sizes in points. */
export const DEFAULT_STYLES: Readonly<Record<Exclude<TextStyleName, 'Normal'>, Style>> = {
  Title: { size: 26, spaceAfter: 6 },
  Subtitle: { size: 15, color: '#595959', spaceAfter: 12 },
  'Heading 1': { size: 20, bold: true, spaceBefore: 16, spaceAfter: 6 },
  'Heading 2': { size: 16, bold: true, spaceBefore: 14, spaceAfter: 4 },
  'Heading 3': { size: 14, bold: true, spaceBefore: 12, spaceAfter: 4 },
  'Heading 4': { size: 12, bold: true, spaceBefore: 10, spaceAfter: 4 },
  'Heading 5': { size: 11, bold: true, spaceBefore: 10, spaceAfter: 2 },
  'Heading 6': { size: 11, italic: true, spaceBefore: 10, spaceAfter: 2 },
  Quote: { italic: true, color: '#595959', indent: { start: 24, end: 24 }, spaceAfter: 8 },
};

/** The menu style a block shows: its named style, or its heading level, else Normal. */
export function textStyleOf(block: Block): string {
  if (block.style) return block.style;
  if (block.t === 'heading') return `Heading ${block.level ?? 1}`;
  return 'Normal';
}

export type SetTextStyleArgs = {
  ids: readonly string[];
  /** A menu style or any style the template defines. */
  style: string;
};

/**
 * Applies a named style to paragraphs and headings. Headings 1 to 6 make the block a heading of that
 * level (for the outline and tags); the others make it a paragraph. Normal removes the named style,
 * unless the template defines one called Normal.
 */
export function setTextStyle(template: TemplateDocument, args: SetTextStyleArgs): TemplateDocument {
  const { style } = args;
  const defined = Object.hasOwn(template.styles ?? {}, style);
  const builtIn = (TEXT_STYLES as readonly string[]).includes(style);
  if (!defined && !builtIn) throw new CommandError('command.unknown_target', { style });
  let next = template;
  if (!defined && style !== 'Normal') {
    next = {
      ...next,
      styles: { ...next.styles, [style]: DEFAULT_STYLES[style as keyof typeof DEFAULT_STYLES] },
    };
  }
  const level = /^Heading ([1-6])$/.exec(style)?.[1];
  for (const id of args.ids) {
    const { trail } = textBlock(next, id);
    next = updateAt(next, trail, (old) => {
      const { level: _l, style: _s, t: _t, ...rest } = old as TextBlock & { level?: number };
      const named = style === 'Normal' && !defined ? {} : { style };
      return level
        ? { ...rest, t: 'heading', level: Number(level), ...named }
        : { ...rest, t: 'paragraph', ...named };
    });
  }
  return valid(next);
}

/** Marks a style holds: the rest of a style is paragraph settings. */
const MARK_KEYS: readonly (keyof Marks)[] = [
  'bold',
  'italic',
  'underline',
  'strike',
  'font',
  'size',
  'color',
  'highlight',
  'letterSpacing',
];

export type UpdateStyleToMatchArgs = { id: string };

/**
 * "Update style to match": the block's named style takes the marks all its text shares and its direct
 * paragraph settings, which the block then no longer needs. Other blocks with the style change too.
 */
export function updateStyleToMatch(
  template: TemplateDocument,
  args: UpdateStyleToMatchArgs,
): TemplateDocument {
  const { trail, block } = textBlock(template, args.id);
  const name = textStyleOf(block);
  if (name === 'Normal' && !Object.hasOwn(template.styles ?? {}, 'Normal')) {
    throw new CommandError('command.invalid_position', { id: args.id, style: name });
  }
  const runs = block.runs;
  const length = runs.reduce((n, run) => n + (run.r === 'text' ? run.text.length : 1), 0);
  const shared = rangeMarks(runs, 0, length);
  const marks = Object.fromEntries(
    Object.entries(shared).filter(([key]) => MARK_KEYS.includes(key as keyof Marks)),
  );
  const base = template.styles?.[name] ?? DEFAULT_STYLES[name as keyof typeof DEFAULT_STYLES] ?? {};
  const style: Style = { ...base, ...marks, ...block.paragraph };
  let next: TemplateDocument = { ...template, styles: { ...template.styles, [name]: style } };
  next = updateAt(next, trail, (old) => {
    const { paragraph: _, ...rest } = old as TextBlock;
    return { ...rest, style: name };
  });
  const patch = Object.fromEntries(Object.keys(marks).map((key) => [key, null])) as MarksPatch;
  if (Object.keys(patch).length > 0 && length > 0) {
    next = setRunMarks(next, { target: { block: args.id }, from: 0, to: length, marks: patch });
  }
  return valid(next);
}

export type AddFontArgs = { font: FontRef };

/**
 * Lists a font in the template so that marks and styles can name it by its ID. A family already
 * listed is kept as it is.
 */
export function addFont(template: TemplateDocument, args: AddFontArgs): TemplateDocument {
  const { font } = args;
  const fonts = template.fonts ?? [];
  if (fonts.some((own) => own.family === font.family)) return template;
  if (fonts.some((own) => own.id === font.id)) {
    throw new CommandError('command.duplicate_id', { id: font.id });
  }
  return valid({ ...template, fonts: [...fonts, font] });
}

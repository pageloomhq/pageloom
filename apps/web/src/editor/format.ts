// Formatting in the editor (docs/specs/rich-text-editor.md, milestone E2): the toolbar's and shortcuts'
// actions on the text selection, or on the selected block when no text is selected. Each is one command
// from @pageloom/core, so one undo step.

import {
  addFont,
  type Block,
  clearFormatting,
  type FontRef,
  indentList,
  type ListStyle,
  type Marks,
  type MarksPatch,
  type ParagraphPatch,
  rangeMarks,
  setParagraphFormat,
  setRunMarks,
  setTextStyle,
  splitRuns,
  type TemplateDocument,
  textStyleOf,
  toggleList,
  toggleMark,
  updateStyleToMatch,
  walkTemplate,
} from '@pageloom/core';
import { t } from '../i18n';
import { announce } from './a11y';
import { useEditor } from './store';
import { styleName } from './style-name';
import { cellRange, rangeBlocks } from './tables';
import { TEXT_TYPES } from './text-view';
import { collapsed, ordered, runsOf, textIndex, typingMarks } from './typing';

export { styleName };

/** A stretch of one block's text, in model offsets. */
export interface Range {
  block: string;
  from: number;
  to: number;
}

const lengthOf = (template: TemplateDocument, id: string) =>
  (runsOf(template, id) ?? []).reduce((n, run) => n + (run.r === 'text' ? run.text.length : 1), 0);

function blockById(template: TemplateDocument, id: string): Block | undefined {
  let found: Block | undefined;
  walkTemplate(template, (node) => {
    if (!found && node.kind === 'Block' && node.value.id === id) found = node.value as Block;
  });
  return found;
}

/**
 * The text formatting applies to, block by block: the selected text, or with a caret nothing (marks go
 * to the next typed text), or all of a selected paragraph or heading.
 */
export function selectedRanges(template: TemplateDocument): Range[] {
  const { text, selection } = useEditor.getState();
  if (text) {
    if (collapsed(text)) return [];
    // A cell selection formats all the text of its cells.
    const range = cellRange(template, text);
    if (range) {
      return rangeBlocks(template, range).map((block) => ({
        block,
        from: 0,
        to: lengthOf(template, block),
      }));
    }
    const [from, to] = ordered(text);
    if (from.block === to.block) return [{ block: from.block, from: from.offset, to: to.offset }];
    const blocks = textIndex().blocks;
    const first = blocks.indexOf(from.block);
    const last = blocks.indexOf(to.block);
    return blocks.slice(first, last + 1).map((block) => ({
      block,
      from: block === from.block ? from.offset : 0,
      to: block === to.block ? to.offset : lengthOf(template, block),
    }));
  }
  const block = selection ? blockById(template, selection) : undefined;
  return block && TEXT_TYPES.has(block.t)
    ? [{ block: block.id, from: 0, to: lengthOf(template, block.id) }]
    : [];
}

/** The paragraphs and headings paragraph settings apply to: those the selection touches. */
export function selectedBlocks(template: TemplateDocument): string[] {
  const { text } = useEditor.getState();
  if (text) {
    const range = cellRange(template, text);
    if (range) return rangeBlocks(template, range);
    const [from, to] = ordered(text);
    const blocks = textIndex().blocks;
    const first = blocks.indexOf(from.block);
    const last = blocks.indexOf(to.block);
    if (first < 0 || last < 0) return [from.block];
    return blocks.slice(first, last + 1);
  }
  return selectedRanges(template).map((range) => range.block);
}

/** What the toolbar shows: the marks all the selection shares, or those typing would take. */
export function currentMarks(template: TemplateDocument): Marks {
  const { text } = useEditor.getState();
  if (text && collapsed(text)) return typingMarks(template, text.focus) ?? {};
  const ranges = selectedRanges(template).filter((range) => range.to > range.from);
  let shared: Record<string, unknown> | null = null;
  for (const range of ranges) {
    const own = rangeMarks(runsOf(template, range.block) ?? [], range.from, range.to) as Record<
      string,
      unknown
    >;
    if (!shared) shared = { ...own };
    else {
      for (const key of Object.keys(shared)) {
        if (JSON.stringify(own[key]) !== JSON.stringify(shared[key])) delete shared[key];
      }
    }
  }
  return (shared ?? {}) as Marks;
}

/** The font the menu shows: `null` when the selection has several (fonts.md, "Mixed selections"). */
export function currentFont(template: TemplateDocument): string | null | undefined {
  const { text } = useEditor.getState();
  if (text && collapsed(text)) return typingMarks(template, text.focus)?.font;
  const ids = new Set<string | undefined>();
  for (const range of selectedRanges(template)) {
    const [head] = splitRuns(runsOf(template, range.block) ?? [], range.to);
    const [, middle] = splitRuns(head, range.from);
    for (const run of middle) {
      if ((run.r === 'text' && run.text.length > 0) || run.r === 'field') ids.add(run.marks?.font);
    }
  }
  return ids.size > 1 ? null : [...ids][0];
}

/** The style menu's value: blank (`null`) when the blocks differ. */
export function currentStyle(template: TemplateDocument): string | null {
  const names = new Set(
    selectedBlocks(template).map((id) => {
      const block = blockById(template, id);
      return block ? textStyleOf(block) : 'Normal';
    }),
  );
  return names.size === 1 ? ([...names][0] as string) : null;
}

/** The paragraph settings all the selected blocks share. */
export function currentParagraph(template: TemplateDocument) {
  const formats = selectedBlocks(template).map(
    (id) =>
      (blockById(template, id) as { paragraph?: Record<string, unknown> } | undefined)?.paragraph ??
      {},
  );
  const [first, ...rest] = formats;
  if (!first) return {};
  return Object.fromEntries(
    Object.entries(first).filter(([key, value]) =>
      rest.every((other) => JSON.stringify(other[key]) === JSON.stringify(value)),
    ),
  );
}

/** With a caret only, a mark waits for the next typed text. */
function pend(patch: MarksPatch) {
  const { text, pending, setPending } = useEditor.getState();
  if (text) setPending({ ...pending, ...patch });
}

/** The size the size box shows: the marks', else the block's style's, else the default. */
export function currentSize(template: TemplateDocument): number | null {
  const marks = currentMarks(template);
  if (marks.size !== undefined) return marks.size;
  const sizes = new Set(
    selectedBlocks(template).map((id) => {
      const block = blockById(template, id);
      const style = block?.style ? template.styles?.[block.style] : undefined;
      return style?.size ?? DEFAULT_SIZE;
    }),
  );
  // A selection whose text has several sizes shows blank (fonts.md, "Mixed selections").
  const { text } = useEditor.getState();
  const mixed =
    text && !collapsed(text)
      ? selectedRanges(template).some((range) =>
          (runsOf(template, range.block) ?? []).some(
            (run) => (run.r === 'text' || run.r === 'field') && run.marks?.size !== undefined,
          ),
        )
      : false;
  return sizes.size === 1 && !mixed ? ([...sizes][0] as number) : null;
}

function onRanges(change: (template: TemplateDocument, range: Range) => TemplateDocument) {
  const { template, run, text } = useEditor.getState();
  if (!template) return;
  const ranges = selectedRanges(template).filter((range) => range.to > range.from);
  if (ranges.length === 0) return;
  run((t) => ranges.reduce(change, t));
  // The selection stays as it was: formatting does not move the caret.
  if (text) useEditor.getState().setText(text, false, true);
}

const MARK_NAMES = {
  bold: t('ed.format.bold', 'Bold'),
  italic: t('ed.format.italic', 'Italic'),
  underline: t('ed.format.underline', 'Underline'),
  strike: t('ed.format.strikethrough', 'Strikethrough'),
};

/** Says a mark's new state (spec section 11, live announcements). */
function announceMark(mark: keyof typeof MARK_NAMES) {
  const template = useEditor.getState().template;
  if (template)
    announce(
      currentMarks(template)[mark] === true
        ? t('ed.format.markOn', '{name} on', { name: MARK_NAMES[mark] })
        : t('ed.format.markOff', '{name} off', { name: MARK_NAMES[mark] }),
    );
}

export function toggle(mark: 'bold' | 'italic' | 'underline' | 'strike') {
  toggleMarkHere(mark);
  announceMark(mark);
}

function toggleMarkHere(mark: 'bold' | 'italic' | 'underline' | 'strike') {
  const { template, text } = useEditor.getState();
  if (!template) return;
  if (text && collapsed(text)) {
    pend({ [mark]: typingMarks(template, text.focus)?.[mark] === true ? null : true });
    return;
  }
  // Across blocks, on unless every block already has it, as one change.
  const ranges = selectedRanges(template).filter((range) => range.to > range.from);
  const on = currentMarks(template)[mark] === true;
  if (ranges.length > 1) {
    applyMarks({ [mark]: on ? null : true });
    return;
  }
  onRanges((t, range) => toggleMark(t, { target: { block: range.block }, ...range, mark }));
}

/** Sets or removes marks (font, size, colour, highlight, script…) on the selection, or for typing. */
export function applyMarks(marks: MarksPatch) {
  const { template, text } = useEditor.getState();
  if (!template) return;
  if (text && collapsed(text)) {
    pend(marks);
    return;
  }
  onRanges((t, range) =>
    setRunMarks(t, { target: { block: range.block }, from: range.from, to: range.to, marks }),
  );
}

/** Superscript and subscript: the same again turns it off. */
export function toggleScript(script: 'super' | 'sub') {
  const { template } = useEditor.getState();
  if (!template) return;
  applyMarks({ script: currentMarks(template).script === script ? null : script });
}

export function clearMarks() {
  const { template, text, setPending } = useEditor.getState();
  if (!template) return;
  if (text && collapsed(text)) {
    const own = typingMarks(template, text.focus) ?? {};
    setPending(
      Object.fromEntries(
        Object.keys(own)
          .filter((key) => key !== 'link' && key !== 'lang')
          .map((key) => [key, null]),
      ) as MarksPatch,
    );
    return;
  }
  onRanges((t, range) => clearFormatting(t, { target: { block: range.block }, ...range }));
}

function onBlocks(change: (template: TemplateDocument, ids: string[]) => TemplateDocument) {
  const { template, run, text } = useEditor.getState();
  if (!template) return;
  const ids = selectedBlocks(template);
  if (ids.length === 0) return;
  run((t) => change(t, ids));
  if (text) useEditor.getState().setText(text, false, true);
}

const ALIGN_NAMES: Record<string, string> = {
  start: t('ed.format.alignedStart', 'Aligned left'),
  center: t('ed.format.centred', 'Centred'),
  end: t('ed.format.alignedEnd', 'Aligned right'),
  justify: t('ed.format.justified', 'Justified'),
};

export const setParagraph = (set: ParagraphPatch) => {
  onBlocks((t, ids) => setParagraphFormat(t, { ids, set }));
  const align = (set as { align?: string }).align;
  if (align && ALIGN_NAMES[align]) announce(ALIGN_NAMES[align]);
};

export const applyStyle = (style: string) => {
  onBlocks((t, ids) => setTextStyle(t, { ids, style }));
  announce(styleName(style));
};

export function matchStyle() {
  const { template } = useEditor.getState();
  const [id] = template ? selectedBlocks(template) : [];
  if (id) onBlocks((t) => updateStyleToMatch(t, { id }));
}

/** The template's font ID for a family, or a new one; a family already listed keeps its own. */
export function fontRefFor(template: TemplateDocument, family: string, builtin: boolean): FontRef {
  const own = template.fonts?.find((font) => font.family === family);
  if (own) return own;
  const base =
    family
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'font';
  let id = base;
  for (let n = 2; template.fonts?.some((font) => font.id === id); n++) id = `${base}-${n}`;
  return { id, family, source: builtin ? 'builtin' : 'workspace' };
}

/** The family a font ID names, or the template's first font (the default). */
export function familyOf(template: TemplateDocument, id: string | undefined): string | undefined {
  const fonts = template.fonts ?? [];
  return (id ? fonts.find((font) => font.id === id) : fonts[0])?.family;
}

/** Applies a font family: listed in the template if new, then set as the `font` mark. */
export function applyFont(family: string, builtin: boolean) {
  const { template, text } = useEditor.getState();
  if (!template) return;
  const ref = fontRefFor(template, family, builtin);
  const isDefault = template.fonts?.[0]?.id === ref.id;
  const listed = template.fonts?.some((font) => font.id === ref.id) ?? false;
  if (text && collapsed(text)) {
    if (!listed) useEditor.getState().run((t) => addFont(t, { font: ref }));
    if (text) useEditor.getState().setText(text, false, true);
    pend({ font: isDefault ? null : ref.id });
    return;
  }
  const ranges = selectedRanges(template).filter((range) => range.to > range.from);
  if (ranges.length === 0) return;
  useEditor.getState().run((t) =>
    ranges.reduce(
      (next, range) =>
        setRunMarks(next, {
          target: { block: range.block },
          from: range.from,
          to: range.to,
          marks: { font: isDefault ? null : ref.id },
        }),
      listed ? t : addFont(t, { font: ref }),
    ),
  );
  if (text) useEditor.getState().setText(text, false, true);
}

/** Font sizes the size box takes (fonts.md, "Size control"). */
export const MIN_SIZE = 6;
export const MAX_SIZE = 96;
/** The size text has without a size mark or style: the engine's default. */
export const DEFAULT_SIZE = 11;
const STEPS = [6, 7, 8, 9, 10, 11, 12, 14, 18, 24, 30, 36, 48, 60, 72, 96];

/** The next size up or down, as word processors step. */
export function stepSize(size: number, direction: 1 | -1): number {
  const next = direction > 0 ? STEPS.find((s) => s > size) : STEPS.findLast((s) => s < size);
  return next ?? size;
}

export const clampSize = (size: number) =>
  Math.min(MAX_SIZE, Math.max(MIN_SIZE, Math.round(size * 2) / 2));

/**
 * Formatting shortcuts (spec section 5): Ctrl or Cmd with B, I, U; Shift+X strike; `.` and `,` super-
 * and subscript; Shift `.` and `,` size; `\` clears; Shift with L, E, R, J aligns; Alt+Shift (or
 * Ctrl+Alt) with 0 to 6 picks Normal or a heading. True if the key was one of them.
 */
export function formatShortcut(event: KeyboardEvent): boolean {
  const mod = event.ctrlKey || event.metaKey;
  const digit = /^Digit([0-6])$/.exec(event.code)?.[1];
  if (digit !== undefined && event.altKey && (event.shiftKey || mod)) {
    applyStyle(digit === '0' ? 'Normal' : `Heading ${digit}`);
    return true;
  }
  if (!mod || event.altKey) return false;
  const key = event.key.toLowerCase();
  const template = useEditor.getState().template;
  if (!template) return false;
  if (!event.shiftKey) {
    if (key === 'b') toggle('bold');
    else if (key === 'i') toggle('italic');
    else if (key === 'u') toggle('underline');
    else if (event.code === 'Period') toggleScript('super');
    else if (event.code === 'Comma') toggleScript('sub');
    else if (event.code === 'Backslash') clearMarks();
    else return false;
    return true;
  }
  const aligns: Record<string, ParagraphPatch['align'] | null> = {
    l: null,
    e: 'center',
    r: 'end',
    j: 'justify',
  };
  if (key in aligns) setParagraph({ align: aligns[key] ?? null });
  else if (key === 'x') toggle('strike');
  else if (event.code === 'Period' || event.code === 'Comma') {
    const size = currentSize(template) ?? DEFAULT_SIZE;
    applyMarks({ size: clampSize(stepSize(size, event.code === 'Period' ? 1 : -1)) });
  } else return false;
  return true;
}

const LIST_NAMES = {
  bullet: t('ed.format.bulletedList', 'Bulleted list'),
  number: t('ed.format.numberedList', 'Numbered list'),
  check: t('ed.format.checklist', 'Checklist'),
};

export const applyList = (kind: 'bullet' | 'number' | 'check') => {
  onBlocks((t, ids) => toggleList(t, { ids, kind }));
  const template = useEditor.getState().template;
  if (template)
    announce(
      currentList(template)?.kind === kind
        ? t('ed.format.markOn', '{name} on', { name: LIST_NAMES[kind] })
        : t('ed.format.markOff', '{name} off', { name: LIST_NAMES[kind] }),
    );
};

export const indent = (by: 1 | -1) => onBlocks((t, ids) => indentList(t, { ids, by }));

/** The list kind all the selected blocks share, if any. */
export function currentList(template: TemplateDocument): ListStyle | undefined {
  const lists = selectedBlocks(template).map(
    (id) =>
      (blockById(template, id) as { paragraph?: { list?: ListStyle } } | undefined)?.paragraph
        ?.list,
  );
  const [first] = lists;
  return first && lists.every((list) => list?.kind === first.kind) ? first : undefined;
}

/** Numbering starts again at `start` from the first selected item, or continues the list before. */
export function restartNumbering(start: number | null) {
  const { template } = useEditor.getState();
  if (!template) return;
  const [id] = selectedBlocks(template);
  const list = id
    ? (blockById(template, id) as { paragraph?: { list?: ListStyle } } | undefined)?.paragraph?.list
    : undefined;
  if (!id || !list) return;
  const { restart: _r, start: _s, ...rest } = list;
  const next: ListStyle = start === null ? rest : { ...rest, restart: true, start };
  const { run, text } = useEditor.getState();
  run((t) => setParagraphFormat(t, { ids: [id], set: { list: next } }));
  if (text) useEditor.getState().setText(text, false, true);
}

// Commands for typing in a paragraph or heading (docs/specs/rich-text-editor.md, section 4). Each is
// pure: it returns a new template and leaves its input as it was. Offsets are as in `text.ts`: UTF-16
// code units, with every run that is not text counting as one.
import type { Block, Marks, Run, TemplateDocument } from '../model/types';
import { checkValue } from './check';
import { CommandError } from './error';
import { findText, replaceRuns, type TextTarget } from './inline';
import { checkPlacement, findBlock, getAt, survey, updateAt } from './locate';
import { slotOf } from './position';
import { checkOffset, splitRuns, textLength } from './text';

/** Typed text may hold tabs but no other control characters: a new line is a new paragraph or a `break`. */
export function isControl(code: number): boolean {
  return (code < 0x20 && code !== 0x09) || code === 0x7f || code === 0x2028 || code === 0x2029;
}
const hasControl = (text: string) => {
  for (let i = 0; i < text.length; i += 1) if (isControl(text.charCodeAt(i))) return true;
  return false;
};

/** Without empty text runs, which say nothing. */
const tidy = (runs: Run[]) => runs.filter((run) => run.r !== 'text' || run.text.length > 0);

/** The marks typed text takes at an offset: those of the text before it, else of the text after. */
export function marksAt(runs: readonly Run[], offset: number): Marks | undefined {
  const [before, after] = splitRuns(runs, offset);
  const near =
    [...before].reverse().find((run) => run.r === 'text' || run.r === 'field') ??
    after.find((run) => run.r === 'text' || run.r === 'field');
  return near && (near.r === 'text' || near.r === 'field') ? near.marks : undefined;
}

export type InsertTextArgs = {
  target: TextTarget;
  at: number;
  text: string;
  /** Default: the marks of the text the new text follows. `null` for none. */
  marks?: Marks | null;
};

/** Inserts text at an offset. */
export function insertText(template: TemplateDocument, args: InsertTextArgs): TemplateDocument {
  const { target, at, text } = args;
  if (text.length === 0) return template;
  if (hasControl(text)) throw new CommandError('command.invalid_value', { text: true });
  const found = findText(template, target);
  const marks = args.marks === undefined ? marksAt(found.runs, at) : (args.marks ?? undefined);
  const run: Run = { r: 'text', text, ...(marks && { marks }) };
  checkValue('Run', run);
  const [before, after] = splitRuns(found.runs, at);
  return replaceRuns(template, found, tidy([...before, run, ...after]));
}

export type DeleteTextArgs = { target: TextTarget; from: number; to: number };

/** Deletes the text and runs between two offsets. */
export function deleteText(template: TemplateDocument, args: DeleteTextArgs): TemplateDocument {
  const { target, from, to } = args;
  if (from > to) throw new CommandError('command.invalid_range', { from, to });
  const found = findText(template, target);
  const [head, tail] = splitRuns(found.runs, to);
  const [before] = splitRuns(head, from);
  if (from === to) return template;
  return replaceRuns(template, found, tidy([...before, ...tail]));
}

type TextBlock = Extract<Block, { t: 'paragraph' | 'heading' }>;

function textBlock(template: TemplateDocument, id: string) {
  const found = survey(template);
  const location = findBlock(found, id);
  const block = getAt(template, location.trail) as Block;
  if (block.t !== 'paragraph' && block.t !== 'heading') {
    throw new CommandError('command.invalid_position', { id });
  }
  const slot = slotOf(location.trail);
  // On a canvas a block stands alone: Enter there is a line break, not a new block.
  if (slot.canvas) throw new CommandError('command.invalid_position', { id, canvas: true });
  return { found, location, block: block as TextBlock, slot };
}

export type SplitBlockArgs = {
  /** A paragraph or heading in a list of blocks. */
  id: string;
  at: number;
  /** The ID of the block that takes the text after the offset. */
  newId: string;
};

/**
 * Splits a paragraph or heading in two at an offset, as Enter does. The new block keeps the settings
 * of the first, except that Enter at the end of a heading starts a paragraph of normal text.
 */
export function splitBlock(template: TemplateDocument, args: SplitBlockArgs): TemplateDocument {
  const { block, found, location, slot } = textBlock(template, args.id);
  checkOffset(block.runs, args.at);
  const [before, after] = splitRuns(block.runs, args.at);
  const { id: _, runs: __, bookmark: ___, caption: ____, ...settings } = block;
  const atEnd = args.at === textLength(block.runs);
  const second: Block =
    block.t === 'heading' && atEnd
      ? { id: args.newId, t: 'paragraph', runs: [] }
      : ({ ...settings, id: args.newId, runs: tidy(after) } as Block);
  checkValue('Block', second);
  checkPlacement(found, second, location.depth);
  const first = { ...block, runs: tidy(before) };
  return updateAt(template, slot.list, (list) => {
    const copy = [...(list as Block[])];
    copy.splice(slot.index, 1, first as Block, second);
    return copy;
  });
}

export type JoinBlocksArgs = {
  /** The block the text joins. */
  first: string;
  /** The block right after it in the same list, whose text moves to the end of `first`. */
  second: string;
};

/** Joins two neighbouring paragraphs or headings, as Backspace at the start of the second does. */
export function joinBlocks(template: TemplateDocument, args: JoinBlocksArgs): TemplateDocument {
  const one = textBlock(template, args.first);
  const two = textBlock(template, args.second);
  const sameList =
    one.slot.list.length === two.slot.list.length &&
    one.slot.list.every((key, i) => key === two.slot.list[i]) &&
    two.slot.index === one.slot.index + 1;
  if (!sameList)
    throw new CommandError('command.invalid_position', { ids: [args.first, args.second] });
  const joined = { ...one.block, runs: tidy([...one.block.runs, ...two.block.runs]) } as Block;
  const merged = updateAt(template, [...one.location.trail], () => joined);
  return updateAt(merged, one.slot.list, (list) =>
    (list as Block[]).filter((_, i) => i !== two.slot.index),
  );
}

export type InsertBreakArgs = { target: TextTarget; at: number };

/** Inserts a line break that ends the line but not the paragraph, as Shift+Enter does. */
export function insertBreak(template: TemplateDocument, args: InsertBreakArgs): TemplateDocument {
  const found = findText(template, args.target);
  const [before, after] = splitRuns(found.runs, args.at);
  return replaceRuns(template, found, tidy([...before, { r: 'break' }, ...after]));
}

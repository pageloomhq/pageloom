// The text editing controller (docs/specs/rich-text-editor.md, milestone E1): turns keys and input events
// into pure commands from @pageloom/core and moves the caret. Positions in the store are model offsets
// (UTF-16, a field counting as one); the text index works in display offsets, so they are mapped here.
import {
  type Block,
  deleteText,
  indentList,
  insertBlock,
  insertBreak,
  insertText,
  isControl,
  joinBlocks,
  type Marks,
  marksAt,
  type Run,
  removeBlock,
  setRunMarks,
  setTextStyle,
  splitBlock,
  splitRuns,
  type TemplateDocument,
  toggleList,
} from '@pageloom/core';
import { measureStage } from '../rum/rum';
import { newId } from './catalog';
import { type Pos, type TextSelection, useEditor } from './store';
import { cellAt, cellRange, clearCellRange, rangeBlocks, tabInTable } from './tables';
import { blockById } from './template-index';
import {
  caretBox,
  EMPTY_INDEX,
  hitText,
  lineAt,
  nearestText,
  readsRightToLeft,
  type TextIndex,
  verticalMove,
  visualStep,
} from './text-index';
import { segments, shownText, toDisplay, toModel } from './text-view';

let current: TextIndex = EMPTY_INDEX;
const indexListeners = new Set<() => void>();
export const setTextIndex = (index: TextIndex) => {
  if (index === current) return;
  current = index;
  // Set while the pages render: listeners run after, not during, that render.
  queueMicrotask(() => {
    for (const listener of indexListeners) listener();
  });
};
/** Called whenever a new layout's text index arrives: things placed at the caret move with it. */
export function subscribeIndex(listener: () => void) {
  indexListeners.add(listener);
  return () => {
    indexListeners.delete(listener);
  };
}
export const textIndex = () => current;

/** When each edit not on the page yet was made, for the page-drawn measure. */
let pendingEdits: number[] = [];

/**
 * Optimistic echo (spec section 2): text typed since the last page drawn, shown at the caret in the
 * overlay until the engine's page arrives, so typing is on screen within a frame.
 */
export interface Echo {
  block: string;
  /** Display offset where the typed text starts, in the page on screen. */
  display: number;
  text: string;
}
let echo: Echo | null = null;
const echoListeners = new Set<() => void>();
export const getEcho = () => echo;
export function subscribeEcho(listener: () => void) {
  echoListeners.add(listener);
  return () => echoListeners.delete(listener);
}
function setEcho(next: Echo | null) {
  echo = next;
  for (const listener of echoListeners) listener();
}
/**
 * The text an input method is composing (spec section 5), shown at the caret with an underline until
 * it is committed as one command. Unlike the echo, a new page does not clear it.
 */
export interface Composition {
  block: string;
  /** Display offset where the composed text goes. */
  display: number;
  text: string;
}
let composition: Composition | null = null;
const compositionListeners = new Set<() => void>();
export const getComposition = () => composition;
export function subscribeComposition(listener: () => void) {
  compositionListeners.add(listener);
  return () => compositionListeners.delete(listener);
}
export function setComposition(next: Composition | null) {
  composition = next;
  for (const listener of compositionListeners) listener();
}

/** The text on screen changed another way: the echo goes. */
export const clearEcho = () => {
  if (echo) setEcho(null);
};

/** Characters echoed since the editor opened: a layout is asked for with what was typed by then. */
let typed = 0;

/** What a layout was asked for with, to know what its pages show once they arrive. */
export interface Asked {
  typed: number;
  at: number;
}
export const askedNow = (): Asked => ({ typed, at: performance.now() });

/**
 * A page of the engine's has arrived: its real text replaces the echo, except what was typed after
 * its layout was asked for.
 */
export function pageArrived(asked: Asked) {
  if (echo) {
    const keep = Math.min(echo.text.length, typed - asked.typed);
    const gone = echo.text.length - keep;
    if (keep <= 0) setEcho(null);
    else if (gone > 0)
      setEcho({ ...echo, display: echo.display + gone, text: echo.text.slice(gone) });
  }
  const now = performance.now();
  pendingEdits = pendingEdits.filter((at) => {
    if (at > asked.at) return true;
    performance.mark('pageloom:editor.page', { detail: { ms: now - at } });
    return false;
  });
}

export function blockOf(template: TemplateDocument, id: string): Block | undefined {
  return blockById(template, id);
}

const listOf = (block: Block | undefined) =>
  (block as { paragraph?: { list?: { level: number } } } | undefined)?.paragraph?.list;

export function runsOf(template: TemplateDocument, id: string): Run[] | undefined {
  return (blockById(template, id) as { runs?: Run[] } | undefined)?.runs;
}

/** The model as one string, a run that is not text standing as one character: for grapheme steps. */
const modelText = (runs: readonly Run[]) =>
  runs.map((run) => (run.r === 'text' ? run.text : '\uFFFC')).join('');

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const words = new Intl.Segmenter(undefined, { granularity: 'word' });

/** The next grapheme or word boundary in a direction, or null at the block's edge. */
export function step(
  runs: readonly Run[],
  offset: number,
  direction: -1 | 1,
  word = false,
): number | null {
  const text = modelText(runs);
  if (direction < 0 && offset <= 0) return null;
  if (direction > 0 && offset >= text.length) return null;
  if (!word) {
    const stops = [...graphemes.segment(text)].map((s) => s.index).concat(text.length);
    return direction > 0
      ? (stops.find((s) => s > offset) ?? text.length)
      : (stops.findLast((s) => s < offset) ?? 0);
  }
  const parts = [...words.segment(text)].filter((s) => s.isWordLike);
  if (direction > 0) {
    const next = parts.find((s) => s.index + s.segment.length > offset);
    return next ? next.index + next.segment.length : text.length;
  }
  const previous = parts.findLast((s) => s.index < offset);
  return previous ? previous.index : 0;
}

export const displayOf = (template: TemplateDocument, pos: Pos) => {
  const segs = segments(runsOf(template, pos.block) ?? []);
  return segs ? toDisplay(segs, pos.offset) : pos.offset;
};

export const modelOf = (template: TemplateDocument, block: string, display: number): Pos => {
  const segs = segments(runsOf(template, block) ?? []);
  return { block, offset: segs ? toModel(segs, display) : display };
};

const order = (index: TextIndex, pos: Pos) => index.blocks.indexOf(pos.block);

/** The selection's ends in document order. */
export function ordered(selection: TextSelection, index: TextIndex = current): [Pos, Pos] {
  const { anchor, focus } = selection;
  const a = order(index, anchor);
  const f = order(index, focus);
  return a < f || (a === f && anchor.offset <= focus.offset) ? [anchor, focus] : [focus, anchor];
}

export const collapsed = (selection: TextSelection) =>
  selection.anchor.block === selection.focus.block &&
  selection.anchor.offset === selection.focus.offset;

/** A change that removes the selected text, joining the blocks at its ends. */
function removeRange(from: Pos, to: Pos, index: TextIndex) {
  return (template: TemplateDocument): TemplateDocument => {
    if (from.block === to.block) {
      return deleteText(template, {
        target: { block: from.block },
        from: from.offset,
        to: to.offset,
      });
    }
    const first = index.blocks.indexOf(from.block);
    const last = index.blocks.indexOf(to.block);
    const between = index.blocks.slice(first + 1, last);
    let next = deleteText(template, {
      target: { block: from.block },
      from: from.offset,
      to: (runsOf(template, from.block) ?? []).reduce(
        (n, r) => n + (r.r === 'text' ? r.text.length : 1),
        0,
      ),
    });
    next = deleteText(next, { target: { block: to.block }, from: 0, to: to.offset });
    for (const id of between) next = removeBlock(next, { id });
    return joinBlocks(next, { first: from.block, second: to.block });
  };
}

/**
 * Applies a change and puts the caret where `caret` says, as one undo step, or as part of the last one
 * when `group` is the same (typing on in one block).
 */
function edit(
  change: (t: TemplateDocument) => TemplateDocument,
  caret: Pos | (() => Pos),
  group?: string,
) {
  pendingEdits.push(performance.now());
  if (useEditor.getState().run(change, group)) {
    const pos = typeof caret === 'function' ? caret() : caret;
    useEditor.getState().setText({ anchor: pos, focus: pos }, false, true);
  }
}

/** The marks typed text takes: the text's before the caret, with the pending marks over them. */
export function typingMarks(template: TemplateDocument, at: Pos): Marks | undefined {
  const pending = useEditor.getState().pending;
  const own = marksAt(runsOf(template, at.block) ?? [], at.offset);
  if (!pending) return own;
  const marks: Record<string, unknown> = { ...own };
  for (const [key, value] of Object.entries(pending)) {
    if (value === null) delete marks[key];
    else if (value !== undefined) marks[key] = value;
  }
  return Object.keys(marks).length > 0 ? (marks as Marks) : undefined;
}

type Edit = {
  change: (t: TemplateDocument) => TemplateDocument;
  caret: () => Pos;
  group?: string;
};

function withoutSelection(then: (template: TemplateDocument, at: Pos) => Edit) {
  const { text, template } = useEditor.getState();
  if (!text || !template) return;
  const range = cellRange(template, text);
  if (range) {
    // Typing over selected cells empties them and goes on in the first.
    clearCellRange(range);
    const after = useEditor.getState();
    if (after.text && after.template && collapsed(after.text)) {
      const next = then(after.template, after.text.focus);
      edit(next.change, next.caret);
    }
    return;
  }
  const [from, to] = ordered(text);
  const removal = collapsed(text) ? (t: TemplateDocument) => t : removeRange(from, to, current);
  const next = then(template, from);
  edit((t) => next.change(removal(t)), next.caret, collapsed(text) ? next.group : undefined);
}

export function typeText(value: string) {
  const lines = value.replace(/\r\n?/g, '\n').split('\n');
  const state = useEditor.getState();
  if (state.template && state.text && collapsed(state.text) && lines.length === 1) {
    const display = displayOf(state.template, state.text.focus);
    const keep =
      echo && echo.block === state.text.focus.block && echo.display + echo.text.length === display;
    setEcho(
      keep && echo
        ? { ...echo, text: echo.text + value }
        : { block: state.text.focus.block, display, text: value },
    );
    typed += value.length;
    const asked = performance.now();
    // The echo is on screen at the next frame.
    requestAnimationFrame(() => measureStage('editor.keystroke', performance.now() - asked));
  } else clearEcho();
  // Pasted lines become paragraphs; a canvas item keeps them as line breaks.
  withoutSelection((template, at) => {
    let caret = at;
    const ids: string[] = [];
    const pending = useEditor.getState().pending;
    const marks = pending ? (typingMarks(template, at) ?? null) : undefined;
    const change = (t: TemplateDocument) => {
      let next = t;
      lines.forEach((line, i) => {
        if (i > 0) {
          try {
            const id = newId(next);
            next = splitBlock(next, { id: caret.block, at: caret.offset, newId: id });
            ids.push(id);
            caret = { block: id, offset: 0 };
          } catch {
            next = insertBreak(next, { target: { block: caret.block }, at: caret.offset });
            caret = { block: caret.block, offset: caret.offset + 1 };
          }
        }
        const clean = [...line].filter((c) => !isControl(c.charCodeAt(0))).join('');
        if (clean) {
          next = insertText(next, {
            target: { block: caret.block },
            at: caret.offset,
            text: clean,
            ...(marks !== undefined && { marks }),
          });
          caret = { block: caret.block, offset: caret.offset + clean.length };
        }
      });
      return next;
    };
    // The caret is only known once the change has run; `edit` reads it afterwards.
    return {
      change: (t) => {
        caret = at;
        return change(t);
      },
      caret: () => caret,
      ...(lines.length === 1 && { group: `type:${at.block}` }),
    };
  });
}

export function enter(lineBreak = false) {
  clearEcho();
  const state = useEditor.getState();
  // In a table cell, Enter is a line break (tables-lists.md), except in a list item.
  if (state.template && state.text && cellAt(state.template, state.text.focus.block)) {
    if (!listOf(blockOf(state.template, state.text.focus.block))) lineBreak = true;
  }
  if (!lineBreak && state.template && state.text && collapsed(state.text)) {
    // Enter in an empty list item steps out one level, and out of the list from the first.
    const at = state.text.focus;
    const block = blockOf(state.template, at.block);
    if (listOf(block) && (runsOf(state.template, at.block) ?? []).length === 0) {
      edit((t) => indentList(t, { ids: [at.block], by: -1 }), at);
      return;
    }
  }
  withoutSelection((template, at) => {
    const id = newId(template);
    if (!lineBreak) {
      return {
        change: (t) => {
          try {
            return splitBlock(t, { id: at.block, at: at.offset, newId: id });
          } catch {
            // On a canvas item, Enter is a line break.
            return insertBreak(t, { target: { block: at.block }, at: at.offset });
          }
        },
        caret: () => {
          const now = useEditor.getState().template;
          return now && runsOf(now, id)
            ? { block: id, offset: 0 }
            : { block: at.block, offset: at.offset + 1 };
        },
      };
    }
    return {
      change: (t) => insertBreak(t, { target: { block: at.block }, at: at.offset }),
      caret: () => ({ block: at.block, offset: at.offset + 1 }),
    };
  });
}

/** Backspace (-1) or Delete (1), by grapheme or by word. */
export function erase(direction: -1 | 1, word = false) {
  clearEcho();
  const { text, template } = useEditor.getState();
  if (!text || !template) return;
  if (!collapsed(text)) {
    const range = cellRange(template, text);
    if (range) {
      clearCellRange(range);
      return;
    }
    const [from, to] = ordered(text);
    edit(removeRange(from, to, current), from);
    return;
  }
  const at = text.focus;
  const runs = runsOf(template, at.block) ?? [];
  if (direction < 0 && at.offset === 0) {
    // Backspace at the start of a list item or heading first removes the list level or the heading.
    const block = blockOf(template, at.block);
    if (listOf(block)) {
      edit((t) => indentList(t, { ids: [at.block], by: -1 }), at);
      return;
    }
    if (block?.t === 'heading') {
      edit((t) => setTextStyle(t, { ids: [at.block], style: 'Normal' }), at);
      return;
    }
  }
  const other = step(runs, at.offset, direction, word);
  if (other !== null) {
    const [from, to] = direction < 0 ? [other, at.offset] : [at.offset, other];
    edit(
      (t) => deleteText(t, { target: { block: at.block }, from, to }),
      { block: at.block, offset: from },
      `delete:${direction}:${at.block}`,
    );
    return;
  }
  // At the block's edge: join with the neighbouring block.
  const blocks = current.blocks;
  const i = blocks.indexOf(at.block);
  const neighbour = blocks[i + direction];
  if (!neighbour) return;
  // Text never joins across a table cell's edge.
  const here = cellAt(template, at.block);
  const there = cellAt(template, neighbour);
  const key = (place: typeof here) => (place ? `${place.table}:${place.row}:${place.col}` : '');
  if (key(here) !== key(there)) return;
  const [first, second] = direction < 0 ? [neighbour, at.block] : [at.block, neighbour];
  const length = modelText(runsOf(template, first) ?? []).length;
  edit((t) => joinBlocks(t, { first, second }), { block: first, offset: length });
}

/** Arrow keys, Home and End. `extend` keeps the anchor (Shift). */
export function move(
  key: 'left' | 'right' | 'up' | 'down' | 'home' | 'end',
  extend: boolean,
  word = false,
) {
  const state = useEditor.getState();
  const { text, template } = state;
  if (!text || !template) return;
  let focus: Pos | null = null;
  let keepGoal = false;
  if (!extend && !collapsed(text) && (key === 'left' || key === 'right')) {
    const [from, to] = ordered(text);
    focus = key === 'left' ? from : to;
  } else if (key === 'left' || key === 'right') {
    const visual = !word ? visualMove(template, text.focus, key === 'left' ? -1 : 1) : undefined;
    if (visual) {
      state.setText({ anchor: extend ? text.anchor : visual, focus: visual });
      return;
    }
    // Word moves, and leaving a line, go in reading order: left is backwards in left-to-right text.
    const display = displayOf(template, text.focus);
    const line = lineAt(current, text.focus.block, display);
    const flip = line && readsRightToLeft(line) ? -1 : 1;
    const direction = ((key === 'left' ? -1 : 1) * flip) as -1 | 1;
    const runs = runsOf(template, text.focus.block) ?? [];
    const next = step(runs, text.focus.offset, direction, word);
    if (next !== null) focus = { block: text.focus.block, offset: next };
    else {
      const neighbour = current.blocks[current.blocks.indexOf(text.focus.block) + direction];
      if (neighbour) {
        const length = modelText(runsOf(template, neighbour) ?? []).length;
        focus = { block: neighbour, offset: direction < 0 ? length : 0 };
      }
    }
  } else if (key === 'up' || key === 'down') {
    const display = displayOf(template, text.focus);
    const box = caretBox(current, text.focus.block, display);
    const goal = state.goalX ?? box?.x ?? 0;
    const target = verticalMove(current, text.focus.block, display, key === 'up' ? -1 : 1, goal);
    if (target) focus = modelOf(template, target.block, target.offset);
    else {
      // Past the first or last line: to the start or end of the text.
      const runs = runsOf(template, text.focus.block) ?? [];
      focus = { block: text.focus.block, offset: key === 'up' ? 0 : modelText(runs).length };
    }
    keepGoal = true;
    if (state.goalX === null && box) useEditor.setState({ goalX: box.x });
  } else {
    const line = lineAt(current, text.focus.block, displayOf(template, text.focus));
    if (line) {
      const runs = runsOf(template, text.focus.block) ?? [];
      const atEnd =
        line.end === Math.max(...(current.byBlock.get(line.block) ?? [line]).map((l) => l.end));
      // At a wrapped line's end the caret stands before the space that ends it.
      const end = atEnd ? line.end : Math.max(line.start, line.end - 1);
      focus = modelOf(template, line.block, key === 'home' ? line.start : end);
      if (key === 'end' && atEnd) focus = { block: line.block, offset: modelText(runs).length };
    }
  }
  if (!focus) return;
  state.setText({ anchor: extend ? text.anchor : focus, focus }, keepGoal);
}

/** The caret's x after a visual move, to tell apart the two places where the direction changes. */
let visualX: { block: string; offset: number; x: number } | null = null;

/** Where to draw a caret at a display offset that has two places: the one a visual move went to. */
export const caretPlace = (block: string, display: number): number | undefined =>
  visualX && visualX.block === block && visualX.offset === display ? visualX.x : undefined;

/**
 * Left or right as drawn, on a line with right-to-left text (spec section 6), staying at grapheme
 * edges. At the line's visual edge it goes on to the end of the line in reading order; null when the
 * line runs left to right only or the caret is already there (the logical move takes over).
 */
function visualMove(template: TemplateDocument, focus: Pos, direction: -1 | 1): Pos | null {
  const display = displayOf(template, focus);
  const line = lineAt(current, focus.block, display);
  if (!line?.spans) return null;
  const runs = runsOf(template, focus.block) ?? [];
  const text = modelText(runs);
  const edges = new Set([...graphemes.segment(text)].map((s) => s.index).concat(text.length));
  const segs = segments(runs);
  const allowed = (at: number) => {
    const model = segs ? toModel(segs, at) : at;
    return edges.has(model) && (segs ? toDisplay(segs, model) : model) === at;
  };
  const fromX =
    visualX && visualX.block === focus.block && visualX.offset === display ? visualX.x : undefined;
  const next = visualStep(line, display, direction, allowed, fromX);
  if (next) {
    visualX = { block: focus.block, offset: next.offset, x: next.x };
    return modelOf(template, focus.block, next.offset);
  }
  visualX = null;
  // At the visual edge: to the line's end in the direction of reading, then on as usual.
  const forward = direction > 0 !== readsRightToLeft(line);
  const lines = current.byBlock.get(focus.block) ?? [line];
  const last = line === lines.at(-1);
  const target = forward ? (last ? line.end : Math.max(line.start, line.end - 1)) : line.start;
  return target === display ? null : modelOf(template, focus.block, target);
}

/**
 * Places the caret at a point of a page; returns false if no text is there. With `nearest`, a point on
 * no text goes to the text closest to it, and only a page without text gives false.
 */
export function placeAt(
  page: number,
  x: number,
  y: number,
  extend: boolean,
  nearest = false,
): boolean {
  const { template, text, setText } = useEditor.getState();
  if (!template) return false;
  const hit = hitText(current, page, x, y) ?? (nearest ? nearestText(current, page, x, y) : null);
  if (!hit) return false;
  const pos = modelOf(template, hit.block, hit.offset);
  setText({ anchor: extend && text ? text.anchor : pos, focus: pos });
  return true;
}

/** A click on a page of a section with nothing in it: an empty paragraph to type in. */
export function startWriting(section: number): boolean {
  const { template } = useEditor.getState();
  const target = template?.sections[section];
  if (!template || !target || target.body.length > 0) return false;
  const id = newId(template);
  edit(
    (t) =>
      insertBlock(t, {
        block: { id, t: 'paragraph', runs: [{ r: 'text', text: '' }] },
        at: { parent: { section: target.id } },
      }),
    { block: id, offset: 0 },
  );
  return useEditor.getState().text?.focus.block === id;
}

/** Double click: the word; triple click: the paragraph. */
export function selectUnit(unit: 'word' | 'block') {
  const { template, text, setText } = useEditor.getState();
  if (!template || !text) return;
  const runs = runsOf(template, text.focus.block) ?? [];
  const all = modelText(runs);
  if (unit === 'block') {
    setText({
      anchor: { block: text.focus.block, offset: 0 },
      focus: { block: text.focus.block, offset: all.length },
    });
    return;
  }
  const at = text.focus.offset;
  const found = [...words.segment(all)].find(
    (s) => at >= s.index && at <= s.index + s.segment.length && s.isWordLike,
  );
  if (!found) return;
  setText({
    anchor: { block: text.focus.block, offset: found.index },
    focus: { block: text.focus.block, offset: found.index + found.segment.length },
  });
}

export function selectAll() {
  const { template, setText } = useEditor.getState();
  const first = current.blocks[0];
  const last = current.blocks.at(-1);
  if (!template || !first || !last) return;
  setText({
    anchor: { block: first, offset: 0 },
    focus: { block: last, offset: modelText(runsOf(template, last) ?? []).length },
  });
}

/**
 * The selected text as plain text (spec section 7, plain-text clipboard): blocks on their own lines,
 * fields as `{{path}}`, objects such as formulas left out.
 */
export function selectedText(): string {
  const { text, template } = useEditor.getState();
  if (!text || !template || collapsed(text)) return '';
  const [from, to] = ordered(text);
  const blocks = current.blocks;
  const first = blocks.indexOf(from.block);
  const last = blocks.indexOf(to.block);
  const ids = first < 0 || last < 0 ? [from.block] : blocks.slice(first, last + 1);
  return ids
    .map((id) => {
      const runs = runsOf(template, id) ?? [];
      const end = id === to.block ? to.offset : modelText(runs).length;
      const [head] = splitRuns(runs, end);
      const [, middle] = splitRuns(head, id === from.block ? from.offset : 0);
      return shownText(middle).replaceAll('\uFFFC', '');
    })
    .join('\n');
}

/** Cut: the selection goes to the clipboard and from the text. */
export function cutSelection(): string {
  const copied = selectedText();
  if (copied) erase(-1);
  return copied;
}

/** The text blocks the selection touches, in reading order. */
export function touchedBlocks(): string[] {
  const { text, template } = useEditor.getState();
  if (!text) return [];
  const range = template && cellRange(template, text);
  if (range && template) return rangeBlocks(template, range);
  const [from, to] = ordered(text);
  const first = current.blocks.indexOf(from.block);
  const last = current.blocks.indexOf(to.block);
  return first < 0 || last < 0 ? [from.block] : current.blocks.slice(first, last + 1);
}

/**
 * Tab and Shift+Tab: list items move a level in or out; elsewhere Tab types a tab character. True if
 * the key did something.
 */
export function tab(outdent: boolean): boolean {
  const { template, text } = useEditor.getState();
  if (!template || !text) return false;
  if (tabInTable(outdent)) return true;
  const ids = touchedBlocks();
  if (ids.some((id) => listOf(blockOf(template, id)))) {
    const keep = text;
    pendingEdits.push(performance.now());
    if (useEditor.getState().run((t) => indentList(t, { ids, by: outdent ? -1 : 1 }))) {
      useEditor.getState().setText(keep, false, true);
    }
    return true;
  }
  if (outdent) return false;
  typeText('\t');
  return true;
}

type BlockShortcut = {
  pattern: RegExp;
  apply: (t: TemplateDocument, id: string, m: RegExpExecArray) => TemplateDocument;
};

/** Markdown at the start of a paragraph, after a space (spec section 4). */
const BLOCK_SHORTCUTS: BlockShortcut[] = [
  {
    pattern: /^(#{1,6})$/,
    apply: (t, id, m) =>
      setTextStyle(t, { ids: [id], style: `Heading ${(m[1] as string).length}` }),
  },
  { pattern: /^[-*]$/, apply: (t, id) => toggleList(t, { ids: [id], kind: 'bullet' }) },
  { pattern: /^1[.)]$/, apply: (t, id) => toggleList(t, { ids: [id], kind: 'number' }) },
  { pattern: /^\[ ?\]$/, apply: (t, id) => toggleList(t, { ids: [id], kind: 'check' }) },
  { pattern: /^>$/, apply: (t, id) => setTextStyle(t, { ids: [id], style: 'Quote' }) },
];

/** `**bold**` and `_italic_` just typed, closing at the caret. */
const MARK_SHORTCUTS: { pattern: RegExp; marker: number; mark: 'bold' | 'italic' }[] = [
  { pattern: /\*\*([^*\uFFFC\s][^*\uFFFC]*?)\*\*$/, marker: 2, mark: 'bold' },
  { pattern: /(?:^|[\s(])_([^_\uFFFC\s][^_\uFFFC]*?)_$/, marker: 1, mark: 'italic' },
];

/**
 * What typing a character can start (spec section 4): Markdown shortcuts, the `/` menu in an empty
 * paragraph, and the field picker after two opening braces. Each shortcut is its own undo step, so
 * undo gives the typed characters back.
 */
export function afterTyping(typed: string) {
  const { template, text, setPopup, popup } = useEditor.getState();
  if (!template || !text || !collapsed(text)) return;
  const at = text.focus;
  const block = blockOf(template, at.block);
  if (!block || (block.t !== 'paragraph' && block.t !== 'heading')) return;
  const before = modelText(runsOf(template, at.block) ?? []).slice(0, at.offset);
  if (typed === '/' && before === '/' && !popup) {
    setPopup({ kind: 'slash', block: at.block, from: 0 });
    return;
  }
  if (typed === '{' && before.endsWith('{{') && !popup) {
    setPopup({ kind: 'field', block: at.block, from: at.offset - 2 });
    return;
  }
  if (typed === ' ' && block.t === 'paragraph' && !popup) {
    const head = before.slice(0, -1);
    for (const shortcut of BLOCK_SHORTCUTS) {
      const m = shortcut.pattern.exec(head);
      if (!m) continue;
      edit(
        (t) =>
          shortcut.apply(
            deleteText(t, { target: { block: at.block }, from: 0, to: at.offset }),
            at.block,
            m,
          ),
        { block: at.block, offset: 0 },
      );
      return;
    }
  }
  if (typed === '*' || typed === '_') {
    for (const { pattern, marker, mark } of MARK_SHORTCUTS) {
      const m = pattern.exec(before);
      if (!m) continue;
      const inner = (m[1] as string).length;
      const end = at.offset;
      const start = end - inner - 2 * marker;
      edit(
        (t) => {
          const target = { block: at.block };
          let next = deleteText(t, { target, from: end - marker, to: end });
          next = deleteText(next, { target, from: start, to: start + marker });
          return setRunMarks(next, {
            target,
            from: start,
            to: start + inner,
            marks: { [mark]: true },
          });
        },
        { block: at.block, offset: start + inner },
      );
      // Text typed next is not bold or italic.
      useEditor.getState().setPending({ [mark]: null });
      return;
    }
  }
}

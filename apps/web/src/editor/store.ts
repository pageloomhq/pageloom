// The designer's state (docs/design/editor.md): the template being edited, its history, and the view
// (mode, zoom, selection, panels). Every change to the template goes through a pure command from
// @pageloom/core, so undo is a list of earlier templates. The mode is only a view: switching it never
// changes the template ("Mode switch keeps template", build plan 4.3).
import { CommandError, type TemplateDocument } from '@pageloom/core';
import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import type { Unit } from './units';

export type Mode = 'document' | 'design';
export type LeftTab = 'add' | 'outline' | 'data';
export type RightTab = 'properties' | 'page';

export const ZOOMS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4] as const;
/** Undo steps kept. */
export const HISTORY = 100;

/** Design mode for templates laid out on canvases only, document mode for the rest. */
export function defaultMode(template: TemplateDocument): Mode {
  const canvases = template.sections.every(
    (section) =>
      section.body.length === 1 &&
      section.body[0]?.t === 'canvas' &&
      (section.body[0] as { height?: unknown }).height === 'page',
  );
  return template.sections.length > 0 && canvases ? 'design' : 'document';
}

/** A place in a block's text: model offset (UTF-16, a field counting as one). */
export interface Pos {
  block: string;
  offset: number;
}

/** A text selection; anchor and focus are equal for a caret. */
export interface TextSelection {
  anchor: Pos;
  focus: Pos;
}

export type Save =
  | { state: 'saved' }
  | { state: 'saving' }
  | { state: 'conflict' }
  | { state: 'failed'; message: string };

export interface EditorState {
  template: TemplateDocument | null;
  /** The server's draft revision the template was loaded or last saved at. */
  revision: number;
  /** Bumped by every change, undo and redo: what the preview and autosave follow. */
  version: number;
  /** The version last saved. */
  savedVersion: number;
  save: Save;
  past: TemplateDocument[];
  future: TemplateDocument[];
  mode: Mode;
  zoom: number;
  unit: Unit;
  selection: string | null;
  /** The section the page setup panel edits. */
  section: string | null;
  leftTab: LeftTab;
  rightTab: RightTab;
  /** Why the last command was refused. */
  problem: string | null;
  /** The caret or text selection, while editing text. */
  text: TextSelection | null;
  /** The x, in points, Up and Down keep to. */
  goalX: number | null;

  load(template: TemplateDocument, revision: number): void;
  /** Applies a command; false, with `problem` set, if it refused. */
  run(change: (template: TemplateDocument) => TemplateDocument): boolean;
  undo(): void;
  redo(): void;
  saved(revision: number, version: number): void;
  setSave(save: Save): void;
  setMode(mode: Mode): void;
  setZoom(zoom: number): void;
  zoomIn(): void;
  zoomOut(): void;
  setUnit(unit: Unit): void;
  select(id: string | null): void;
  /** Sets the caret or text selection; the selected block follows its focus. */
  setText(text: TextSelection | null, keepGoal?: boolean): void;
  setSection(id: string): void;
  setLeftTab(tab: LeftTab): void;
  setRightTab(tab: RightTab): void;
}

/** The caret before each change, by the template it changed: undo puts it back. */
const caretBefore = new WeakMap<object, TextSelection | null>();

const clampZoom = (zoom: number) => Math.min(4, Math.max(0.25, zoom));

function explain(error: unknown): string {
  if (error instanceof CommandError) {
    const labels: Record<string, string> = {
      'command.invalid_position': 'That can’t go there.',
      'command.invalid_value': 'That value isn’t allowed here.',
      'command.duplicate_id': 'That ID is already used.',
      'command.unknown_target': 'That part of the template no longer exists.',
      'command.frame_required': 'A block on a design canvas needs a position and size.',
      'command.frame_not_allowed': 'Only a block on a design canvas has a position and size.',
    };
    return labels[error.code] ?? error.message;
  }
  return (error as Error)?.message ?? String(error);
}

/** Whether a block or section ID is still in the template, after undo or a removal. */
function stillThere(template: TemplateDocument, id: string): boolean {
  return JSON.stringify(template).includes(`"id":${JSON.stringify(id)}`);
}

export const useEditor = create<EditorState>()(
  immer((set, get) => ({
    template: null,
    revision: 0,
    version: 0,
    savedVersion: 0,
    save: { state: 'saved' },
    past: [],
    future: [],
    mode: 'document',
    zoom: 1,
    unit: 'mm',
    selection: null,
    section: null,
    leftTab: 'add',
    rightTab: 'page',
    problem: null,
    text: null,
    goalX: null,

    load: (template, revision) =>
      set((state) => {
        state.template = template as never;
        state.revision = revision;
        state.version = 0;
        state.savedVersion = 0;
        state.save = { state: 'saved' };
        state.past = [];
        state.future = [];
        state.mode = defaultMode(template);
        state.selection = null;
        state.section = template.sections[0]?.id ?? null;
        state.problem = null;
        state.text = null;
        state.goalX = null;
      }),

    run: (change) => {
      const current = get().template;
      if (!current) return false;
      let next: TemplateDocument;
      try {
        next = change(current);
      } catch (error) {
        set((state) => {
          state.problem = explain(error);
        });
        return false;
      }
      if (next === current) return true;
      caretBefore.set(current, get().text);
      set((state) => {
        state.past = [...state.past.slice(-(HISTORY - 1)), current] as never;
        state.future = [];
        state.template = next as never;
        state.version += 1;
        state.problem = null;
        if (state.selection && !stillThere(next, state.selection)) state.selection = null;
        if (state.text && !stillThere(next, state.text.focus.block)) state.text = null;
      });
      return true;
    },

    undo: () => {
      const previous = get().past.at(-1);
      if (!previous || !get().template) return;
      const caret = caretBefore.get(previous) ?? null;
      set((state) => {
        state.future = [state.template as TemplateDocument, ...state.future] as never;
        state.past = state.past.slice(0, -1);
        state.template = previous as never;
        state.version += 1;
        if (state.selection && !stillThere(previous, state.selection)) state.selection = null;
        state.text = caret as never;
        if (caret) state.selection = caret.focus.block;
      });
    },

    redo: () =>
      set((state) => {
        const [next, ...rest] = state.future;
        if (!next || !state.template) return;
        state.past = [...state.past, state.template] as never;
        state.future = rest;
        state.template = next;
        state.version += 1;
        state.text = null;
      }),

    saved: (revision, version) =>
      set((state) => {
        state.revision = revision;
        state.savedVersion = version;
        state.save = { state: 'saved' };
      }),
    setSave: (save) =>
      set((state) => {
        state.save = save;
      }),
    setMode: (mode) =>
      set((state) => {
        state.mode = mode;
      }),
    setZoom: (zoom) =>
      set((state) => {
        state.zoom = clampZoom(zoom);
      }),
    zoomIn: () =>
      set((state) => {
        state.zoom = ZOOMS.find((zoom) => zoom > state.zoom + 1e-6) ?? state.zoom;
      }),
    zoomOut: () =>
      set((state) => {
        state.zoom = ZOOMS.findLast((zoom) => zoom < state.zoom - 1e-6) ?? state.zoom;
      }),
    setUnit: (unit) =>
      set((state) => {
        state.unit = unit;
      }),
    select: (id) =>
      set((state) => {
        state.selection = id;
        if (id) state.rightTab = 'properties';
        if (state.text && state.text.focus.block !== id) state.text = null;
      }),
    setText: (text, keepGoal = false) =>
      set((state) => {
        state.text = text;
        if (!keepGoal) state.goalX = null;
        if (text) state.selection = text.focus.block;
      }),
    setSection: (id) =>
      set((state) => {
        state.section = id;
      }),
    setLeftTab: (tab) =>
      set((state) => {
        state.leftTab = tab;
      }),
    setRightTab: (tab) =>
      set((state) => {
        state.rightTab = tab;
      }),
  })),
);

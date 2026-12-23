// The designer's state (docs/design/editor.md): the template being edited, its history, and the view
// (mode, zoom, selection, panels). Every change to the template goes through a pure command from
// @pageloom/core, so undo is a list of earlier templates. The mode is only a view: switching it never
// changes the template ("Mode switch keeps template", build plan 4.3).
import { CommandError, type MarksPatch, type TemplateDocument } from '@pageloom/core';
import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import type { PageInfo } from '../engine/protocol';
import { t } from '../i18n';
import { blocksById } from './template-index';
import type { Unit } from './units';

export type Mode = 'document' | 'design';
export type LeftTab = 'add' | 'outline' | 'data' | 'assets' | 'components' | 'languages';
export type RightTab = 'properties' | 'page' | 'check' | 'assistant' | 'comments';

export const ZOOMS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4] as const;
/** Undo steps kept. */
export const HISTORY = 100;
/** Typing in one block is one undo step until a pause this long (spec section 4), in ms. */
export const GROUP_PAUSE = 1000;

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

/**
 * A small editor over the text (spec sections 4 and 8): the `/` command menu, the field picker after
 * two opening braces, the link editor and the formula editor. Offsets are model offsets in `block`.
 */
export type Popup =
  | { kind: 'slash'; block: string; from: number }
  | { kind: 'field'; block: string; from: number; replace?: boolean }
  | { kind: 'link'; block: string; from: number; to: number; url: string }
  /** Ruby over model offsets `from` to `to`; `text` is the annotation it has already (adr/0226). */
  | { kind: 'ruby'; block: string; from: number; to: number; text: string }
  | { kind: 'formula'; block: string; at: number; latex: string; replace: boolean };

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
  /** Whether the rulers show; null follows the mode: only while designing. */
  rulers: boolean | null;
  selection: string | null;
  /** More canvas items selected with the selected one (design mode, Shift+click or a marquee). */
  also: string[];
  /** The named sample set the preview shows (adr/0157); null for the default sample data. */
  dataSet: string | null;
  /** The formula block whose editor dialog is open (4.9). */
  formulaBlock: string | null;
  /** The section the page setup panel edits. */
  section: string | null;
  leftTab: LeftTab;
  /** The left panel beside its tabs; closed, the pages have its room. */
  leftOpen: boolean;
  rightTab: RightTab;
  /** Why the last command was refused. */
  problem: string | null;
  /** The caret or text selection, while editing text. */
  text: TextSelection | null;
  /** The x, in points, Up and Down keep to. */
  goalX: number | null;
  /** Marks toggled at a caret, for the next typed text (spec section 3, "Pending marks"). */
  pending: MarksPatch | null;
  /** Font families that could not be loaded for the preview. */
  fontProblem: string[];
  popup: Popup | null;

  /** Changes are kept here and sent as a suggestion instead of saved (adr/0184); viewers always. */
  suggesting: boolean;
  setSuggesting(on: boolean): void;
  /** Whether this tab saves the draft; while editing live only one editor does (adr/0196). */
  saveHere: boolean;
  setSaveHere(on: boolean): void;
  /** Takes the template as another editor left it (adr/0196); undo history starts again. */
  applyRemote(template: TemplateDocument): void;
  /** Another editor saved the draft as `revision`, with what this tab shows. */
  followSaved(revision: number): void;
  load(template: TemplateDocument, revision: number): void;
  /**
   * Applies a command; false, with `problem` set, if it refused. Changes with the same `group` soon
   * after each other, with the caret only moved by them, are one undo step.
   */
  run(change: (template: TemplateDocument) => TemplateDocument, group?: string): boolean;
  undo(): void;
  redo(): void;
  saved(revision: number, version: number): void;
  setSave(save: Save): void;
  setMode(mode: Mode): void;
  setZoom(zoom: number): void;
  zoomIn(): void;
  zoomOut(): void;
  setUnit(unit: Unit): void;
  setRulers(on: boolean): void;
  select(id: string | null): void;
  /** Selects several canvas items: the first is the selected block, the rest `also`. */
  selectMany(ids: readonly string[]): void;
  setDataSet(id: string | null): void;
  editFormula(id: string | null): void;
  /**
   * Sets the caret or text selection; the selected block follows its focus. Pending marks go, and
   * unless `byEdit` (the caret after a change), so does the undo group.
   */
  setText(text: TextSelection | null, keepGoal?: boolean, byEdit?: boolean): void;
  setPending(pending: MarksPatch | null): void;
  setFontProblem(families: string[]): void;
  setPopup(popup: Popup | null): void;
  setSection(id: string): void;
  /** Shows a tab of the left panel, opening it. */
  setLeftTab(tab: LeftTab): void;
  setLeftOpen(open: boolean): void;
  setRightTab(tab: RightTab): void;
}

/** The caret before each change, by the template it changed: undo puts it back. */
const caretBefore = new WeakMap<object, TextSelection | null>();

/** The undo group the last change joined, and when. */
let group: { key: string; at: number } | null = null;
const endGroup = () => {
  group = null;
};

const clampZoom = (zoom: number) => Math.min(4, Math.max(0.25, zoom));

function explain(error: unknown): string {
  if (error instanceof CommandError) {
    const labels: Record<string, string> = {
      'command.invalid_position': t('ed.store.cantGoThere', 'That can’t go there.'),
      'command.invalid_value': t('ed.store.valueNotAllowed', 'That value isn’t allowed here.'),
      'command.duplicate_id': t('ed.store.idUsed', 'That ID is already used.'),
      'command.unknown_target': t(
        'ed.store.goneTarget',
        'That part of the template no longer exists.',
      ),
      'command.frame_required': t(
        'ed.store.frameRequired',
        'A block on a design canvas needs a position and size.',
      ),
      'command.frame_not_allowed': t(
        'ed.store.frameNotAllowed',
        'Only a block on a design canvas has a position and size.',
      ),
    };
    return labels[error.code] ?? error.message;
  }
  return (error as Error)?.message ?? String(error);
}

/** Whether a block or section ID is still in the template, after undo or a removal. */
function stillThere(template: TemplateDocument, id: string): boolean {
  return blocksById(template).has(id) || template.sections.some((section) => section.id === id);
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
    rulers: null,
    selection: null,
    also: [],
    dataSet: null,
    formulaBlock: null,
    section: null,
    leftTab: 'add',
    leftOpen: true,
    rightTab: 'page',
    problem: null,
    text: null,
    goalX: null,
    pending: null,
    fontProblem: [],
    popup: null,
    suggesting: false,
    saveHere: true,

    setSuggesting: (on) =>
      set((state) => {
        state.suggesting = on;
      }),
    setSaveHere: (on) =>
      set((state) => {
        state.saveHere = on;
      }),
    applyRemote: (template) => {
      endGroup();
      set((state) => {
        state.template = template as never;
        state.version += 1;
        state.past = [];
        state.future = [];
        if (state.selection && !stillThere(template, state.selection)) state.selection = null;
        state.also = state.also.filter((id) => stillThere(template, id));
        if (state.text && !stillThere(template, state.text.focus.block)) state.text = null;
        if (state.section && !template.sections.some((s) => s.id === state.section))
          state.section = template.sections[0]?.id ?? null;
      });
    },
    followSaved: (revision) =>
      set((state) => {
        if (revision <= state.revision) return;
        state.revision = revision;
        state.savedVersion = state.version;
        state.save = { state: 'saved' };
      }),
    load: (template, revision) =>
      set((state) => {
        state.template = template as never;
        state.revision = revision;
        state.saveHere = true;
        state.version = 0;
        state.savedVersion = 0;
        state.save = { state: 'saved' };
        state.past = [];
        state.future = [];
        state.mode = defaultMode(template);
        state.selection = null;
        state.also = [];
        state.dataSet = null;
        state.formulaBlock = null;
        state.section = template.sections[0]?.id ?? null;
        state.problem = null;
        state.text = null;
        state.goalX = null;
        state.pending = null;
        state.popup = null;
        endGroup();
      }),

    run: (change, key) => {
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
      const now = performance.now();
      const joins =
        key !== undefined &&
        group?.key === key &&
        now - group.at < GROUP_PAUSE &&
        get().past.length > 0;
      group = key === undefined ? null : { key, at: now };
      if (!joins) caretBefore.set(current, get().text);
      set((state) => {
        if (!joins) state.past = [...state.past.slice(-(HISTORY - 1)), current] as never;
        state.future = [];
        state.template = next as never;
        state.version += 1;
        state.problem = null;
        if (state.selection && !stillThere(next, state.selection)) state.selection = null;
        state.also = state.also.filter((id) => stillThere(next, id));
        if (state.text && !stillThere(next, state.text.focus.block)) state.text = null;
      });
      return true;
    },

    undo: () => {
      endGroup();
      const previous = get().past.at(-1);
      if (!previous || !get().template) return;
      const caret = caretBefore.get(previous) ?? null;
      set((state) => {
        state.future = [state.template as TemplateDocument, ...state.future] as never;
        state.past = state.past.slice(0, -1);
        state.template = previous as never;
        state.version += 1;
        if (state.selection && !stillThere(previous, state.selection)) state.selection = null;
        state.also = state.also.filter((id) => stillThere(previous, id));
        state.text = caret as never;
        state.popup = null;
        if (caret) state.selection = caret.focus.block;
      });
    },

    redo: () => {
      endGroup();
      set((state) => {
        const [next, ...rest] = state.future;
        if (!next || !state.template) return;
        state.past = [...state.past, state.template] as never;
        state.future = rest;
        state.template = next;
        state.version += 1;
        state.text = null;
      });
    },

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
    setRulers: (on) =>
      set((state) => {
        state.rulers = on;
      }),
    select: (id) =>
      set((state) => {
        state.selection = id;
        state.also = [];
        if (id) state.rightTab = 'properties';
        if (state.text && state.text.focus.block !== id) state.text = null;
      }),
    setDataSet: (id) =>
      set((state) => {
        state.dataSet = id;
      }),
    editFormula: (id) =>
      set((state) => {
        state.formulaBlock = id;
      }),
    selectMany: (ids) =>
      set((state) => {
        const [first, ...rest] = [...new Set(ids)];
        state.selection = first ?? null;
        state.also = rest;
        if (first) state.rightTab = 'properties';
        state.text = null;
      }),
    setText: (text, keepGoal = false, byEdit = false) =>
      set((state) => {
        if (!byEdit) {
          endGroup();
          // Moving the caret closes the menu or picker typed into the text.
          state.popup = null;
        }
        state.pending = null;
        state.text = text;
        if (!keepGoal) state.goalX = null;
        if (text) {
          state.selection = text.focus.block;
          state.also = [];
        }
      }),
    setPending: (pending) =>
      set((state) => {
        // A formatting change ends the typing group (spec section 4).
        endGroup();
        state.pending = pending;
      }),
    setPopup: (popup) =>
      set((state) => {
        state.popup = popup as never;
      }),
    setFontProblem: (families) =>
      set((state) => {
        state.fontProblem = families;
      }),
    setSection: (id) =>
      set((state) => {
        state.section = id;
      }),
    setLeftTab: (tab) =>
      set((state) => {
        state.leftTab = tab;
        state.leftOpen = true;
      }),
    setLeftOpen: (open) =>
      set((state) => {
        state.leftOpen = open;
      }),
    setRightTab: (tab) =>
      set((state) => {
        state.rightTab = tab;
      }),
  })),
);

/** The latest layout's pages, for the panels that show or use their sizes and boxes. */
export const useLaidOut = create<{ pages: PageInfo[] }>(() => ({ pages: [] }));

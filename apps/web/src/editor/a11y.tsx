// Accessibility of the canvas editor (docs/specs/rich-text-editor.md, section 11): a hidden DOM mirror of
// the text around the caret with headings and lists marked up, a description of where the caret is for
// the text input, live announcements of formatting changes, and keyboard ways into every part of the
// editor (F6 between regions, Alt+F10 to the formatting toolbar, arrows within it).
import type { Block, Run, TemplateDocument } from '@pageloom/core';
import { type ReactNode, useEffect, useSyncExternalStore } from 'react';
import { t } from '../i18n';
import { useEditor } from './store';
import { styleName } from './style-name';
import { cellAt } from './tables';
import { fieldLabel } from './text-view';
import { blockOf, collapsed, displayOf, ordered, subscribeIndex, textIndex } from './typing';

// ── Announcements ───────────────────────────────────────────────────────────

let message = '';
let count = 0;
const listeners = new Set<() => void>();

/** Says a message through the polite live region (formatting changes, undo, paste). */
export function announce(text: string) {
  // The same message twice in a row is still read: the region's content must change.
  count += 1;
  message = count % 2 === 0 ? `${text}\u00a0` : text;
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export function Announcer() {
  const text = useSyncExternalStore(subscribe, () => message);
  return (
    <div role="status" aria-live="polite" className="sr-only" data-testid="announcer">
      {text}
    </div>
  );
}

// ── Where the caret is ──────────────────────────────────────────────────────

const LIST_NAMES = {
  bullet: t('ed.a11y.bulletedList', 'Bulleted list'),
  number: t('ed.a11y.numberedList', 'Numbered list'),
  check: t('ed.a11y.checklist', 'Checklist'),
} as const;

/** What a block is, in words, for the text input's description: "Heading 2", "Numbered list, level 2". */
export function describeBlock(template: TemplateDocument, id: string): string {
  const block = blockOf(template, id);
  if (!block) return '';
  const parts: string[] = [];
  if (block.t === 'heading')
    parts.push(t('ed.a11y.headingN', 'Heading {level}', { level: block.level ?? 1 }));
  const list = (
    block as { paragraph?: { list?: { kind: keyof typeof LIST_NAMES; level: number } } }
  ).paragraph?.list;
  if (list) {
    parts.push(LIST_NAMES[list.kind] ?? t('ed.a11y.list', 'List'));
    if (list.level > 0) parts.push(t('ed.a11y.levelN', 'level {level}', { level: list.level + 1 }));
  }
  const style = (block as { style?: string }).style;
  if (block.t === 'paragraph' && style && style !== 'Normal' && !list) parts.push(styleName(style));
  const cell = cellAt(template, id);
  if (cell)
    parts.push(
      t('ed.a11y.tableCell', 'Table, row {row}, column {column}', {
        row: cell.row + 1,
        column: cell.col + 1,
      }),
    );
  return parts.join(', ') || t('ed.a11y.text', 'Text');
}

// ── The mirror ──────────────────────────────────────────────────────────────

/** How many blocks before and after the caret's the mirror holds. */
export const MIRROR_AROUND = 3;

const runText = (run: Run) =>
  run.r === 'text'
    ? run.text
    : run.r === 'field'
      ? fieldLabel(run.path)
      : run.r === 'break'
        ? '\n'
        : run.r === 'formula'
          ? `formula ${run.latex}`
          : run.r === 'ruby'
            ? `${run.base} (${run.text})`
            : '';

function useIndexVersion() {
  return useSyncExternalStore(subscribeIndex, textIndex);
}

/** The text of a block, with the selected part marked when the selection is in it. */
function blockText(block: Block, from: number | null, to: number | null): ReactNode {
  const text = ((block as { runs?: Run[] }).runs ?? []).map(runText).join('');
  if (from === null || to === null || from === to) return text;
  return (
    <>
      {text.slice(0, from)}
      <mark>{text.slice(from, to)}</mark>
      {text.slice(to)}
    </>
  );
}

/**
 * The text around the caret as plain HTML, visually hidden, for screen readers' reading and
 * navigation by heading and list. It follows the caret and selection; the text input stays where
 * typing goes.
 */
export function TextMirror() {
  const template = useEditor((state) => state.template);
  const text = useEditor((state) => state.text);
  const index = useIndexVersion();
  if (!template || !text) return null;
  const blocks = index.blocks;
  const at = Math.max(0, blocks.indexOf(text.focus.block));
  const ids = blocks.slice(Math.max(0, at - MIRROR_AROUND), at + MIRROR_AROUND + 1);
  const [from, to] = ordered(text, index);
  const offsets = (id: string): [number | null, number | null] => {
    if (collapsed(text)) return [null, null];
    const order = blocks.indexOf(id);
    const first = blocks.indexOf(from.block);
    const last = blocks.indexOf(to.block);
    if (order < first || order > last) return [null, null];
    const length = ((blockOf(template, id) as { runs?: Run[] } | undefined)?.runs ?? [])
      .map(runText)
      .join('').length;
    return [
      order === first ? displayOf(template, from) : 0,
      order === last ? displayOf(template, to) : length,
    ];
  };
  const items: ReactNode[] = [];
  const open: { list: { tag: 'ul' | 'ol'; items: ReactNode[] } | null } = { list: null };
  const close = () => {
    if (!open.list) return;
    const Tag = open.list.tag;
    items.push(<Tag key={`list-${items.length}`}>{open.list.items}</Tag>);
    open.list = null;
  };
  for (const id of ids) {
    const block = blockOf(template, id);
    if (!block) continue;
    const [start, end] = offsets(id);
    const current = id === text.focus.block ? { 'aria-current': 'true' as const } : {};
    const content = blockText(block, start, end);
    const kind = (block as { paragraph?: { list?: { kind: string } } }).paragraph?.list?.kind;
    if (kind) {
      const tag = kind === 'number' ? 'ol' : 'ul';
      if (open.list?.tag !== tag) {
        close();
        open.list = { tag, items: [] };
      }
      open.list?.items.push(
        <li key={id} {...current}>
          {kind === 'check' ? '☐ ' : ''}
          {content}
        </li>,
      );
      continue;
    }
    close();
    if (block.t === 'heading') {
      const level = Math.min(6, Math.max(1, block.level ?? 1));
      const Tag = `h${level}` as 'h1';
      items.push(
        <Tag key={id} {...current}>
          {content}
        </Tag>,
      );
    } else {
      items.push(
        <p key={id} {...current}>
          {content}
        </p>,
      );
    }
  }
  close();
  return (
    <section
      className="sr-only"
      aria-label={t('ed.a11y.textNearTheCaret', 'Text near the caret')}
      data-testid="text-mirror"
    >
      {items}
    </section>
  );
}

// ── Keyboard ────────────────────────────────────────────────────────────────

/** Puts keyboard focus back in the text, with a caret (in the selected block, else the first). */
export function focusText() {
  const place = () => {
    const state = useEditor.getState();
    if (state.text) return;
    const index = textIndex();
    const id =
      state.selection && index.blocks.includes(state.selection) ? state.selection : index.blocks[0];
    if (id) state.setText({ anchor: { block: id, offset: 0 }, focus: { block: id, offset: 0 } });
  };
  place();
  // The input shows once React has drawn the caret, and the text only once the pages are laid out:
  // try for a few frames.
  let tries = 0;
  const attempt = () => {
    place();
    const input = document.querySelector<HTMLElement>('[data-editor-input]');
    if (input && input.style.display !== 'none') {
      input.focus({ preventScroll: true });
      if (document.activeElement === input) return;
    }
    if (++tries < 120) requestAnimationFrame(attempt);
  };
  requestAnimationFrame(attempt);
}

/** The editor's regions in F6 order. */
const REGIONS = ['editor-top', 'Formatting', 'Left panel', 'Pages', 'Right panel'] as const;

function regionElement(name: (typeof REGIONS)[number]): HTMLElement | null {
  return document.querySelector(`[data-region="${name}"]`);
}

function firstFocusable(root: HTMLElement): HTMLElement | null {
  return root.querySelector<HTMLElement>(
    'button:not([disabled]):not([tabindex="-1"]), [href], input:not([disabled]), select, [tabindex="0"]',
  );
}

/** F6 and Shift+F6: the next or previous region; on Pages, the text. */
export function cycleRegion(direction: 1 | -1) {
  const active = document.activeElement;
  const input = document.querySelector('[data-editor-input]');
  let at = REGIONS.findIndex((name) => {
    if (name === 'Pages' && active === input) return true;
    const element = regionElement(name);
    return element?.contains(active) ?? false;
  });
  if (at < 0) at = direction > 0 ? -1 : 0;
  for (let step = 1; step <= REGIONS.length; step++) {
    const name = REGIONS[(at + direction * step + REGIONS.length * 2) % REGIONS.length];
    if (!name) continue;
    if (name === 'Pages') {
      focusText();
      return;
    }
    const element = regionElement(name);
    const target =
      element && (name === 'Formatting' ? toolbarItems(element)[0] : firstFocusable(element));
    if (target) {
      target.focus();
      return;
    }
  }
}

/** The formatting toolbar's controls that can take focus, in order. */
function toolbarItems(toolbar: HTMLElement): HTMLElement[] {
  return [
    ...toolbar.querySelectorAll<HTMLElement>('button, input, select, [role="combobox"]'),
  ].filter((element) => !(element as HTMLButtonElement).disabled && element.offsetParent !== null);
}

/** Alt+F10: to the formatting toolbar's first control. */
export function focusToolbar() {
  const toolbar = document.querySelector<HTMLElement>('[role="toolbar"][data-format-bar]');
  toolbar && toolbarItems(toolbar)[0]?.focus();
}

/**
 * Arrow keys between the toolbar's controls (one Tab stop for the whole bar), Home and End to its
 * ends, Escape back to the text.
 */
export function toolbarKey(event: React.KeyboardEvent<HTMLElement>) {
  const toolbar = event.currentTarget;
  const items = toolbarItems(toolbar);
  const at = items.indexOf(document.activeElement as HTMLElement);
  // In a text field the arrows move its caret, until they reach its edge.
  const input = document.activeElement instanceof HTMLInputElement ? document.activeElement : null;
  const atStart = !input || (input.selectionStart === 0 && input.selectionEnd === 0);
  const atEnd =
    !input ||
    (input.selectionStart === input.value.length && input.selectionEnd === input.value.length);
  let next: HTMLElement | undefined;
  if (event.key === 'Escape') {
    // Back to the text, keeping the caret (the editor's own Escape would clear it).
    event.preventDefault();
    event.stopPropagation();
    focusText();
    return;
  }
  if (event.key === 'ArrowRight' && atEnd) next = items[(at + 1) % items.length];
  else if (event.key === 'ArrowLeft' && atStart)
    next = items[(at - 1 + items.length) % items.length];
  else if (event.key === 'Home' && !input) next = items[0];
  else if (event.key === 'End' && !input) next = items.at(-1);
  if (next) {
    event.preventDefault();
    next.focus();
  }
}

/** Keeps the toolbar a single Tab stop: only the focused (or first) control is tabbable. */
export function useRovingToolbar() {
  useEffect(() => {
    const update = () => {
      const toolbar = document.querySelector<HTMLElement>('[role="toolbar"][data-format-bar]');
      if (!toolbar) return;
      const items = toolbarItems(toolbar);
      const active = items.find((item) => item === document.activeElement) ?? items[0];
      for (const item of items) item.tabIndex = item === active ? 0 : -1;
    };
    update();
    document.addEventListener('focusin', update);
    const observer = new MutationObserver(update);
    const toolbar = document.querySelector('[role="toolbar"][data-format-bar]');
    if (toolbar)
      observer.observe(toolbar, { subtree: true, attributes: true, attributeFilter: ['disabled'] });
    return () => {
      document.removeEventListener('focusin', update);
      observer.disconnect();
    };
  }, []);
}

/** Block selection by keyboard: Up and Down choose the block before or after, Enter edits its text. */
export function blockKey(event: KeyboardEvent): boolean {
  const state = useEditor.getState();
  const { selection, template } = state;
  if (!selection || !template || state.text) return false;
  const body = template.sections.flatMap((section) => section.body.map((block) => block.id));
  const at = body.indexOf(selection);
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    const next = body[at + (event.key === 'ArrowDown' ? 1 : -1)];
    if (next) {
      state.select(next);
      announce(
        describeBlock(template, next) === t('ed.a11y.text', 'Text')
          ? t('ed.a11y.blockSelected', 'Block selected')
          : t('ed.a11y.selected', '{block} selected', { block: describeBlock(template, next) }),
      );
    }
    return true;
  }
  if (event.key === 'Enter' && textIndex().blocks.includes(selection)) {
    state.setText({
      anchor: { block: selection, offset: 0 },
      focus: { block: selection, offset: 0 },
    });
    focusText();
    return true;
  }
  return false;
}

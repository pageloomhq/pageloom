// Editing headers and footers on the page (docs/design/pagination.md, "Editing headers and footers").
// Which variant a page shows follows the engine: on a section's last page `last`, then `first` on its
// first page, then `even` on even pages of the document, else `default`. A section linked to the one
// before takes the variants it does not set from there.
import {
  type Block,
  enableHeaderVariant,
  type HeaderFooterSet,
  type RunningArea,
  type RunningVariant,
  removeHeaderVariant,
  setLinkToPrevious,
  type TemplateDocument,
  walkTemplate,
} from '@pageloom/core';
import { create } from 'zustand';
import type { PageInfo } from '../engine/protocol';
import { t } from '../i18n';
import { announce, focusText } from './a11y';
import { newId } from './catalog';
import { renumber } from './clipboard';
import { useEditor } from './store';
import { lineAt } from './text-index';
import { textIndex } from './typing';

export interface Running {
  area: RunningArea;
  variant: RunningVariant;
  /** The section whose set holds the variant (an earlier one when linked). */
  owner: string;
  /** The section of the page. */
  section: string;
  /** The page edited, from 0. */
  page: number;
}

export const useRunning = create<{ running: Running | null }>(() => ({ running: null }));

/** The pages of the latest layout, for entering from the keyboard or a menu. */
let pagesNow: readonly PageInfo[] = [];
export const setRunningPages = (pages: readonly PageInfo[]) => {
  pagesNow = pages;
};
export const runningPages = () => pagesNow;

/** Ctrl+Alt+O then H or F, the Add panel and the / menu: the header or footer of the caret's page. */
export function enterRunningHere(area: RunningArea) {
  const { text } = useEditor.getState();
  const index = textIndex();
  const page = text ? (lineAt(index, text.focus.block, 0)?.page ?? 0) : (index.lines[0]?.page ?? 0);
  enterRunning(pagesNow, page, area);
  focusText();
}

/** The variants a section shows: its own over those of the sections it is linked to. */
export function effectiveSet(
  template: TemplateDocument,
  section: number,
  area: RunningArea,
): HeaderFooterSet {
  const own = template.sections[section]?.[area] ?? {};
  if (section === 0 || template.sections[section]?.linkToPrevious === false) return own;
  return { ...effectiveSet(template, section - 1, area), ...own };
}

/** The section whose set holds a variant a section shows: if none does, the first of its chain. */
export function ownerOf(
  template: TemplateDocument,
  section: number,
  area: RunningArea,
  variant: RunningVariant,
): number {
  for (let at = section; ; at--) {
    const here = template.sections[at];
    if (here?.[area]?.[variant] !== undefined) return at;
    if (at <= 0 || here?.linkToPrevious === false) return Math.max(0, at);
  }
}

/** The variant a page of the layout shows. */
export function variantOfPage(
  template: TemplateDocument,
  pages: readonly PageInfo[],
  page: number,
  area: RunningArea,
): RunningVariant {
  const section = pages[page]?.section ?? 0;
  const set = effectiveSet(template, section, area);
  const first = page === 0 || pages[page - 1]?.section !== section;
  const last = page === pages.length - 1 || pages[page + 1]?.section !== section;
  if (last && set.last !== undefined) return 'last';
  if (first && set.first !== undefined) return 'first';
  // Pages count from 1, so an odd index is an even page.
  if (page % 2 === 1 && set.even !== undefined) return 'even';
  return 'default';
}

const NAMES: Record<RunningVariant, string> = {
  default: '',
  first: t('ed.running.firstPage', 'first page'),
  even: t('ed.running.evenPages', 'even pages'),
  last: t('ed.running.lastPage', 'last page'),
};

/** "Header · first page", "Footer · even pages", or "Header". */
export function runningLabel(running: Pick<Running, 'area' | 'variant'>): string {
  const area =
    running.area === 'header' ? t('ed.running.header', 'Header') : t('ed.running.footer', 'Footer');
  return running.variant === 'default' ? area : `${area} · ${NAMES[running.variant]}`;
}

/** The IDs of every block in headers and footers. */
export function runningBlocks(template: TemplateDocument): Map<string, RunningArea> {
  const found = new Map<string, RunningArea>();
  walkTemplate(template, (node, _path, scope, trail) => {
    if (node.kind !== 'Block' || scope.component || trail[0] !== 'sections') return;
    const area = trail[2];
    if (area === 'header' || area === 'footer') found.set(node.value.id, area);
  });
  return found;
}

const emptyParagraph = (template: TemplateDocument): Block => ({
  id: newId(template),
  t: 'paragraph',
  runs: [],
});

/** The blocks of a variant, if it has any to edit. */
export function variantBlocks(template: TemplateDocument, running: Running): Block[] | null {
  const index = template.sections.findIndex((s) => s.id === running.owner);
  return template.sections[index]?.[running.area]?.[running.variant] ?? null;
}

/**
 * Starts editing a page's header or footer: the variant it shows, made with one empty paragraph if
 * there is none yet (one undo step). The caret goes to the start of its first text.
 */
export function enterRunning(pages: readonly PageInfo[], page: number, area: RunningArea) {
  const { template, run, setText, select } = useEditor.getState();
  if (!template || !pages[page]) return;
  const sectionIndex = pages[page].section;
  const variant = variantOfPage(template, pages, page, area);
  const ownerIndex = ownerOf(template, sectionIndex, area, variant);
  const owner = template.sections[ownerIndex]?.id as string;
  const running: Running = {
    area,
    variant,
    owner,
    section: template.sections[sectionIndex]?.id as string,
    page,
  };
  if (!variantBlocks(template, running)?.length) {
    const ok = run((t) =>
      enableHeaderVariant(t, { section: owner, area, variant, blocks: [emptyParagraph(t)] }),
    );
    if (!ok) return;
  }
  const blocks = variantBlocks(useEditor.getState().template as TemplateDocument, running);
  select(null);
  useRunning.setState({ running });
  const first = firstText(blocks ?? []);
  setText(
    first ? { anchor: { block: first, offset: 0 }, focus: { block: first, offset: 0 } } : null,
  );
  announce(t('ed.running.editing', 'Editing: {area}', { area: runningLabel(running) }));
}

function firstText(blocks: readonly Block[]): string | null {
  let found: string | null = null;
  const visit = (value: unknown) => {
    if (found || !value || typeof value !== 'object') return;
    if (Array.isArray(value)) {
      for (const item of value) visit(item);
      return;
    }
    const object = value as { t?: unknown; id?: unknown };
    if ((object.t === 'paragraph' || object.t === 'heading') && typeof object.id === 'string') {
      found = object.id;
      return;
    }
    for (const child of Object.values(object)) visit(child);
  };
  visit(blocks);
  return found;
}

/** Back to the body. */
export function leaveRunning() {
  if (!useRunning.getState().running) return;
  useRunning.setState({ running: null });
  useEditor.getState().setText(null);
  useEditor.getState().select(null);
  announce(t('ed.running.editingTheBody', 'Editing the body'));
}

/** Gives the edited area a different first, even or last page, or takes it away again. */
export function toggleVariant(variant: Exclude<RunningVariant, 'default'>, on: boolean) {
  const { running } = useRunning.getState();
  const { run } = useEditor.getState();
  if (!running) return;
  if (on) {
    run((t) =>
      enableHeaderVariant(t, {
        section: running.owner,
        area: running.area,
        variant,
        blocks: [emptyParagraph(t)],
      }),
    );
  } else {
    run((t) => removeHeaderVariant(t, { section: running.owner, area: running.area, variant }));
    if (running.variant === variant) {
      useRunning.setState({ running: { ...running, variant: 'default' } });
      useEditor.getState().setText(null);
    }
  }
}

/** Replaces the variant being edited with a copy of the default. */
export function copyFromDefault() {
  const { running } = useRunning.getState();
  const { template, run } = useEditor.getState();
  if (!running || !template || running.variant === 'default') return;
  const section = template.sections.findIndex((s) => s.id === running.section);
  const source = effectiveSet(template, section, running.area).default ?? [];
  run((t) =>
    enableHeaderVariant(t, {
      section: running.owner,
      area: running.area,
      variant: running.variant,
      blocks: renumber(source, newId(t)),
    }),
  );
  useEditor.getState().setText(null);
}

/** Removes the variant being edited and goes back to the body. */
export function removeVariant() {
  const { running } = useRunning.getState();
  if (!running) return;
  useEditor.getState().run((t) =>
    removeHeaderVariant(t, {
      section: running.owner,
      area: running.area,
      variant: running.variant,
    }),
  );
  leaveRunning();
}

/**
 * Links the page's section to the one before, or unlinks it keeping what it shows: its headers and
 * footers become copies of its own.
 */
export function setLinked(link: boolean) {
  const { running } = useRunning.getState();
  const { template, run } = useEditor.getState();
  if (!running || !template) return;
  const index = template.sections.findIndex((s) => s.id === running.section);
  const ok = run((t) => {
    if (link) return setLinkToPrevious(t, { section: running.section, link: true });
    let next = t;
    for (const area of ['header', 'footer'] as const) {
      const set = effectiveSet(t, index, area);
      for (const [variant, blocks] of Object.entries(set) as [RunningVariant, Block[] | null][]) {
        const copy = blocks && renumber(blocks, newId(next));
        next = enableHeaderVariant(next, { section: running.section, area, variant, blocks: copy });
      }
    }
    return setLinkToPrevious(next, { section: running.section, link: false });
  });
  if (!ok) return;
  // The section now holds (or no longer holds) what is edited.
  const after = useEditor.getState().template as TemplateDocument;
  const owner =
    after.sections[ownerOf(after, index, running.area, running.variant)]?.id ?? running.section;
  useRunning.setState({ running: { ...running, owner } });
  useEditor.getState().setText(null);
}

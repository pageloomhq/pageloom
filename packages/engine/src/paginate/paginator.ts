// Places boxes on pages. Only this module decides where pages break, and it records every
// decision. Item 2.2 adds keep-with-next, orphans, widows and the other flow options.
import type { Box } from '@pageloom/core';
import type { BreakOpportunity, KeepRules, LayoutBox } from '../contracts/layout';
import type {
  BreakDecision,
  BreakReason,
  Fragment,
  KeepIgnored,
  Page,
  PageVariants,
  PaginateContext,
  Paginator,
  RunningBox,
  SectionSetup,
} from '../contracts/pagination';
import { RenderError, renderError } from '../render/error';

export const MAX_PAGES = 10_000;
// Lengths are sums of fractions, which need not add up exactly.
const SLACK = 0.001;

/**
 * The header or footer of a page. `index` counts from the section's first page; even pages are
 * those with an even number in the document, which are the left-hand ones. `last` says the page is
 * the last of its section.
 */
export function variantFor(
  variants: PageVariants,
  index: number,
  firstPage = 0,
  last = false,
): RunningBox | undefined {
  if (last && variants.last !== undefined) return variants.last ?? undefined;
  if (index === 0 && variants.first !== undefined) return variants.first ?? undefined;
  // Pages are indexed from 0, so even-numbered pages have odd indexes.
  if ((firstPage + index) % 2 === 1 && variants.even !== undefined) {
    return variants.even ?? undefined;
  }
  return variants.default;
}

/**
 * The margins of a page: the first page of a section may have its own, and on mirrored pages the left
 * and right ones swap on the even pages, so that a gutter stays at the inner edge. Left and right add
 * up to the same on every page, which is what lets a section be laid out at one width.
 */
export function pageMargins(section: SectionSetup, index: number, firstPage = 0): Box {
  const { margins, firstPageMargins, mirrored } = section;
  const base = index === 0 && firstPageMargins ? firstPageMargins : margins;
  return mirrored && (firstPage + index) % 2 === 1
    ? { ...base, left: base.right, right: base.left }
    : base;
}

/** The room for content on a page of the section, or on it as the section's last page. */
export function contentArea(section: SectionSetup, index: number, firstPage = 0, last = false) {
  const { size, headerDistance, footerDistance } = section;
  const margins = pageMargins(section, index, firstPage);
  const header = variantFor(section.header, index, firstPage, last);
  const footer = variantFor(section.footer, index, firstPage, last);
  const top = Math.max(margins.top, header ? headerDistance + header.height : 0);
  const bottom =
    size.height - Math.max(margins.bottom, footer ? footerDistance + footer.height : 0);
  return { top, bottom };
}

function checkKeep({ id, keep }: LayoutBox): void {
  const unsupported = (name: keyof KeepRules) =>
    renderError('render.unsupported', id, `"${name}" is not supported yet.`);
  // A break to a column means something only inside a `columns` block (adr/0076).
  for (const name of ['breakBefore', 'breakAfter'] as const) {
    if (keep[name] === 'column') throw unsupported(name);
  }
}

type Forced = 'page' | 'oddPage' | 'evenPage';

/** The break that wins when two ask: one to an odd or even page over a plain one. */
const stronger = (a: Forced | undefined, b: Forced | undefined): Forced | undefined =>
  b === undefined || (b === 'page' && a !== undefined) ? a : b;

/**
 * A box that is nothing but a request: no height and nothing to show, with a break rule. It is not
 * placed. Its rule goes to the next box that is, so that a trailing break makes no empty page.
 */
const isRequest = ({ height, children, lines, keep }: LayoutBox): boolean =>
  height === 0 &&
  children.length === 0 &&
  !lines?.length &&
  (keep.breakBefore !== undefined ||
    keep.breakAfter !== undefined ||
    keep.breakBeforeIfLessThan !== undefined);

const repeatHeight = (rows: readonly LayoutBox[] = []) =>
  Math.max(0, ...rows.map((row) => row.y + row.height));

/** Counts the values up to `limit` in a list sorted from low to high. */
function countUpTo(sorted: readonly number[], limit: number): number {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((sorted[middle] as number) <= limit) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** Whether a break at a height leaves enough lines on both sides: the orphans above, the widows below. */
function lineCheck({ lines = [], keep }: LayoutBox): (at: number) => boolean {
  const { orphans = 1, widows = 1 } = keep;
  if (lines.length === 0 || (orphans <= 1 && widows <= 1)) return () => true;
  const bottoms = lines.map((line) => line.y + line.height).sort((a, b) => a - b);
  return (at) => {
    const before = countUpTo(bottoms, at + SLACK);
    return before >= orphans && bottoms.length - before >= widows;
  };
}

/** What a break at a height would leave too few of: lines at the top of the next page or the bottom of this. */
function shortOf(box: LayoutBox, at: number): 'orphans' | 'widows' | 'min-rows' {
  const { lines = [], keep } = box;
  if (!lineCheck(box)(at)) {
    const before = lines.filter((line) => line.y + line.height <= at + SLACK).length;
    return before < (keep.orphans ?? 1) ? 'orphans' : 'widows';
  }
  return 'min-rows';
}

/** Whether a break at a height leaves enough rows on both sides. Repeated rows do not count. */
function rowCheck({ children, repeat, keep }: LayoutBox): (at: number) => boolean {
  const repeated = new Set(repeat?.map((row) => row.id));
  const bottoms = children
    .filter((child) => child.kind === 'row' && !repeated.has(child.id))
    .map((row) => row.y + row.height)
    .sort((a, b) => a - b);
  if (bottoms.length === 0) return () => true;
  const { minRowsTop = 1, minRowsBottom = 1 } = keep;
  return (at) => {
    const before = countUpTo(bottoms, at + SLACK);
    return before >= minRowsBottom && bottoms.length - before >= minRowsTop;
  };
}

/** The least of a box that may stand on a page by itself: its whole height, or its first allowed part. */
function leastHead(box: LayoutBox): number {
  if (box.keep.keepTogether === true || box.keep.allowSplit === false) return box.height;
  const [rows, lines] = [rowCheck(box), lineCheck(box)];
  let least = box.height;
  const foot = box.breakFoot ?? 0;
  for (const { at, kind } of box.breaks) {
    // A row no page holds divides whatever the minimum rows (adr/0073).
    const kept = kind === 'inside-row' || rows(at);
    if (at > SLACK && at < box.height - SLACK && kept && lines(at)) {
      least = Math.min(least, at + foot);
    }
  }
  return least;
}

/**
 * How much room a box needs for what it must stay with: for boxes that keep with the next, their own
 * height and then, from the next, whatever starts it on the page. A forced break ends the chain.
 */
function roomWith(tree: readonly LayoutBox[], position: number): number {
  const box = tree[position] as LayoutBox;
  const after = (at: number): number => {
    const next = tree[at];
    if (!next || next.keep.breakBefore) return 0;
    return next.keep.keepWithNext ? next.height + after(at + 1) : leastHead(next);
  };
  return box.height + (box.keep.keepWithNext ? after(position + 1) : 0);
}

/**
 * The latest of the cheapest breaks that fit. `minimum` also asks for the minimum rows. A break
 * inside a row that costs anything is taken only where the box stands at the top of its page, so that
 * the row first moves to a page of its own (adr/0073).
 */
function chooseBreak(
  box: LayoutBox,
  room: number,
  minimum: boolean,
  top: boolean,
): BreakOpportunity | undefined {
  const rows = minimum ? rowCheck(box) : undefined;
  const lines = minimum ? lineCheck(box) : undefined;
  // A row no page holds divides whatever the minimum rows (adr/0073).
  const keepsRows =
    rows &&
    lines &&
    ((found: BreakOpportunity) =>
      (found.kind === 'inside-row' || rows(found.at)) && lines(found.at));
  // Rows the box adds under a break stand below it, in the same room (adr/0074).
  const below = room - (box.breakFoot ?? 0);
  let best: BreakOpportunity | undefined;
  for (const found of box.breaks) {
    const { at, cost } = found;
    if (!(at > SLACK && at < box.height - SLACK && at <= below + SLACK)) continue;
    if (keepsRows && !keepsRows(found)) continue;
    if (found.kind === 'inside-row' && cost > 0 && !top) continue;
    if (!best || cost < best.cost || (cost === best.cost && at > best.at)) best = found;
  }
  return best;
}

/** Whether everything on a page stands within the room. */
const within = (page: Page, room: { top: number; bottom: number }): boolean =>
  page.content.every(
    ({ box, repeat }) =>
      Math.min(box.y, ...(repeat ?? []).map((row) => row.y)) >= room.top - SLACK &&
      box.y + box.height <= room.bottom + SLACK,
  );

export function createPaginator(): Paginator {
  return {
    paginate(tree, section, ctx) {
      const decided: BreakDecision[] = [];
      const kept: KeepIgnored[] = [];
      let pages = breakAll(tree, section, ctx, decided, kept);
      // The last page may have its own header or footer, with other room (adr/0067). If what stands
      // on it does not fit that room, it is broken again as the last page; if it then still ends
      // there, it is. If not, the pages from it on are broken with only the room that both its own
      // header and footer and the last page's leave, so that whichever page turns out last fits.
      const final = pages.length - 1;
      const hasLast = section.header.last !== undefined || section.footer.last !== undefined;
      if (
        hasLast &&
        !within(pages[final] as Page, contentArea(section, final, ctx.firstPage, true))
      ) {
        pages = breakForLast(tree, section, ctx, decided, kept, final);
      }
      for (const decision of decided) ctx.record(decision);
      for (const found of kept) ctx.adjust?.(found);
      return pages;
    },
  };
}

/**
 * Breaks the boxes again when what stands on the last page, `final`, does not fit the room its own
 * header and footer leave (adr/0067).
 */
function breakForLast(
  tree: readonly LayoutBox[],
  section: SectionSetup,
  ctx: PaginateContext,
  decided: BreakDecision[],
  kept: KeepIgnored[],
  final: number,
): Page[] {
  const again = (near?: { from: number; room: 'last' | 'both' }) => {
    decided.length = 0;
    kept.length = 0;
    return breakAll(tree, section, ctx, decided, kept, near);
  };
  const orNothing = (attempt: () => Page[]): Page[] | undefined => {
    try {
      return attempt();
    } catch (error) {
      // Too little room for a box: another way may have more.
      if (error instanceof RenderError && error.errors[0]?.code === 'render.block_too_tall') return;
      throw error;
    }
  };
  // As the last page; it is, if it still ends there.
  const asLast = orNothing(() => again({ from: final, room: 'last' }));
  if (asLast?.length === final + 1) return asLast;
  const both = orNothing(() => again({ from: final, room: 'both' }));
  if (both) return both;
  // Even that room holds too little: what is on the pages stands as it did, and the last page has
  // nothing but its own header and footer.
  const pages = again();
  const index = ctx.firstPage + pages.length;
  if (index + 1 > MAX_PAGES) throw renderError('render.page_limit');
  const boxId = pages.at(-1)?.content.at(-1)?.box.id ?? section.id;
  decided.push({ page: index - 1, boxId, reason: 'last-page' });
  const { top, bottom } = contentArea(section, pages.length, ctx.firstPage, true);
  const { size } = section;
  pages.push({
    index,
    size: section.continuous ? { ...size, height: top + (size.height - bottom) } : size,
    content: [],
    underlay: [],
    overlay: [],
    numbering: { number: index + 1, label: String(index + 1), scope: section.numbering },
  });
  return pages;
}

/**
 * Breaks the boxes into pages. From the page `from` on, each has the room of a last page, or only the
 * room that both its own header and footer and the last page's leave.
 */
function breakAll(
  tree: readonly LayoutBox[],
  section: SectionSetup,
  { firstPage, split, notes }: PaginateContext,
  decided: BreakDecision[],
  kept: KeepIgnored[],
  near?: { from: number; room: 'last' | 'both' },
): Page[] {
  const ctx = {
    firstPage,
    split,
    notes,
    record: (decision: BreakDecision) => decided.push(decision),
    adjust: (found: KeepIgnored) => kept.push(found),
  };
  const areaOf = (index: number) => {
    const own = contentArea(section, index, firstPage);
    if (!near || index < near.from) return own;
    const last = contentArea(section, index, firstPage, true);
    if (near.room === 'last') return last;
    return { top: Math.max(own.top, last.top), bottom: Math.min(own.bottom, last.bottom) };
  };
  const { size, numbering } = section;
  const pages: Page[] = [];
  let content: Fragment[] = [];
  let area = areaOf(0);
  let cursor = area.top;

  // Footnotes (adr/0128): taken out of the flow, and set at the foot of the page that shows their
  // number, under a rule. A note too long for its page goes on at the foot of the next.
  const noteBoxes = new Map<string, LayoutBox>();
  let rule: LayoutBox | undefined;
  const flow = tree.filter((box) => {
    if (notes?.ids.has(box.id)) noteBoxes.set(box.id, box);
    else if (notes?.rule !== undefined && box.id === notes.rule) rule = box;
    else return true;
    return false;
  });
  const ruleHeight = rule?.height ?? 0;
  let foot: { box: LayoutBox; continues: boolean; continued: boolean }[] = [];
  // The rests of divided notes, which go on at the next foot.
  const tails = new WeakSet<LayoutBox>();
  let footHeight = 0;
  /** Notes, or their rests, that wait for the next page, in order. */
  let carried: LayoutBox[] = [];
  const callsOf = new WeakMap<LayoutBox, { y: number; id: string }[]>();
  /** The notes whose numbers a box shows, with where the line of each ends. */
  const callsIn = (box: LayoutBox): { y: number; id: string }[] => {
    if (noteBoxes.size === 0) return [];
    let found = callsOf.get(box);
    if (found) return found;
    const calls: { y: number; id: string }[] = [];
    const walk = (inner: LayoutBox, dy: number) => {
      for (const line of inner.lines ?? []) {
        for (const { target } of line.links ?? []) {
          if ('blockId' in target && noteBoxes.has(target.blockId)) {
            calls.push({ y: dy + line.y + line.height, id: target.blockId });
          }
        }
      }
      for (const child of inner.children) walk(child, dy + child.y);
    };
    walk(box, 0);
    found = calls.filter((call, i) => calls.findIndex((c) => c.id === call.id) === i);
    callsOf.set(box, found);
    return found;
  };
  /** The room the notes of `calls` take at the foot of this page. */
  // The last note may be divided, so only its first lines need to share the page with its call.
  const footNeed = (calls: readonly { id: string }[]): number => {
    const notes = calls.flatMap(({ id }) => {
      const note = noteBoxes.get(id);
      return note && !placedNotes.has(id) ? [note] : [];
    });
    if (notes.length === 0) return 0;
    const last = notes[notes.length - 1] as LayoutBox;
    let height = notes.slice(0, -1).reduce((sum, note) => sum + note.height, 0) + headOf(last);
    // Behind a waiting note, a new note waits too, so its call needs no room here.
    if (carried.length > 0) height = 0;
    return height > 0 && foot.length === 0 ? height + ruleHeight : height;
  };
  /** The least of a note that may stand on a page: its first lines, as many as its orphans. */
  const headOf = (note: LayoutBox): number => {
    const lines = note.lines ?? [];
    const orphans = Math.max(1, note.keep.orphans ?? 1);
    if (lines.length <= orphans + Math.max(1, note.keep.widows ?? 1)) return note.height;
    const line = lines[orphans - 1] as { y: number; height: number };
    return Math.min(note.height, line.y + line.height);
  };
  const placedNotes = new Set<string>();
  /**
   * Sets a note at the foot of this page. One that does not fit is divided, with at least its first
   * lines here, or goes whole to the next page if none fit.
   */
  const addNote = (note: LayoutBox, most = Number.POSITIVE_INFINITY) => {
    const rest = Math.min(
      most,
      area.bottom - cursor - footHeight - (foot.length === 0 ? ruleHeight : 0),
    );
    if (note.height <= rest + SLACK) {
      if (foot.length === 0) footHeight += ruleHeight;
      foot.push({ box: note, continues: false, continued: tails.has(note) });
      footHeight += note.height;
      return;
    }
    const at = rest > 0 ? chooseBreak(note, rest, true, false) : undefined;
    if (at) {
      const [head, tail] = ctx.split(note, at);
      if (head.height <= rest + SLACK && tail.height < note.height) {
        if (foot.length === 0) footHeight += ruleHeight;
        foot.push({ box: head, continues: true, continued: tails.has(note) });
        footHeight += head.height;
        tails.add(tail);
        carried.push(tail);
        return;
      }
    }
    if (content.length === 0 && foot.length === 0) {
      throw renderError('render.block_too_tall', note.id, 'A footnote does not fit a page.');
    }
    ctx.record({ page: ctx.firstPage + pages.length, boxId: note.id, reason: 'overflow' });
    carried.push(note);
  };
  const addNotes = (calls: readonly { id: string }[]) => {
    for (const { id } of calls) {
      const note = noteBoxes.get(id);
      if (!note || placedNotes.has(id)) continue;
      placedNotes.add(id);
      // Notes keep their order: none goes before one that waits.
      if (carried.length > 0) carried.push(note);
      else addNote(note);
    }
  };
  /** The rest of a note from the page before, first at the foot of this one. */
  // While text is still to come, the rest of a note takes at most half the page, so the text goes on.
  let flowing = true;
  const startFoot = () => {
    const waiting = carried;
    carried = [];
    const most = flowing ? (area.bottom - area.top) / 2 - footHeight : Number.POSITIVE_INFINITY;
    for (const note of waiting) {
      if (carried.length > 0) carried.push(note);
      else addNote(note, most);
    }
  };

  const endPage = () => {
    if (foot.length > 0) {
      const left = pageMargins(section, pages.length, ctx.firstPage).left;
      // On a roll the notes follow the text; on a page they stand at its foot.
      let y = section.continuous ? cursor : area.bottom - footHeight;
      if (rule) {
        // Above the rest of a note from the page before, the rule runs the full width.
        const margins = pageMargins(section, pages.length, ctx.firstPage);
        const width = foot[0]?.continued ? size.width - margins.left - margins.right : rule.width;
        content.push({ box: { ...rule, x: left + rule.x, y, width }, continues: false });
        y += rule.height;
      }
      for (const { box, continues } of foot) {
        content.push({ box: { ...box, x: left + box.x, y }, continues });
        y += box.height;
      }
      if (section.continuous) cursor = y;
      foot = [];
      footHeight = 0;
    }
    const index = ctx.firstPage + pages.length;
    const number = index + 1;
    pages.push({
      index,
      // A roll is as long as what is on it, and its foot margin and footer.
      size: section.continuous ? { ...size, height: cursor + (size.height - area.bottom) } : size,
      content,
      underlay: [],
      overlay: [],
      numbering: { number, label: String(number), scope: numbering },
    });
    if (index + 1 > MAX_PAGES) throw renderError('render.page_limit');
    content = [];
    area = areaOf(pages.length);
    cursor = area.top;
    startFoot();
  };
  const breakPage = (boxId: string, reason: BreakReason, at?: BreakOpportunity) => {
    ctx.record({ page: ctx.firstPage + pages.length, boxId, reason, ...(at && { at }) });
    endPage();
  };

  const place = (box: LayoutBox, continued: boolean, continues: boolean) => {
    const rows = continued ? box.repeat : undefined;
    const left = pageMargins(section, pages.length, ctx.firstPage).left + box.x;
    const repeat = rows?.map((row) => ({ ...row, x: left + row.x, y: cursor + row.y }));
    const y = cursor + repeatHeight(rows);
    content.push({
      box: { ...box, x: left, y },
      continues,
      ...(repeat && { repeat }),
    });
    cursor = y + box.height;
  };

  const ignored = (box: LayoutBox, rule: KeepIgnored['rule']) =>
    ctx.adjust({ blockId: box.source.blockId, rule, page: ctx.firstPage + pages.length });
  /** The sheet number counts from 1: an odd page is one with an even index. */
  const startOn = (kind: Forced, boxId: string, reason: BreakReason) => {
    if (content.length > 0) breakPage(boxId, reason);
    const wanted = kind === 'oddPage' ? 0 : kind === 'evenPage' ? 1 : undefined;
    // The only blank page there is: the one a break to an odd or even page asks for.
    if (wanted !== undefined && (ctx.firstPage + pages.length) % 2 !== wanted) {
      ctx.record({ page: ctx.firstPage + pages.length, boxId, reason: 'blank-page' });
      endPage();
    }
  };
  // What breaks earlier boxes asked for, which the next box that is placed carries out.
  let force: { kind: Forced; boxId: string; reason: BreakReason } | undefined;
  let ifLess: number | 'content' | undefined;
  /** Boxes anchored to the foot of the last page, which wait for it. */
  const atLast: LayoutBox[] = [];

  for (const [position, first] of flow.entries()) {
    checkKeep(first);
    // A roll has no foot of a page to anchor to.
    const anchor = section.continuous ? undefined : first.keep.anchor;
    if (anchor === 'bottomOfLastPage') {
      atLast.push(first);
      continue;
    }
    const own = first.keep.breakBefore as Forced | undefined;
    const after = first.keep.breakAfter as Forced | undefined;
    if (isRequest(first)) {
      const kind = stronger(own, after);
      if (kind) {
        const wins = stronger(force?.kind, kind) === kind;
        if (wins || !force) force = { kind, boxId: first.id, reason: 'break-before' };
      }
      ifLess = first.keep.breakBeforeIfLessThan ?? ifLess;
      continue;
    }
    if (own || force) {
      const kind = stronger(force?.kind, own) as Forced;
      const asked = own && stronger(force?.kind, own) === own ? undefined : force;
      startOn(kind, asked?.boxId ?? first.id, asked?.reason ?? 'break-before');
    }
    force = undefined;
    const less = first.keep.breakBeforeIfLessThan ?? ifLess;
    ifLess = undefined;
    if (less !== undefined && content.length > 0) {
      const full = area.bottom - area.top;
      const needed = less === 'content' ? Math.min(first.height, full) : less;
      if (area.bottom - cursor < needed - SLACK) breakPage(first.id, 'break-if-less-than');
    }
    if (anchor === 'bottomOfPage') {
      // It stands at the foot of the page it falls on, and the rest of the page flows above it.
      while (first.height > area.bottom - cursor + SLACK) {
        if (content.length === 0) {
          const detail = 'It is anchored to the foot of a page, and does not fit one.';
          throw renderError('render.block_too_tall', first.id, detail);
        }
        breakPage(first.id, 'overflow');
      }
      const left = pageMargins(section, pages.length, ctx.firstPage).left + first.x;
      content.push({
        box: { ...first, x: left, y: area.bottom - first.height },
        continues: false,
      });
      area = { ...area, bottom: area.bottom - first.height };
      if (after) force = { kind: after, boxId: first.id, reason: 'break-after' };
      continue;
    }
    let box = first;
    let continued = false;
    for (;;) {
      const room =
        area.bottom - footHeight - cursor - repeatHeight(continued ? box.repeat : undefined);
      // A box that keeps with the next goes to a new page if that would not follow it. Nothing is
      // moved from the top of a page, which would not help.
      if (
        box.keep.keepWithNext &&
        !continued &&
        content.length > 0 &&
        box.height <= room + SLACK &&
        roomWith(flow, position) > room + SLACK
      ) {
        breakPage(box.id, 'keep-with-next');
        continue;
      }
      if (
        box.keep.keepWithNext &&
        !continued &&
        content.length === 0 &&
        box.height <= room + SLACK &&
        roomWith(flow, position) > room + SLACK
      ) {
        // At the top of a page, so moving it would not help.
        ignored(box, 'keepWithNext');
      }
      const calls = callsIn(box);
      if (box.height + footNeed(calls) <= room + SLACK) {
        place(box, continued, false);
        addNotes(calls);
        break;
      }
      const empty = content.length === 0 && foot.length === 0;
      const whole = box.keep.keepTogether === true || box.keep.allowSplit === false;
      // A break leaves room for the notes of the lines above it.
      const withNotes = (minimum: boolean, top: boolean): BreakOpportunity | undefined => {
        let within = room;
        for (let tries = 0; tries < 16; tries++) {
          const found = chooseBreak(box, within, minimum, top);
          if (!found) return undefined;
          const need = footNeed(calls.filter(({ y }) => y <= found.at + SLACK));
          if (found.at + need <= room + SLACK) return found;
          if (room - need >= within - SLACK) return undefined;
          within = room - need;
        }
        return undefined;
      };
      let at = whole ? undefined : withNotes(true, empty);
      if (!at && empty && box.height <= room + SLACK && calls.length > 0) {
        // Its notes are too long for the page: it stands here, and they go on at the next foot.
        place(box, continued, false);
        addNotes(calls);
        break;
      }
      if (!at && empty) {
        // A later page may have more room, with a smaller header or footer.
        const next = areaOf(pages.length + 1);
        const later = next.bottom - next.top;
        const needed = box.height + repeatHeight(continued ? box.repeat : undefined);
        if (later > area.bottom - area.top && needed <= later + SLACK) {
          breakPage(box.id, whole ? 'keep-together' : 'overflow');
          continue;
        }
        // No page holds it: it is divided even if it should stay whole or keep more rows.
        const kept = chooseBreak(box, room, true, empty);
        at = kept ?? chooseBreak(box, room, false, empty);
        // Said once, for the first part: the rest of a divided box is not a new decision.
        if (at && !continued && (whole || !kept)) {
          const short = shortOf(box, at.at);
          ignored(box, whole ? 'keepTogether' : short === 'min-rows' ? 'minRows' : short);
        }
      }
      if (at) {
        const [head, tail] = ctx.split(box, at);
        // Without this a plugin could make the same page for ever.
        if (!(tail.height < box.height && head.height <= room + SLACK)) {
          throw renderError('render.block_too_tall', box.id, 'The split made no progress.');
        }
        place(head, continued, true);
        addNotes(callsIn(head));
        breakPage(box.id, 'overflow', at);
        box = tail;
        continued = true;
      } else if (empty) {
        throw renderError('render.block_too_tall', box.id);
      } else if (content.length === 0) {
        // Only the rest of a note stands on this page: the box starts on the next.
        breakPage(box.id, 'overflow');
      } else if (whole) {
        breakPage(box.id, 'keep-together');
      } else {
        // A break would fit if it did not have to keep the minimum rows.
        const short = chooseBreak(box, room, false, empty);
        breakPage(box.id, short ? shortOf(box, short.at) : 'overflow');
      }
    }
    if (after) force = { kind: after, boxId: first.id, reason: 'break-after' };
  }
  if (atLast.length > 0) {
    // They stand together at the foot of the last page, on a new one if there is no room.
    const total = atLast.reduce((sum, box) => sum + box.height, 0);
    if (total > area.bottom - footHeight - cursor + SLACK) {
      if (content.length > 0) breakPage(atLast[0]?.id ?? '', 'overflow');
      if (total > area.bottom - footHeight - cursor + SLACK) {
        const detail = 'What is anchored to the foot of the last page does not fit one page.';
        throw renderError('render.block_too_tall', atLast[0]?.id, detail);
      }
    }
    const left = pageMargins(section, pages.length, ctx.firstPage).left;
    let y = area.bottom - footHeight - total;
    for (const box of atLast) {
      content.push({ box: { ...box, x: left + box.x, y }, continues: false });
      y += box.height;
    }
    cursor = area.bottom;
  }
  flowing = false;
  if (content.length > 0 || foot.length > 0 || pages.length === 0) endPage();
  // The rest of a note goes on, on pages of its own.
  while (carried.length > 0 || foot.length > 0) endPage();
  return pages;
}

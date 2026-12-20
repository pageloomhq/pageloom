// The render report: what a layout did, for repro bundles, request logs and the layout inspector (adr/0059).
import type { PageloomError } from '@pageloom/core';
import type { DesignIssue } from '../check/design-check';
import type { KeepIgnored } from '../contracts/pagination';

export type Stage = 'resolve' | 'layout' | 'paginate' | 'displayList' | 'write';

/** Something the engine changed to make the document fit, which the template did not ask for (adr/0059, 0065). */
export type ReportAdjustment =
  | {
      /** Text set smaller than its style says, to fit its box. */
      kind: 'text-shrunk';
      blockId: string;
      /** The share of its own size the text was shrunk to; the smallest, if the block was laid out more than once. */
      scale: number;
    }
  | {
      /** Text taller than its box, which it overflows: even at the smallest size it may shrink to, or with none. */
      kind: 'text-overflow';
      blockId: string;
      /** Points by which it is taller than the box; the most, if the block was laid out more than once. */
      by: number;
    }
  | {
      /** A keep rule that no page could honour, so the paginator went against it. */
      kind: 'keep-ignored';
      blockId: string;
      rule: KeepIgnored['rule'];
      /** Index of the page, in the document, where it was ignored. */
      page: number;
    }
  | {
      /** A table row taller than a page, divided between the lines of its cells (adr/0073). */
      kind: 'row-split';
      blockId: string;
      /** Index of the page, in the document, at whose foot it was divided. */
      page: number;
    };

/**
 * Everything but `timings` is a function of the template, data, resources, options and engine version, so it is
 * the same every time and may be kept in a repro bundle. Not reported yet, because the engine does not yet
 * make them: images scaled to fit, which a picture too big for a page refuses instead (adr/0065).
 */
export interface RenderReport {
  engine: { version: string; profile: string };
  counts: {
    sections: number;
    pages: number;
    /** Blocks laid out, running blocks counted once. */
    blocks: number;
    /** Characters of text the blocks show, counted as the document was checked. */
    characters: number;
    images: number;
    pdfPages: number;
    fonts: number;
  };
  /** The font files the document uses. */
  fonts: { id: string; bytes: number; sha256?: string }[];
  /** The language the template was shown in (adr/0173), when it names or was given one. */
  language?: string;
  /** Fonts used in place of those asked for, conditions fonts set, and the linter's warnings. */
  warnings: PageloomError[];
  adjustments: ReportAdjustment[];
  /** What the design check found, when it was asked for (adr/0161). */
  design?: DesignIssue[];
  /**
   * Milliseconds in each stage, summed over the document, as the host's `clock` measured them. The engine never
   * reads the clock, so there are none unless a clock is given; they differ from run to run.
   */
  timings?: Partial<Record<Stage, number>>;
}

interface ReportInput {
  engine: RenderReport['engine'];
  counts: RenderReport['counts'];
  fonts: { id: string; data: Uint8Array; sha256?: string }[];
  language?: string;
  warnings: PageloomError[];
  shrunk: ReadonlyMap<string, number>;
  overflowed: ReadonlyMap<string, number>;
  kept: readonly KeepIgnored[];
  /** The tables whose rows were divided, and the page at whose foot each was. */
  rowSplits: readonly { blockId: string; page: number }[];
  timings?: Partial<Record<Stage, number>>;
}

export function buildReport({
  fonts,
  shrunk,
  overflowed,
  kept,
  rowSplits,
  timings,
  ...rest
}: ReportInput): RenderReport {
  return {
    ...rest,
    fonts: fonts.map(({ id, data, sha256 }) => ({
      id,
      bytes: data.length,
      ...(sha256 !== undefined && { sha256 }),
    })),
    adjustments: adjustmentsOf(shrunk, overflowed, kept, rowSplits),
    ...(timings && { timings }),
  };
}

const KINDS = ['text-shrunk', 'text-overflow', 'keep-ignored', 'row-split'];

/** In an order that does not depend on how the document was laid out: by block, kind and page. */
function adjustmentsOf(
  shrunk: ReadonlyMap<string, number>,
  overflowed: ReadonlyMap<string, number>,
  kept: readonly KeepIgnored[],
  rowSplits: ReportInput['rowSplits'],
): ReportAdjustment[] {
  const found: ReportAdjustment[] = [
    ...[...shrunk].map(([blockId, scale]) => ({ kind: 'text-shrunk' as const, blockId, scale })),
    ...[...overflowed].map(([blockId, by]) => ({ kind: 'text-overflow' as const, blockId, by })),
    ...kept.map((one) => ({ kind: 'keep-ignored' as const, ...one })),
    ...rowSplits.map((one) => ({ kind: 'row-split' as const, ...one })),
  ];
  const order = (a: ReportAdjustment, b: ReportAdjustment) => {
    if (a.blockId !== b.blockId) return a.blockId < b.blockId ? -1 : 1;
    if (a.kind !== b.kind) return KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind);
    const [pa, pb] = ['page' in a ? a.page : 0, 'page' in b ? b.page : 0];
    return pa - pb;
  };
  return found.sort(order);
}

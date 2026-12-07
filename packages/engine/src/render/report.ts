// The render report: what a layout did, for repro bundles, request logs and the layout inspector (adr/0059).
import type { PageloomError } from '@pageloom/core';

export type Stage = 'resolve' | 'layout' | 'paginate' | 'displayList' | 'write';

/** Something the engine changed to make the document fit, which the template did not ask for. */
export interface ReportAdjustment {
  /** Text set smaller than its style says, to fit its box. */
  kind: 'text-shrunk';
  blockId: string;
  /** The share of its own size the text was shrunk to; the smallest, if the block was laid out more than once. */
  scale: number;
}

/**
 * Everything but `timings` is a function of the template, data, resources, options and engine version, so it is
 * the same every time and may be kept in a repro bundle. Not reported yet, because the engine does not yet
 * notice them: keep rules that were ignored (2.2), images scaled to fit (2.2), and text that overflows its box.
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
  /** Fonts used in place of those asked for, conditions fonts set, and the linter's warnings. */
  warnings: PageloomError[];
  adjustments: ReportAdjustment[];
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
  warnings: PageloomError[];
  shrunk: ReadonlyMap<string, number>;
  timings?: Partial<Record<Stage, number>>;
}

export function buildReport({ fonts, shrunk, timings, ...rest }: ReportInput): RenderReport {
  return {
    ...rest,
    fonts: fonts.map(({ id, data, sha256 }) => ({
      id,
      bytes: data.length,
      ...(sha256 !== undefined && { sha256 }),
    })),
    adjustments: [...shrunk]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([blockId, scale]) => ({ kind: 'text-shrunk' as const, blockId, scale })),
    ...(timings && { timings }),
  };
}

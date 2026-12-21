// Vertical text in a canvas frame (adr/0227): the paragraph is set across, at the frame's height,
// and the box turned a quarter clockwise, so that its first line is the rightmost column, read top
// to bottom. Han, kana, Hangul and full-width forms are then turned back to stand upright, one
// character at a time; other text stays on its side.
import type { GlyphRun } from '@pageloom/display-list';
import { GROUP_BOX_TYPE, type LayoutBox, type LineBox } from '@pageloom/engine';

/** Characters that stand on their side even among upright ones: brackets, the long vowel mark. */
const SIDEWAYS = new Set([
  0x3008, 0x3009, 0x300a, 0x300b, 0x300c, 0x300d, 0x300e, 0x300f, 0x3010, 0x3011, 0x3014, 0x3015,
  0x3016, 0x3017, 0x3018, 0x3019, 0x301a, 0x301b, 0x301c, 0x30fc, 0xff08, 0xff09, 0xff3b, 0xff3d,
  0xff5b, 0xff5d, 0xff5e, 0xff5f, 0xff60, 0xff0d, 0xff1c, 0xff1e,
]);

/** Ranges whose characters stand upright in vertical text (Unicode Vertical_Orientation U or Tu). */
const UPRIGHT: readonly [number, number][] = [
  [0x1100, 0x11ff],
  [0x2e80, 0x2fff],
  [0x3000, 0x303f],
  [0x3040, 0x30ff],
  [0x3100, 0x31ff],
  [0x3200, 0x33ff],
  [0x3400, 0x4dbf],
  [0x4e00, 0x9fff],
  [0xa960, 0xa97f],
  [0xac00, 0xd7ff],
  [0xf900, 0xfaff],
  [0xfe10, 0xfe1f],
  [0xfe30, 0xfe4f],
  [0xff00, 0xffef],
  [0x1f000, 0x1faff],
  [0x20000, 0x3ffff],
];

export function isUpright(code: number): boolean {
  if (SIDEWAYS.has(code)) return false;
  return UPRIGHT.some(([from, to]) => code >= from && code <= to);
}

/**
 * Punctuation that sits in the lower left of its square across, and in the upper right in
 * vertical text: moved there by these shares of the size, right and up.
 */
const CORNER = new Set([0x3001, 0x3002, 0xff0c, 0xff0e]);
const CORNER_SHIFT = { right: 0.55, up: 0.6 };

/** Where an upright character's square is centred, from the baseline, as a share of the size. */
const SQUARE_MIDDLE = 0.38;

/** A run's clusters: each one's first glyph and the text it draws. */
function clustersOf(run: GlyphRun) {
  const out: { from: number; to: number; text: string; upright: boolean }[] = [];
  const offsets = [...new Set(run.clusters)].sort((a, b) => a - b);
  const textOf = (offset: number) => {
    const next = offsets.find((o) => o > offset) ?? run.text.length;
    return run.text.slice(offset, next);
  };
  let i = 0;
  while (i < run.glyphs.length) {
    const cluster = run.clusters[i] as number;
    let j = i + 1;
    while (j < run.glyphs.length && run.clusters[j] === cluster) j++;
    const text = textOf(cluster);
    out.push({ from: i, to: j, text, upright: isUpright(text.codePointAt(0) ?? 0) });
    i = j;
  }
  return out;
}

/** Glyphs `from` to `to` of a run, with only their text, in reading order. */
function slice(run: GlyphRun, from: number, to: number, dx = 0, dy = 0): GlyphRun {
  const clusters = run.clusters.slice(from, to);
  const low = Math.min(...clusters);
  const high = Math.max(...clusters);
  const ends = [...new Set(run.clusters)].sort((a, b) => a - b);
  const end = ends.find((o) => o > high) ?? run.text.length;
  return {
    ...run,
    text: run.text.slice(low, end),
    glyphs: run.glyphs.slice(from, to),
    x: run.x.slice(from, to).map((x) => x + dx),
    y: run.y.slice(from, to).map((y) => y + dy),
    clusters: clusters.map((c) => c - low),
  };
}

/**
 * The paragraph's box, set across at the frame's height, turned into the frame: upright characters
 * move to boxes of their own, each turned back about the middle of its square.
 */
export function turned(
  content: LayoutBox,
  frame: { x: number; y: number; w: number; h: number },
): LayoutBox {
  const uprights: LayoutBox[] = [];
  const lines = (content.lines ?? []).map((line): LineBox => {
    const runs: GlyphRun[] = [];
    for (const run of line.runs) {
      // The upright ones in a left-to-right run; text set right to left stays on its side.
      const parts = run.direction === 'ltr' ? clustersOf(run) : [];
      if (!parts.some((part) => part.upright)) {
        runs.push(run);
        continue;
      }
      let side = -1;
      const flush = (to: number) => {
        if (side >= 0) runs.push(slice(run, side, to));
        side = -1;
      };
      for (const part of parts) {
        if (!part.upright) {
          if (side < 0) side = part.from;
          continue;
        }
        flush(part.from);
        const left = run.x[part.from] as number;
        const square = run.size;
        // Within the turned-back box, right and up are right and up on the page.
        const corner = CORNER.has(part.text.codePointAt(0) ?? 0);
        const dx = corner ? CORNER_SHIFT.right * square : 0;
        const dy = corner ? -CORNER_SHIFT.up * square : 0;
        const middle = line.baseline - SQUARE_MIDDLE * square;
        uprights.push({
          id: `${content.id}~${uprights.length}`,
          type: GROUP_BOX_TYPE,
          kind: 'inline',
          x: left,
          y: line.y,
          width: square,
          height: line.height,
          rotation: { degrees: -90, centre: { x: square / 2, y: middle } },
          lines: [
            {
              y: 0,
              height: line.height,
              baseline: line.baseline,
              runs: [slice(run, part.from, part.to, dx - left, dy)],
              start: line.start,
              end: line.end,
            },
          ],
          children: [],
          breaks: [],
          keep: {},
          source: content.source,
        });
      }
      flush(run.glyphs.length);
    }
    // The editor's map of the line no longer matches its runs.
    const { map: _, ...rest } = line;
    return { ...rest, runs };
  });
  const across = { w: frame.h, h: frame.w };
  return {
    id: `${content.id}~vertical`,
    type: GROUP_BOX_TYPE,
    kind: 'block',
    x: frame.x,
    y: frame.y,
    width: frame.w,
    height: frame.h,
    children: [
      {
        ...content,
        x: (frame.w - across.w) / 2,
        y: (frame.h - across.h) / 2,
        width: across.w,
        height: across.h,
        rotation: { degrees: 90, centre: { x: across.w / 2, y: across.h / 2 } },
        lines,
        children: [...content.children, ...uprights],
      },
    ],
    breaks: [],
    keep: { allowSplit: false },
    source: content.source,
  };
}

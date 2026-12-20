// Small data graphics (adr/0179): a progress bar, a sparkline, a star rating and a KPI figure. Each
// reads one number (a sparkline a list), and is laid out and drawn as charts are.
import type { GlyphRun, PathData } from '@pageloom/display-list';
import { type MeasureContext, RenderError, renderError, type ValueReader } from '@pageloom/engine';
import type { ChartBlock, ChartProps } from './index';
import { type ChartContent, colorAt, GRID, labeller, paintOf, rect, type Shape } from './parts';

export const GRAPHIC_KINDS = ['progress', 'sparkline', 'rating', 'kpi'] as const;
export type GraphicKind = (typeof GRAPHIC_KINDS)[number];

export const isGraphic = (kind: string): kind is GraphicKind =>
  (GRAPHIC_KINDS as readonly string[]).includes(kind);

/** Heights when none is set, in points. */
export const GRAPHIC_HEIGHT: Record<GraphicKind, number> = {
  progress: 12,
  sparkline: 24,
  rating: 14,
  kpi: 56,
};

const MOST_POINTS = 1000;
const MOST_STARS = 10;
const UP = '#16a34a';
const DOWN = '#dc2626';

/** The number at a path, or nothing when the data has none there. */
function numberAt(values: ValueReader, path: string, anyText = false): number | null {
  try {
    const value = values.number(path);
    return value === null ? null : Number(value.toString());
  } catch (error) {
    const code = error instanceof RenderError ? error.errors[0]?.code : undefined;
    // A KPI shows any text; only a number gets a change beside it.
    if (code === 'data.required' || (anyText && code?.startsWith('data.'))) return null;
    throw error;
  }
}

function textAt(values: ValueReader, path: string): string {
  try {
    return values.text(path);
  } catch (error) {
    if (error instanceof RenderError && error.errors[0]?.code === 'data.required') return '';
    throw error;
  }
}

/** A sparkline's numbers: a list of numbers, or of items with the first value field. */
function pointsOf(block: ChartBlock, values: ValueReader, field: string): (number | null)[] {
  let raw: readonly unknown[];
  try {
    raw = values.list(block.binding);
  } catch (error) {
    if (error instanceof RenderError && error.errors[0]?.code === 'data.required') return [];
    throw error;
  }
  if (raw.length > MOST_POINTS) {
    throw renderError('render.chart', block.id, `At most ${MOST_POINTS} points.`);
  }
  const readers = values.eachItem(block.binding);
  return raw.map((item, i) => {
    if (typeof item === 'number') return Number.isFinite(item) ? item : null;
    if (item === null) return null;
    const reader = readers[i];
    return reader ? numberAt(reader, field) : null;
  });
}

/** The change from `compare` to the value, as a signed percentage. */
export function changeText(value: number, compare: number): string {
  if (compare === 0) return '';
  const change = Math.round(((value - compare) / Math.abs(compare)) * 1000) / 10;
  return `${change > 0 ? '+' : change < 0 ? '−' : ''}${Math.abs(change)}%`;
}

/** The ten corners of a star, from its top, clockwise. */
function starPoints(cx: number, cy: number, r: number): [number, number][] {
  return Array.from({ length: 10 }, (_, k) => {
    const radius = k % 2 === 0 ? r : r * 0.42;
    const angle = (k * Math.PI) / 5;
    return [cx + radius * Math.sin(angle), cy - radius * Math.cos(angle)];
  });
}

const polygon = (points: [number, number][]): PathData => ({
  segments: [
    ...points.map(([x, y], i) => [i === 0 ? 'M' : 'L', x, y] as ['M' | 'L', number, number]),
    ['Z'],
  ],
});

export function graphicWidth(
  block: ChartBlock,
  props: ChartProps,
  height: number,
  room: number,
): number {
  if (block.kind !== 'rating') return room;
  const stars = Math.min(MOST_STARS, Math.max(1, Math.round(props.max ?? 5)));
  return Math.min(room, stars * height * 1.15);
}

/** Every text a graphic sets, for its fonts. */
export function graphicTexts(block: ChartBlock, values: ValueReader, props: ChartProps): string[] {
  if (block.kind === 'kpi')
    return [props.title ?? '', textAt(values, block.binding), '+−.%0123456789'];
  if (block.kind === 'progress') return ['0123456789%'];
  return [];
}

export function drawGraphic(
  block: ChartBlock & { kind: GraphicKind },
  ctx: MeasureContext,
  props: ChartProps,
  width: number,
  height: number,
): ChartContent {
  const shapes: Shape[] = [];
  const runs: GlyphRun[] = [];
  const text = labeller(block, ctx, runs);
  const fill = colorAt(props, 0);
  switch (block.kind) {
    case 'progress': {
      const low = props.min ?? 0;
      const high = props.max ?? 100;
      const value = numberAt(ctx.values, block.binding) ?? low;
      const share = Math.min(1, Math.max(0, (value - low) / (high - low)));
      let bar = width;
      if (props.showValue) {
        const size = Math.max(5, Math.min(height * 0.8, 10));
        const shown = `${Math.round(share * 100)}%`;
        const room = text.width('100%', size) + 4;
        bar = Math.max(1, width - room);
        text.put(shown, size, width, (height - size * 1.3) / 2, 'end');
      }
      shapes.push({ path: rect(0, 0, bar, height), fill: GRID });
      if (share > 0) shapes.push({ path: rect(0, 0, bar * share, height), fill });
      break;
    }
    case 'sparkline': {
      const points = pointsOf(block, ctx.values, props.values[0] ?? 'value');
      const known = points.filter((v): v is number => v !== null);
      if (known.length === 0) break;
      const low = props.min ?? Math.min(...known);
      const high = props.max ?? Math.max(...known);
      const span = high - low || 1;
      const pad = 2;
      const step = points.length > 1 ? (width - 2 * pad) / (points.length - 1) : 0;
      const yOf = (v: number) =>
        pad + (1 - (Math.min(high, Math.max(low, v)) - low) / span) * (height - 2 * pad);
      const segments: PathData['segments'] = [];
      let last: [number, number] | undefined;
      points.forEach((v, i) => {
        if (v === null) {
          last = undefined;
          return;
        }
        const point: [number, number] = [pad + step * i, yOf(v)];
        segments.push([last ? 'L' : 'M', point[0], point[1]]);
        last = point;
      });
      shapes.push({ path: { segments }, stroke: { paint: fill, width: 1 } });
      const end = [...points.entries()].reverse().find(([, v]) => v !== null);
      if (end) {
        const [i, v] = end as [number, number];
        shapes.push({ path: rect(pad + step * i - 1.5, yOf(v) - 1.5, 3, 3), fill });
      }
      break;
    }
    case 'rating': {
      const stars = Math.min(MOST_STARS, Math.max(1, Math.round(props.max ?? 5)));
      const value = Math.round((numberAt(ctx.values, block.binding) ?? 0) * 2) / 2;
      const gold = props.colors ? fill : paintOf('#f59e0b');
      const r = height / 2;
      for (let i = 0; i < stars; i++) {
        const cx = r + i * height * 1.15;
        const corners = starPoints(cx, r + r * 0.08, r);
        shapes.push({ path: polygon(corners), fill: GRID });
        if (value >= i + 1) shapes.push({ path: polygon(corners), fill: gold });
        else if (value >= i + 0.5) {
          // The left half: from the bottom notch round to the top point.
          shapes.push({
            path: polygon(corners.slice(5).concat([corners[0] as [number, number]])),
            fill: gold,
          });
        }
      }
      break;
    }
    case 'kpi': {
      const label = props.title ?? '';
      const small = Math.max(6, Math.min(10, height * 0.18));
      const big = Math.max(8, height * (label ? 0.45 : 0.6));
      let y = 0;
      if (label) {
        text.put(label, small, 0, 0);
        y = small * 1.35;
      }
      const shown = textAt(ctx.values, block.binding);
      text.put(shown, big, 0, y);
      const value = numberAt(ctx.values, block.binding, true);
      const compare =
        props.compare === undefined ? null : numberAt(ctx.values, props.compare, true);
      if (value !== null && compare !== null) {
        const change = changeText(value, compare);
        if (change) {
          const up = value > compare;
          const paint = paintOf(up ? UP : DOWN);
          const at = text.width(shown, big) + small;
          const mid = y + big * 0.75;
          const s = small * 0.7;
          shapes.push({
            path: polygon(
              up
                ? [
                    [at, mid],
                    [at + s, mid],
                    [at + s / 2, mid - s * 0.85],
                  ]
                : [
                    [at, mid - s * 0.85],
                    [at + s, mid - s * 0.85],
                    [at + s / 2, mid],
                  ],
            ),
            fill: paint,
          });
          text.put(change, small, at + s + 3, mid - small * 1.05, 'start', paint);
        }
      }
      break;
    }
  }
  return { shapes, runs };
}

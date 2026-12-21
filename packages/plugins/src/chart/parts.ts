import type { Format } from '@pageloom/core';
import {
  type Color,
  type GlyphRun,
  type Paint,
  type PathData,
  parseColor,
} from '@pageloom/display-list';
import { type MeasureContext, RenderError, type ValueReader } from '@pageloom/engine';
import { textContent } from '../shared/runs';
import type { ChartBlock, ChartProps } from './index';

export interface Shape {
  path: PathData;
  fill?: Paint;
  stroke?: { paint: Paint; width: number };
}

/** What a chart box is drawn from, from its top-left corner. */
export interface ChartContent {
  shapes: Shape[];
  runs: GlyphRun[];
}

export const PALETTE = [
  '#2563eb',
  '#f59e0b',
  '#10b981',
  '#ef4444',
  '#8b5cf6',
  '#06b6d4',
  '#ec4899',
  '#84cc16',
];
export const INK: Paint = { kind: 'solid', color: [0.25, 0.25, 0.25] };
export const GRID: Paint = { kind: 'solid', color: [0.85, 0.85, 0.85] };
/** The text at a field of an item, in a format if one is given, or nothing when it has none. */
export function textAt(reader: ValueReader, path: string, format?: Format): string {
  try {
    return reader.text(path, format);
  } catch (error) {
    if (error instanceof RenderError && error.errors[0]?.code === 'data.required') return '';
    throw error;
  }
}

/** A number for an axis label: whole, or to two places without trailing zeros. */
export function axisText(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  if (Math.abs(rounded) >= 1e15) return rounded.toExponential(2);
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

/** Ends and step of a value axis with round numbers, about `count` steps. */
export function niceAxis(low: number, high: number, count = 4) {
  if (low === high) {
    high = low === 0 ? 1 : low + Math.abs(low);
  }
  const raw = (high - low) / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 2.5, 5, 10].find((f) => f * power >= raw) ?? 10) * power;
  return { low: Math.floor(low / step) * step, high: Math.ceil(high / step) * step, step };
}

export const paintOf = (hex: string): Paint => ({
  kind: 'solid',
  color: (parseColor(hex) ?? [0, 0, 0]) as Color,
});

export const rect = (x: number, y: number, w: number, h: number): PathData => ({
  segments: [['M', x, y], ['L', x + w, y], ['L', x + w, y + h], ['L', x, y + h], ['Z']],
});

export const line = (x1: number, y1: number, x2: number, y2: number): PathData => ({
  segments: [
    ['M', x1, y1],
    ['L', x2, y2],
  ],
});

/** Sets texts in the block's font and places them. */
export function labeller(block: ChartBlock, ctx: MeasureContext, runs: GlyphRun[]) {
  const content = (text: string, size: number) =>
    textContent([{ r: 'text', text }], { ...ctx.style, size }, ctx, block.id);
  return {
    width: (text: string, size: number) => (text ? ctx.text.measure(content(text, size)).max : 0),
    /** Puts the text with its top-left corner, or its top-centre or top-right, at (x, y). */
    put(
      text: string,
      size: number,
      x: number,
      y: number,
      align: 'start' | 'centre' | 'end' = 'start',
      paint: Paint = INK,
    ) {
      if (!text) return;
      const set = content(text, size);
      const width = ctx.text.measure(set).max;
      const left = align === 'start' ? x : align === 'centre' ? x - width / 2 : x - width;
      const first = ctx.text.layout(set, Number.MAX_SAFE_INTEGER).lines[0];
      if (!first) return;
      for (const run of first.runs) {
        runs.push({
          ...run,
          color: paint,
          x: run.x.map((v) => v + left),
          y: run.y.map((v) => v + y + first.y),
        });
      }
    },
  };
}

export function seriesNames(props: ChartProps): string[] {
  return props.values.map((field, i) => props.names?.[i] ?? field);
}

export const colorAt = (props: ChartProps, i: number) =>
  paintOf(props.colors?.[i % props.colors.length] ?? (PALETTE[i % PALETTE.length] as string));

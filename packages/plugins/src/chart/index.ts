// Charts from a list in the data (adr/0178): bar, line and pie, drawn as vectors with their labels
// set in the template's fonts. Layout works out every shape and label; draw only emits them.
import { type BuiltInBlock, Decimal, type Format, type JsonValue } from '@pageloom/core';
import { type GlyphRun, type PathData, parseColor } from '@pageloom/display-list';
import {
  type BlockPlugin,
  checkFormat,
  formatValue,
  type MeasureContext,
  RenderError,
  renderError,
  type ValueReader,
} from '@pageloom/engine';
import { Type } from '@sinclair/typebox';
import { issue } from '../shared/issues';
import {
  drawGraphic,
  GRAPHIC_HEIGHT,
  GRAPHIC_KINDS,
  type GraphicKind,
  graphicTexts,
  graphicWidth,
  isGraphic,
} from './graphics';
import {
  axisText,
  type ChartContent,
  colorAt,
  GRID,
  INK,
  labeller,
  line,
  niceAxis,
  rect,
  type Shape,
  seriesNames,
  textAt,
} from './parts';

export { axisText, type ChartContent, niceAxis } from './parts';

export type ChartBlock = Extract<BuiltInBlock, { t: 'chart' }>;

/** The settings a chart reads from `props`; every one has a default. */
export interface ChartProps {
  /** The field of each item that names it (the category). */
  label: string;
  /** The fields of each item that hold the numbers, one series each; a pie uses the first. */
  values: string[];
  /** The series' names in the legend; else the field names. */
  names?: string[];
  /** In points. */
  height: number;
  /** Colours as `#rrggbb`, one per series (a pie: one per slice); else a built-in set. */
  colors?: string[];
  title?: string;
  /** What a screen reader says of the chart; else its kind and title. */
  alt?: string;
  /** A legend; by default for a pie and for more than one series. */
  legend?: boolean;
  /** The value axis's ends; by default from the data and zero. */
  min?: number;
  max?: number;
  /** A KPI's earlier number, by data path: the change is shown beside the value. */
  compare?: string;
  /** A progress bar's percentage beside it. */
  showValue?: boolean;
  /** Bars of one item on top of each other, negative ones below zero (adr/0232). */
  stacked?: boolean;
  /** How the value axis shows its numbers: number, integer, currency or percent (adr/0232). */
  axisFormat?: Format;
  /** How each item's label is shown, such as a date (adr/0232). */
  labelFormat?: Format;
}

/** The formats a value axis can show its numbers in. */
const AXIS_FORMATS = new Set(['number', 'integer', 'currency', 'percent']);

const KINDS = ['bar', 'line', 'pie', ...GRAPHIC_KINDS] as const;
const MOST_ITEMS = 1000;
const MOST_SERIES = 8;
const PROP_NAMES = new Set([
  'label',
  'values',
  'names',
  'height',
  'colors',
  'title',
  'alt',
  'legend',
  'min',
  'max',
  'compare',
  'showValue',
  'stacked',
  'axisFormat',
  'labelFormat',
]);

export const chartSchema = Type.Object({}, { additionalProperties: true });

const isStrings = (value: JsonValue | undefined, most: number): value is string[] =>
  Array.isArray(value) &&
  value.length <= most &&
  value.every((v) => typeof v === 'string' && v.length > 0 && v.length <= 200);

/** The props with their defaults; validate has already refused anything malformed. */
export function propsOf(block: ChartBlock): ChartProps {
  const raw = block.props ?? {};
  const strings = (key: string) => (isStrings(raw[key], 1000) ? (raw[key] as string[]) : undefined);
  const text = (key: string) => (typeof raw[key] === 'string' ? (raw[key] as string) : undefined);
  const num = (key: string) =>
    typeof raw[key] === 'number' && Number.isFinite(raw[key]) ? (raw[key] as number) : undefined;
  const names = strings('names');
  const colors = strings('colors');
  const title = text('title');
  const alt = text('alt');
  const min = num('min');
  const max = num('max');
  return {
    label: text('label') ?? 'label',
    values: strings('values') ?? ['value'],
    height: num('height') ?? (isGraphic(block.kind) ? GRAPHIC_HEIGHT[block.kind] : 200),
    ...(names && { names }),
    ...(colors && { colors }),
    ...(title !== undefined && { title }),
    ...(alt !== undefined && { alt }),
    ...(typeof raw.legend === 'boolean' && { legend: raw.legend }),
    ...(min !== undefined && { min }),
    ...(max !== undefined && { max }),
    ...(text('compare') !== undefined && { compare: text('compare') as string }),
    ...(raw.showValue === true && { showValue: true }),
    ...(raw.stacked === true && { stacked: true }),
    ...(isFormat(raw.axisFormat) && { axisFormat: raw.axisFormat }),
    ...(isFormat(raw.labelFormat) && { labelFormat: raw.labelFormat }),
  };
}

/** A format by name or with options; checked in full by `checkFormat`. */
function isFormat(value: JsonValue | undefined): value is Format & JsonValue {
  if (typeof value === 'string') return true;
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    typeof value.type === 'string'
  );
}

const typeOf = (format: Format) => (typeof format === 'string' ? format : format.type);

function propIssues(block: ChartBlock, path: string) {
  const at = `${path}.props`;
  const found = [];
  const bad = (key: string, detail: string) =>
    found.push(issue('render.chart', `${at}.${key}`, detail));
  if (!(KINDS as readonly string[]).includes(block.kind)) {
    found.push(
      issue(
        'render.chart',
        `${path}.kind`,
        'Use bar, line, pie, progress, sparkline, rating or kpi.',
      ),
    );
  }
  const raw = block.props ?? {};
  for (const key of Object.keys(raw)) if (!PROP_NAMES.has(key)) bad(key, 'Not a chart setting.');
  if (raw.showValue !== undefined && typeof raw.showValue !== 'boolean') {
    bad('showValue', 'true or false.');
  }
  for (const key of ['label', 'title', 'alt', 'compare']) {
    if (raw[key] !== undefined && typeof raw[key] !== 'string') bad(key, 'A text.');
  }
  if (
    raw.values !== undefined &&
    (!isStrings(raw.values, MOST_SERIES) || raw.values.length === 0)
  ) {
    bad('values', `One to ${MOST_SERIES} field names.`);
  }
  for (const key of ['names', 'colors']) {
    if (raw[key] !== undefined && !isStrings(raw[key], MOST_ITEMS)) bad(key, 'A list of texts.');
  }
  for (const color of isStrings(raw.colors, MOST_ITEMS) ? raw.colors : []) {
    if (color.length !== 7 || !color.startsWith('#') || !parseColor(color)) {
      bad('colors', `${color} is not #rrggbb.`);
    }
  }
  const { height, min, max, legend } = raw;
  if (height !== undefined && !(typeof height === 'number' && height >= 6 && height <= 2000)) {
    bad('height', '6 to 2,000 points.');
  }
  for (const [key, value] of [
    ['min', min],
    ['max', max],
  ] as const) {
    if (value !== undefined && !(typeof value === 'number' && Number.isFinite(value))) {
      bad(key, 'A number.');
    }
  }
  if (typeof min === 'number' && typeof max === 'number' && !(min < max)) {
    bad('max', 'Larger than min.');
  }
  if (legend !== undefined && typeof legend !== 'boolean') bad('legend', 'true or false.');
  if (raw.stacked !== undefined && typeof raw.stacked !== 'boolean')
    bad('stacked', 'true or false.');
  if (raw.stacked === true && block.kind !== 'bar') bad('stacked', 'Only bar charts stack.');
  for (const key of ['axisFormat', 'labelFormat'] as const) {
    const value = raw[key];
    if (value === undefined) continue;
    if (!isFormat(value)) {
      bad(key, 'A format, such as "number" or { "type": "currency", "currency": "EUR" }.');
      continue;
    }
    if (key === 'axisFormat' && !AXIS_FORMATS.has(typeOf(value))) {
      bad(key, 'number, integer, currency or percent.');
      continue;
    }
    try {
      checkFormat(value, `${at}.${key}`);
    } catch (error) {
      if (!(error instanceof RenderError)) throw error;
      bad(key, error.errors[0]?.message ?? 'Not a format.');
    }
  }
  return found;
}

interface Item {
  label: string;
  values: (number | null)[];
}

function itemsOf(block: ChartBlock, values: ValueReader, props: ChartProps): Item[] {
  // No list yet (a chart just added, data still to come) draws an empty chart.
  let readers: readonly ValueReader[];
  try {
    readers = values.eachItem(block.binding);
  } catch (error) {
    if (error instanceof RenderError && error.errors[0]?.code === 'data.required') return [];
    throw error;
  }
  if (readers.length > MOST_ITEMS) {
    throw renderError('render.chart', block.id, `At most ${MOST_ITEMS} items.`);
  }
  return readers.map((reader) => ({
    label: textAt(reader, props.label, props.labelFormat),
    values: props.values.map((field) => {
      const value = reader.number(field);
      return value === null ? null : Number(value.toString());
    }),
  }));
}

/** A pie slice from angle a to b (radians, clockwise from the top), as Bézier arcs. */
function slice(cx: number, cy: number, r: number, a: number, b: number): PathData {
  const point = (t: number): [number, number] => [cx + r * Math.sin(t), cy - r * Math.cos(t)];
  const segments: PathData['segments'] = [
    ['M', cx, cy],
    ['L', ...point(a)],
  ];
  const parts = Math.max(1, Math.ceil((b - a) / (Math.PI / 2)));
  const span = (b - a) / parts;
  const k = (4 / 3) * Math.tan(span / 4) * r;
  for (let i = 0; i < parts; i++) {
    const s = a + i * span;
    const e = s + span;
    const [sx, sy] = point(s);
    const [ex, ey] = point(e);
    segments.push([
      'C',
      sx + k * Math.cos(s),
      sy + k * Math.sin(s),
      ex - k * Math.cos(e),
      ey - k * Math.sin(e),
      ex,
      ey,
    ]);
  }
  segments.push(['Z']);
  return { segments };
}

function drawChart(block: ChartBlock, ctx: MeasureContext, width: number): ChartContent {
  const props = propsOf(block);
  const items = itemsOf(block, ctx.values, props);
  const shapes: Shape[] = [];
  const runs: GlyphRun[] = [];
  const text = labeller(block, ctx, runs);
  const size = Math.max(6, Math.min(10, ctx.style.size * 0.8));
  const lineHeight = size * 1.3;
  let top = 0;
  if (props.title) {
    text.put(props.title, size * 1.2, width / 2, 0, 'centre');
    top = size * 1.2 * 1.5;
  }
  const height = props.height;
  const pie = block.kind === 'pie';
  const legendNames = pie ? items.map((item) => item.label) : seriesNames(props);
  const legend = props.legend ?? (pie || props.values.length > 1);
  let bottom = height;
  if (legend && legendNames.length > 0) {
    // Swatch and name, left to right, wrapping onto more rows.
    const rows: { name: string; i: number; x: number }[][] = [[]];
    let x = 0;
    legendNames.forEach((name, i) => {
      const w = size + 4 + text.width(name, size) + 12;
      if (x + w > width && x > 0) {
        rows.push([]);
        x = 0;
      }
      (rows[rows.length - 1] as { name: string; i: number; x: number }[]).push({ name, i, x });
      x += w;
    });
    bottom = height - rows.length * lineHeight;
    rows.forEach((row, r) => {
      const y = bottom + r * lineHeight + (lineHeight - size) / 2;
      for (const { name, i, x: at } of row) {
        shapes.push({
          path: rect(at, y + size * 0.1, size * 0.8, size * 0.8),
          fill: colorAt(props, i),
        });
        text.put(name, size, at + size + 4, y - size * 0.15);
      }
    });
    bottom -= size * 0.5;
  }
  if (pie) {
    const values = items.map((item) => item.values[0] ?? 0);
    if (values.some((v) => v < 0)) {
      throw renderError('render.chart', block.id, 'A pie cannot show negative values.');
    }
    const total = values.reduce((sum, v) => sum + v, 0);
    const r = Math.max(0, Math.min(width, bottom - top) / 2 - 2);
    const cx = width / 2;
    const cy = top + (bottom - top) / 2;
    let angle = 0;
    values.forEach((value, i) => {
      if (!(total > 0) || value === 0) return;
      const end = angle + (value / total) * Math.PI * 2;
      shapes.push({
        path: slice(cx, cy, r, angle, end),
        fill: colorAt(props, i),
        stroke: { paint: { kind: 'solid', color: [1, 1, 1] }, width: 0.75 },
      });
      angle = end;
    });
    return { shapes, runs };
  }

  // Bar and line: a value axis on the left, categories along the bottom. Stacked bars reach the
  // sums of each item's positive values and of its negative ones.
  const all = props.stacked
    ? items.flatMap((item) => {
        const present = item.values.filter((v): v is number => v !== null);
        return [
          present.filter((v) => v > 0).reduce((sum, v) => sum + v, 0),
          present.filter((v) => v < 0).reduce((sum, v) => sum + v, 0),
        ];
      })
    : items.flatMap((item) => item.values).filter((v): v is number => v !== null);
  const tickText = axisLabeller(block, props);
  const axis = niceAxis(
    props.min ?? Math.min(0, ...all),
    props.max ?? Math.max(0, ...all, props.min !== undefined ? props.min + 1 : 0),
  );
  const low = props.min ?? axis.low;
  const high = props.max ?? axis.high;
  const ticks: number[] = [];
  for (let v = axis.low; v <= axis.high + axis.step / 2; v += axis.step) {
    if (v >= low - 1e-9 && v <= high + 1e-9) ticks.push(v);
  }
  const axisWidth = Math.max(...ticks.map((v) => text.width(tickText(v), size))) + 4;
  const left = axisWidth;
  const plotBottom = bottom - lineHeight;
  const plotTop = top + size / 2;
  const plotWidth = Math.max(1, width - left);
  const plotHeight = Math.max(1, plotBottom - plotTop);
  const yOf = (v: number) =>
    plotBottom - ((Math.min(high, Math.max(low, v)) - low) / (high - low)) * plotHeight;
  for (const v of ticks) {
    const y = yOf(v);
    shapes.push({ path: line(left, y, width, y), stroke: { paint: GRID, width: 0.5 } });
    text.put(tickText(v), size, left - 4, y - size * 0.6, 'end');
  }
  const slot = plotWidth / Math.max(1, items.length);
  // Labels that do not fit their slot are shown every n-th.
  const widest = Math.max(0, ...items.map((item) => text.width(item.label, size)));
  const every = Math.max(1, Math.ceil((widest + 4) / slot));
  items.forEach((item, i) => {
    if (i % every === 0)
      text.put(item.label, size, left + slot * (i + 0.5), plotBottom + 2, 'centre');
  });
  const zero = yOf(Math.max(low, Math.min(high, 0)));
  if (block.kind === 'bar' && props.stacked) {
    const bar = slot * 0.6;
    items.forEach((item, i) => {
      const x = left + slot * i + (slot - bar) / 2;
      let above = 0;
      let below = 0;
      item.values.forEach((value, s) => {
        if (value === null || value === 0) return;
        const from = value > 0 ? above : below;
        const to = from + value;
        if (value > 0) above = to;
        else below = to;
        const [y1, y2] = [yOf(from), yOf(to)];
        shapes.push({
          path: rect(x, Math.min(y1, y2), bar, Math.abs(y1 - y2)),
          fill: colorAt(props, s),
          // A thin white edge between the parts of a stack.
          stroke: { paint: { kind: 'solid', color: [1, 1, 1] }, width: 0.5 },
        });
      });
    });
  } else if (block.kind === 'bar') {
    const series = props.values.length;
    const group = slot * 0.7;
    const bar = group / series;
    items.forEach((item, i) => {
      item.values.forEach((value, s) => {
        if (value === null) return;
        const x = left + slot * i + (slot - group) / 2 + bar * s;
        const y = yOf(value);
        shapes.push({
          path: rect(x, Math.min(y, zero), bar, Math.abs(zero - y)),
          fill: colorAt(props, s),
        });
      });
    });
  } else {
    props.values.forEach((_, s) => {
      const points = items
        .map((item, i) => ({ v: item.values[s], x: left + slot * (i + 0.5) }))
        .filter((p): p is { v: number; x: number } => p.v !== null && p.v !== undefined);
      if (points.length === 0) return;
      const paint = colorAt(props, s);
      shapes.push({
        path: {
          segments: points.map((p, i) =>
            i === 0 ? (['M', p.x, yOf(p.v)] as const) : (['L', p.x, yOf(p.v)] as const),
          ) as PathData['segments'],
        },
        stroke: { paint, width: 1.5 },
      });
      for (const p of points) {
        const d = 1.75;
        shapes.push({ path: rect(p.x - d, yOf(p.v) - d, d * 2, d * 2), fill: paint });
      }
    });
  }
  shapes.push({ path: line(left, zero, width, zero), stroke: { paint: INK, width: 0.75 } });
  return { shapes, runs };
}

/** The value axis's numbers as text: in the chart's format, else plainly (adr/0232). */
function axisLabeller(block: ChartBlock, props: ChartProps): (value: number) => string {
  const format = props.axisFormat;
  if (format === undefined) return axisText;
  const path = `${block.id}.props.axisFormat`;
  // Steps are added up, so a tick can be 0.30000000000000004: rounded before it is shown.
  return (value) => formatValue(Decimal.fromNumber(Math.round(value * 1e9) / 1e9), format, path);
}

/** Every text the chart sets, so its fonts are loaded for them. */
function textsOf(block: ChartBlock, values: ValueReader): string[] {
  const props = propsOf(block);
  if (isGraphic(block.kind)) return graphicTexts(block, values, props).filter((t) => t !== '');
  const items = itemsOf(block, values, props);
  // A formatted axis can show a currency sign, separators or a percent sign.
  const tick = axisLabeller(block, props);
  return [
    props.title ?? '',
    ...seriesNames(props),
    ...items.map((item) => item.label),
    '0123456789.-e+',
    ...(props.axisFormat === undefined ? [] : [tick(-1234567.89), tick(0.5)]),
  ].filter((t) => t !== '');
}

export const chart: BlockPlugin<ChartBlock, ChartContent> = {
  apiVersion: 1,
  type: 'chart',
  version: 1,
  schema: chartSchema,
  defaults: { kind: 'bar', binding: 'items' },
  validate: (block, { path }) => propIssues(block, path),
  dataPaths: (block) => {
    const compare = propsOf(block).compare;
    return compare === undefined ? [block.binding] : [block.binding, compare];
  },
  resources: (block, _data, values) =>
    textsOf(block, values).map((text) => ({ kind: 'text' as const, text })),
  measure(block) {
    if (block.kind === 'rating') {
      const props = propsOf(block);
      const wide = graphicWidth(block, props, props.height, Number.MAX_SAFE_INTEGER);
      return { min: wide, max: wide };
    }
    return isGraphic(block.kind) ? { min: 40, max: 200 } : { min: 60, max: 400 };
  },
  layout(block, ctx, room) {
    const props = propsOf(block);
    const graphic = isGraphic(block.kind);
    const width = graphic ? graphicWidth(block, props, props.height, room) : room;
    const content = graphic
      ? drawGraphic(block as ChartBlock & { kind: GraphicKind }, ctx, props, width, props.height)
      : drawChart(block, ctx, width);
    return {
      id: block.id,
      type: block.t,
      kind: 'atomic',
      x: 0,
      y: 0,
      width,
      height: props.height,
      content,
      children: [],
      breaks: [],
      keep: {},
      source: { blockId: block.id, path: block.id },
    };
  },
  draw({ content }, { origin, emit }) {
    if (!content) return;
    const { x, y } = origin;
    for (const shape of content.shapes) {
      emit({
        op: 'path',
        path: {
          ...shape.path,
          segments: shape.path.segments.map((s) => {
            if (s[0] === 'Z') return s;
            if (s[0] === 'C')
              return ['C', s[1] + x, s[2] + y, s[3] + x, s[4] + y, s[5] + x, s[6] + y];
            return [s[0], s[1] + x, s[2] + y];
          }),
        },
        ...(shape.fill && { fill: shape.fill }),
        ...(shape.stroke && { stroke: shape.stroke }),
      });
    }
    for (const run of content.runs) {
      emit({
        op: 'text',
        run: { ...run, x: run.x.map((v) => v + x), y: run.y.map((v) => v + y) },
      });
    }
  },
  tags: () => 'Figure',
  alt(block) {
    const props = propsOf(block);
    const kind = isGraphic(block.kind) ? block.kind : `${block.kind} chart`;
    return props.alt?.trim() || `${kind}${props.title ? `: ${props.title}` : ''}`;
  },
};

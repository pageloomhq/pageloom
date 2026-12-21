// Fillable form fields (adr/0176): a box the reader of the PDF types into, ticks or picks from. The
// engine draws the box and lays out the starting value; the PDF writer makes the field over it.
import type { BuiltInBlock, Run } from '@pageloom/core';
import {
  FORM_FIELD_KINDS,
  type FormFieldKind,
  type FormFieldSpec,
  type GlyphRun,
  type Paint,
  type PathSegment,
} from '@pageloom/display-list';
import {
  type BlockPlugin,
  type LineBox,
  type MeasureContext,
  RenderError,
  type ValueReader,
} from '@pageloom/engine';
import { Type } from '@sinclair/typebox';
import { issue } from '../shared/issues';
import { textContent } from '../shared/runs';
import { captionOf, type Signed, signedAt, strokeSegments } from './signed';

export type FieldBlock = Extract<BuiltInBlock, { t: 'signature' | 'formField' }>;

/** What a field box is drawn from. */
export interface FieldContent {
  field: Omit<FormFieldSpec, 'lines'>;
  /** The starting value, laid out inside the padding, from the top of the box. */
  lines: LineBox[];
  /** A signature given (adr/0221): its strokes, drawn in the room above the caption. */
  signed?: { strokes?: number[][]; inkHeight: number };
  /** A radio group's buttons (adr/0231): each a square from the box's top left, and its label. */
  buttons?: { option: number; x: number; y: number; size: number; label: LineBox[] }[];
}

const CAPTION: Paint = { kind: 'solid', color: [0.33, 0.33, 0.33] };
/** The ink of a signature given. */
const INK: Paint = { kind: 'solid', color: [0.08, 0.16, 0.45] };

/** Room between the box's edge and its text. */
export const PADDING = 2;
/** Room between a radio group's rows, and between a button and its label (adr/0231). */
const RADIO_GAP = 4;
const radioRow = (size: number) => Math.max(size * 1.25, size + 2) + RADIO_GAP;
const MOST_OPTIONS = 500;
const BORDER: Paint = { kind: 'solid', color: [0.55, 0.55, 0.55] };

export const formFieldSchema = Type.Object({}, { additionalProperties: true });

/** The kind a block makes; undefined for one that is not a kind. */
export function kindOf(block: FieldBlock): FormFieldKind | undefined {
  if (block.t === 'signature') return 'signature';
  const kind = block.kind ?? 'text';
  return kind !== 'signature' && (FORM_FIELD_KINDS as readonly string[]).includes(kind)
    ? (kind as FormFieldKind)
    : undefined;
}

/** A PDF field name is one part of a dotted name, so the data path's dots become underscores. */
export const fieldName = (path: string) => path.replaceAll('.', '_');

/** The value at the field's path; nothing there leaves the field empty, as a form starts. */
function startingText(values: ValueReader, path: string): string | undefined {
  try {
    return values.text(path);
  } catch (error) {
    if (error instanceof RenderError && error.errors[0]?.code === 'data.required') return undefined;
    throw error;
  }
}

const sizeOf = (block: FieldBlock, ctx: MeasureContext) => block.fontSize ?? ctx.style.size;

/** The box's height: as set, else one line, four lines, a square or room to sign. */
function heightOf(block: FieldBlock, kind: FormFieldKind, size: number): number {
  if (block.height !== undefined) return block.height;
  const line = size * 1.25 + 2 * PADDING;
  if (kind === 'multiline') return size * 1.25 * 4 + 2 * PADDING;
  if (kind === 'checkbox') return size + 2;
  if (kind === 'radio') {
    const count = block.options?.length ?? 1;
    return count <= 1 ? size + 2 : count * radioRow(size) - RADIO_GAP;
  }
  if (kind === 'signature') return Math.max(36, line * 2.5);
  return line;
}

/**
 * The lines of a signature given: the typed name large in the room above, fitted to the width, and
 * the caption small at the foot of the box.
 */
function signedLines(
  signed: Signed,
  block: FieldBlock,
  ctx: Parameters<BlockPlugin<FieldBlock, FieldContent>['layout']>[1],
  size: number,
  width: number,
  height: number,
): { lines: LineBox[]; inkHeight: number } {
  const inner = Math.max(1, width - 2 * PADDING);
  const line = (text: string, at: number, color?: Paint) => {
    const style = { ...ctx.style, size: at, ...(color && { color }) };
    const content = textContent([{ r: 'text', text }], style, ctx, block.id);
    return ctx.text.layout(content, Number.MAX_SAFE_INTEGER).lines[0] as LineBox;
  };
  const captionText = captionOf(signed);
  const captionSize = Math.max(5, size * 0.6);
  const caption = line(captionText, captionSize, CAPTION);
  const inkHeight = Math.max(0, height - 2 * PADDING - caption.height);
  const lines: LineBox[] = [{ ...caption, y: inkHeight }];
  if (signed.typed !== undefined) {
    // As large as the room allows, at most twice the text size, and no wider than the box.
    let at = Math.min(size * 2, inkHeight * 0.7);
    const style = { ...ctx.style, size: at };
    const wide = ctx.text.measure(
      textContent([{ r: 'text', text: signed.typed }], style, ctx, block.id),
    ).max;
    if (wide > inner) at = (at * inner) / wide;
    const typed = line(signed.typed, Math.max(1, at), INK);
    lines.unshift({ ...typed, y: Math.max(0, (inkHeight - typed.height) / 2) });
  }
  return { lines, inkHeight };
}

/** A circle as four curves. */
function circle(cx: number, cy: number, r: number): PathSegment[] {
  const k = r * 0.5523;
  return [
    ['M', cx + r, cy],
    ['C', cx + r, cy + k, cx + k, cy + r, cx, cy + r],
    ['C', cx - k, cy + r, cx - r, cy + k, cx - r, cy],
    ['C', cx - r, cy - k, cx - k, cy - r, cx, cy - r],
    ['C', cx + k, cy - r, cx + r, cy - k, cx + r, cy],
    ['Z'],
  ];
}

const moved = (run: GlyphRun, dx: number, dy: number): GlyphRun => ({
  ...run,
  x: run.x.map((x) => x + dx),
  y: run.y.map((y) => y + dy),
});

function makeField(kind: FormFieldKind) {
  const plugin: BlockPlugin<FieldBlock, FieldContent> = {
    apiVersion: 1,
    type: kind === 'signature' ? 'signature' : 'formField',
    version: 1,
    schema: formFieldSchema,
    defaults: { field: 'field' },
    validate(block, { path }) {
      const found = [];
      const own = kindOf(block);
      if (own === undefined) {
        found.push(
          issue(
            'render.form_field',
            `${path}.kind`,
            'Use text, multiline, checkbox, choice or radio.',
          ),
        );
      }
      const options = block.options ?? [];
      if (own === 'choice' && options.length === 0) {
        found.push(issue('render.form_field', `${path}.options`, 'A choice field needs choices.'));
      }
      if (own === 'radio' && options.length === 0) {
        found.push(issue('render.form_field', `${path}.options`, 'Radio buttons need choices.'));
      }
      if (own === 'radio' && new Set(options).size !== options.length) {
        found.push(issue('render.form_field', `${path}.options`, 'Each choice once.'));
      }
      if (own !== 'choice' && own !== 'radio' && options.length > 0) {
        found.push(
          issue('render.form_field', `${path}.options`, 'Only a choice field has choices.'),
        );
      }
      if (options.length > MOST_OPTIONS) {
        found.push(
          issue('render.form_field', `${path}.options`, `At most ${MOST_OPTIONS} choices.`),
        );
      }
      if (block.fontSize !== undefined && !(block.fontSize >= 4 && block.fontSize <= 72)) {
        found.push(issue('render.form_field', `${path}.fontSize`, 'Text of 4 to 72 points.'));
      }
      if (fieldName(block.field).length > 200) {
        found.push(
          issue('render.form_field', `${path}.field`, 'A name of at most 200 characters.'),
        );
      }
      return found;
    },
    dataPaths: (block) => (block.t === 'signature' ? [] : [block.field]),
    // The starting value is set in the template's fonts, which are loaded for its characters.
    resources(block, _data, values) {
      const kind = kindOf(block);
      if (kind === 'signature') {
        // A signature given is set in the template's fonts too (adr/0221).
        const signed = signedAt(values, block.field, block.id);
        const text = signed && `${signed.typed ?? ''} ${captionOf(signed)}`;
        return text ? [{ kind: 'text', text }] : [];
      }
      // A group's labels; a lone button (one choice) has none.
      if (kind === 'radio') {
        const options = block.options ?? [];
        return options.length > 1 ? [{ kind: 'text', text: options.join(' ') }] : [];
      }
      if (kind === undefined || kind === 'checkbox') return [];
      const value = startingText(values, block.field);
      return value ? [{ kind: 'text', text: value }] : [];
    },
    measure(block, ctx) {
      const own = kindOf(block) ?? 'text';
      const square = own === 'checkbox' || (own === 'radio' && (block.options?.length ?? 0) <= 1);
      const wide = block.width ?? (square ? heightOf(block, own, sizeOf(block, ctx)) : 0);
      return { min: wide, max: wide };
    },
    layout(block, ctx, room) {
      const kind = kindOf(block) ?? 'text';
      const size = sizeOf(block, ctx);
      const height = heightOf(block, kind, size);
      const square = kind === 'checkbox' || (kind === 'radio' && (block.options?.length ?? 0) <= 1);
      const width = Math.min(room, block.width ?? (square ? height : room));
      const label = block.label ?? block.field;
      const field: FieldContent['field'] = {
        name: fieldName(block.field),
        kind,
        label,
        ...(block.required && { required: true }),
        ...(block.readOnly && { readOnly: true }),
        ...(block.maxLength !== undefined && { maxLength: block.maxLength }),
        ...(block.fontSize !== undefined && { fontSize: block.fontSize }),
        ...(block.options && (kind === 'choice' || kind === 'radio') && { options: block.options }),
      };
      let buttons: FieldContent['buttons'];
      let lines: LineBox[] = [];
      let signedContent: FieldContent['signed'];
      if (kind === 'signature') {
        const signed = signedAt(ctx.values, block.field, block.id);
        if (signed) {
          const made = signedLines(signed, block, ctx, size, width, height);
          lines = made.lines;
          signedContent = {
            inkHeight: made.inkHeight,
            ...(signed.strokes && { strokes: signed.strokes }),
          };
        }
      } else if (kind === 'checkbox') {
        if (ctx.values.condition(block.field, block.field)) field.checked = true;
      } else if (kind === 'radio') {
        // The choice made is the data's text at the field's path (adr/0231).
        const value = startingText(ctx.values, block.field);
        if (value !== undefined && value !== '') field.value = value;
        const options = block.options ?? [];
        if (options.length <= 1) {
          buttons = [{ option: 0, x: 0, y: 0, size: Math.min(width, height), label: [] }];
        } else {
          const side = size + 2;
          const row = radioRow(size);
          const style = { ...ctx.style, size };
          buttons = options.map((text, option) => {
            const laid = ctx.text.layout(
              textContent([{ r: 'text', text }], style, ctx, block.id),
              Number.MAX_SAFE_INTEGER,
            ).lines;
            const line = laid[0];
            const y = option * row;
            return {
              option,
              x: 0,
              y,
              size: side,
              label: line ? [{ ...line, y: y + (side - line.height) / 2 }] : [],
            };
          });
        }
      } else {
        const value = startingText(ctx.values, block.field);
        if (value !== undefined && value !== '') {
          field.value = value;
          // One line for a single-line field, laid out as wide as it needs; wrapped in a multiline one.
          const shown = kind === 'multiline' ? value : value.replaceAll('\n', ' ');
          const style = { ...ctx.style, size };
          const runs: Run[] = [{ r: 'text', text: shown }];
          const inner = Math.max(1, width - 2 * PADDING);
          const laid = ctx.text.layout(
            textContent(runs, style, ctx, block.id),
            kind === 'multiline' ? inner : Number.MAX_SAFE_INTEGER,
          );
          lines = kind === 'multiline' ? laid.lines : laid.lines.slice(0, 1);
          // A single line stands in the middle of the box.
          if (kind !== 'multiline' && lines[0]) {
            const line = lines[0];
            lines = [{ ...line, y: (height - 2 * PADDING - line.height) / 2 }];
          }
        }
      }
      return {
        id: block.id,
        type: block.t,
        kind: 'atomic',
        x: 0,
        y: 0,
        width,
        height,
        content: {
          field,
          lines,
          ...(signedContent && { signed: signedContent }),
          ...(buttons && { buttons }),
        },
        children: [],
        breaks: [],
        keep: {},
        source: { blockId: block.id, path: block.id },
      };
    },
    draw({ content, width, height }, { origin, emit }) {
      if (!content || !(width > 0) || !(height > 0)) return;
      const { x, y } = origin;
      if (content.signed) {
        // Signed: a line to sign on, the signature and its caption; no field to fill (adr/0221).
        emit({
          op: 'path',
          path: {
            segments: [
              ['M', x, y + height],
              ['L', x + width, y + height],
            ],
          },
          stroke: { paint: BORDER, width: 0.75 },
        });
        const { strokes, inkHeight } = content.signed;
        if (strokes) {
          const box = {
            x: x + PADDING,
            y: y + PADDING,
            width: width - 2 * PADDING,
            height: inkHeight,
          };
          emit({
            op: 'path',
            path: { segments: strokeSegments(strokes, box) },
            stroke: { paint: INK, width: 1.2, cap: 'round', join: 'round' },
          });
        }
        for (const line of content.lines) {
          for (const run of line.runs) {
            emit({ op: 'text', run: moved(run, x + PADDING, y + PADDING + line.y) });
          }
        }
        return;
      }
      if (content.buttons) {
        // A circle for each choice, its label beside it, and a button over it (adr/0231).
        for (const button of content.buttons) {
          const { size } = button;
          const [bx, by] = [x + button.x, y + button.y];
          emit({
            op: 'path',
            path: { segments: circle(bx + size / 2, by + size / 2, size / 2 - 0.5) },
            stroke: { paint: BORDER, width: 0.75 },
          });
          for (const line of button.label) {
            for (const run of line.runs) {
              emit({ op: 'text', run: moved(run, bx + size + RADIO_GAP, y + line.y) });
            }
          }
          emit({
            op: 'field',
            rect: { x: bx, y: by, width: size, height: size },
            field: { ...content.field, option: button.option },
          });
        }
        return;
      }
      emit({
        op: 'path',
        path: {
          segments: [
            ['M', x, y],
            ['L', x + width, y],
            ['L', x + width, y + height],
            ['L', x, y + height],
            ['Z'],
          ],
        },
        stroke: { paint: BORDER, width: 0.75 },
      });
      const lines = content.lines.flatMap((line) =>
        line.runs.map((run) => moved(run, x + PADDING, y + PADDING + line.y)),
      );
      emit({
        op: 'field',
        rect: { x, y, width, height },
        field: { ...content.field, ...(lines.length > 0 && { lines }) },
      });
    },
    // The box is drawn as decoration; the field is tagged as a Form element by the writer.
    tags: () => 'Div',
    decorative: true,
  };
  return plugin;
}

export const formField = makeField('text');
export const signatureField = makeField('signature');

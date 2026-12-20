// Fillable form fields (adr/0176): a box the reader of the PDF types into, ticks or picks from. The
// engine draws the box and lays out the starting value; the PDF writer makes the field over it.
import type { BuiltInBlock, Run } from '@pageloom/core';
import {
  FORM_FIELD_KINDS,
  type FormFieldKind,
  type FormFieldSpec,
  type GlyphRun,
  type Paint,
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

export type FieldBlock = Extract<BuiltInBlock, { t: 'signature' | 'formField' }>;

/** What a field box is drawn from. */
export interface FieldContent {
  field: Omit<FormFieldSpec, 'lines'>;
  /** The starting value, laid out inside the padding, from the top of the box. */
  lines: LineBox[];
}

/** Room between the box's edge and its text. */
export const PADDING = 2;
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
  if (kind === 'signature') return Math.max(36, line * 2.5);
  return line;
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
          issue('render.form_field', `${path}.kind`, 'Use text, multiline, checkbox or choice.'),
        );
      }
      const options = block.options ?? [];
      if (own === 'choice' && options.length === 0) {
        found.push(issue('render.form_field', `${path}.options`, 'A choice field needs choices.'));
      }
      if (own !== 'choice' && options.length > 0) {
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
      if (kind === undefined || kind === 'checkbox' || kind === 'signature') return [];
      const value = startingText(values, block.field);
      return value ? [{ kind: 'text', text: value }] : [];
    },
    measure(block, ctx) {
      const own = kindOf(block) ?? 'text';
      const wide =
        block.width ?? (own === 'checkbox' ? heightOf(block, own, sizeOf(block, ctx)) : 0);
      return { min: wide, max: wide };
    },
    layout(block, ctx, room) {
      const kind = kindOf(block) ?? 'text';
      const size = sizeOf(block, ctx);
      const height = heightOf(block, kind, size);
      const width = Math.min(room, block.width ?? (kind === 'checkbox' ? height : room));
      const label = block.label ?? block.field;
      const field: FieldContent['field'] = {
        name: fieldName(block.field),
        kind,
        label,
        ...(block.required && { required: true }),
        ...(block.readOnly && { readOnly: true }),
        ...(block.maxLength !== undefined && { maxLength: block.maxLength }),
        ...(block.fontSize !== undefined && { fontSize: block.fontSize }),
        ...(block.options && kind === 'choice' && { options: block.options }),
      };
      let lines: LineBox[] = [];
      if (kind === 'checkbox') {
        if (ctx.values.condition(block.field, block.field)) field.checked = true;
      } else if (kind !== 'signature') {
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
        content: { field, lines },
        children: [],
        breaks: [],
        keep: {},
        source: { blockId: block.id, path: block.id },
      };
    },
    draw({ content, width, height }, { origin, emit }) {
      if (!content || !(width > 0) || !(height > 0)) return;
      const { x, y } = origin;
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

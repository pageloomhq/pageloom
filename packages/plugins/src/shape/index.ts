// A line, rectangle or ellipse that fills the canvas frame it stands in (adr/0042, adr/0044).
import type { BuiltInBlock, Paint, Stroke } from '@pageloom/core';
import { type BlockPlugin, renderError, type ValidationIssue } from '@pageloom/engine';
import { rounded } from '../image/place';
import { drawnFill, drawnStroke, fadeOf, fillIssues, strokeIssues } from '../shared/container';
import { issue, unsupported } from '../shared/issues';
import { outline, type ShapeKind } from './path';
import { shapeSchema } from './schema';

export type ShapeBlock = Extract<BuiltInBlock, { t: 'shape' }>;

export interface ShapeContent {
  kind: ShapeKind;
  stroke?: Stroke;
  fill?: Paint;
  radius?: number;
}

export const shape: BlockPlugin<ShapeBlock, ShapeContent> = {
  apiVersion: 1,
  type: 'shape',
  version: 1,
  schema: shapeSchema,
  defaults: { kind: 'rect' },
  validate(block, { path }) {
    const issues: ValidationIssue[] = unsupported(block, ['d', 'style', 'styleWhen'], path);
    const { kind, fill, stroke } = block;
    if (kind === 'path') {
      issues.push(issue('render.unsupported', `${path}.kind`, 'Only line, rect and ellipse.'));
    }
    if (fill && kind === 'line') {
      issues.push(issue('render.unsupported', `${path}.fill`, 'A line has no inside to fill.'));
    } else if (fill) issues.push(...fillIssues(fill, `${path}.fill`));
    if (stroke) issues.push(...strokeIssues(stroke, `${path}.stroke`));
    if ((block.cornerRadius ?? 0) > 0 && kind !== 'rect') {
      issues.push(issue('render.unsupported', `${path}.cornerRadius`, 'Only a rect has corners.'));
    }
    return issues;
  },
  dataPaths: () => [],
  measure: () => ({ min: 0, max: 0 }),
  layout(block, { frameHeight }, width) {
    const { id, kind, stroke, fill, cornerRadius = 0 } = block;
    if (frameHeight === undefined) {
      const detail = 'A shape takes its size from a canvas frame.';
      throw renderError('render.unsupported', id, detail);
    }
    return {
      id,
      type: 'shape',
      kind: 'atomic',
      x: 0,
      y: 0,
      width,
      height: frameHeight,
      // `path` is refused when the block is checked.
      content: {
        kind: kind as ShapeKind,
        ...(stroke && { stroke }),
        ...(fill && { fill }),
        ...(cornerRadius > 0 && { radius: cornerRadius }),
      },
      children: [],
      breaks: [],
      keep: {},
      source: { blockId: id, path: id },
      ...fadeOf(block),
    };
  },
  draw({ content, width, height }, { origin, emit }) {
    if (!content) return;
    const { kind, fill, radius = 0 } = content;
    // A width of nothing would be drawn by a PDF viewer as the thinnest line it can.
    const stroke = content.stroke && content.stroke.width > 0 ? content.stroke : undefined;
    if (!stroke && !fill) return;
    emit({
      op: 'path',
      // The line is centred on the outline, so half of it is outside the frame.
      path: {
        segments:
          radius > 0
            ? rounded({ ...origin, width, height }, radius)
            : outline(kind, origin.x, origin.y, width, height),
      },
      ...(fill && { fill: drawnFill(fill, origin.x, origin.y, width, height) }),
      ...(stroke && { stroke: drawnStroke(stroke) }),
    });
  },
  // Decoration, which is not read out.
  tags: () => 'Artifact',
};

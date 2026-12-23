// Rulers along the top and left of the page area (docs/design/editor.md, design mode "rulers"). They
// measure the page under the middle of the view, in the unit the person picked, and shade its margins.
import type { Box } from '@pageloom/core';
import { useEffect, useRef } from 'react';
import { rulerTicks, type Unit } from './units';

export const RULER = 20;

export interface RulerFrame {
  /** CSS pixels from the ruler's start to the page's left or top edge. */
  offset: number;
  /** The page's width or height in points. */
  length: number;
  margins: Box;
}

function draw(
  canvas: HTMLCanvasElement,
  vertical: boolean,
  frame: RulerFrame | null,
  unit: Unit,
  scale: number,
) {
  const ratio = window.devicePixelRatio || 1;
  const { width, height } = canvas.getBoundingClientRect();
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const g = canvas.getContext('2d');
  if (!g) return;
  g.setTransform(ratio, 0, 0, ratio, 0, 0);
  const styles = getComputedStyle(canvas);
  const fg = styles.getPropertyValue('--pl-color-text-muted') || '#666';
  const line = styles.getPropertyValue('--pl-color-border') || '#ccc';
  const surface = styles.getPropertyValue('--pl-color-surface') || '#fff';
  const muted = styles.getPropertyValue('--pl-color-canvas') || '#eee';
  g.fillStyle = muted;
  g.fillRect(0, 0, width, height);
  if (!frame) return;
  const along = (points: number) => frame.offset + points * scale;
  const start = vertical ? frame.margins.top : frame.margins.left;
  const end = frame.length - (vertical ? frame.margins.bottom : frame.margins.right);
  // The page in the surface colour; its content area lighter still is the convention, margins stay muted.
  g.fillStyle = surface;
  if (vertical) g.fillRect(0, along(start), width, along(end) - along(start));
  else g.fillRect(along(start), 0, along(end) - along(start), height);
  g.strokeStyle = line;
  g.fillStyle = fg;
  g.lineWidth = 1;
  g.font = '10px "Inter Variable", system-ui, sans-serif';
  g.textBaseline = 'top';
  const size = vertical ? width : height;
  g.beginPath();
  for (const tick of rulerTicks(frame.length, unit, scale)) {
    const at = Math.round(along(tick.at)) + 0.5;
    const tickLength = tick.major ? size * 0.4 : size * 0.2;
    if (vertical) {
      g.moveTo(size, at);
      g.lineTo(size - tickLength, at);
    } else {
      g.moveTo(at, size);
      g.lineTo(at, size - tickLength);
    }
    if (tick.label !== undefined && tick.at > 0) {
      if (vertical) {
        g.save();
        g.translate(2, at + 2);
        g.rotate(Math.PI / 2);
        g.fillText(tick.label, 0, -10);
        g.restore();
      } else g.fillText(tick.label, at + 2, 2);
    }
  }
  g.stroke();
}

export function Ruler({
  vertical = false,
  frame,
  unit,
  scale,
}: {
  vertical?: boolean;
  frame: RulerFrame | null;
  unit: Unit;
  /** CSS pixels per point. */
  scale: number;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (canvas.current) draw(canvas.current, vertical, frame, unit, scale);
  }, [vertical, frame, unit, scale]);
  return (
    <canvas
      ref={canvas}
      aria-hidden
      data-testid={vertical ? 'ruler-vertical' : 'ruler-horizontal'}
      className={vertical ? 'h-full w-5' : 'h-5 w-full'}
    />
  );
}

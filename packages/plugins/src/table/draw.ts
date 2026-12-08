import type { DrawContext } from '@pageloom/engine';
import type { TableBox } from './layout';

const HEADER_FILL = { kind: 'solid', color: [0.9, 0.92, 0.95] } as const;
const BORDER = { kind: 'solid', color: [0.6, 0.63, 0.68] } as const;

/** Each cell's background and border. */
export function draw({ content, width, height }: TableBox, { origin, emit }: DrawContext): void {
  if (!content) return;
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
    ...((content.header || content.footer) && {
      fill: { ...HEADER_FILL, color: [...HEADER_FILL.color] },
    }),
    stroke: { paint: { ...BORDER, color: [...BORDER.color] }, width: 0.5 },
  });
}

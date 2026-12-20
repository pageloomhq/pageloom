// A math box as display-list commands (adr/0115): one glyph run per size, rules as filled rectangles.
// The box's y is up from the baseline; the page's is down.
import type { DisplayCommand, GlyphRun, Paint } from '@pageloom/display-list';
import type { MathBox } from './layout';

export interface MathDrawOptions {
  fontId: string;
  /** Left of the box and its baseline on the page. */
  x: number;
  baseline: number;
  color: Paint;
}

/** A filled rectangle, `y` its top, in the page's coordinates. */
export interface MathRule {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The glyph runs, one per size, and the rules that draw `box`. */
export function mathRuns(
  box: MathBox,
  { fontId, x, baseline, color }: MathDrawOptions,
): { runs: GlyphRun[]; rules: MathRule[] } {
  const bySize = new Map<number, { glyph: number; text: string; x: number; y: number }[]>();
  const runs: GlyphRun[] = [];
  const rules: MathRule[] = [];
  for (const item of box.items) {
    if (item.k === 'mark') continue;
    if (item.k === 'rule') {
      const top = baseline - item.y - item.height;
      rules.push({ x: x + item.x, y: top, width: item.width, height: item.height });
      continue;
    }
    const list = bySize.get(item.size) ?? [];
    list.push({ glyph: item.glyph, text: item.text, x: x + item.x, y: baseline - item.y });
    bySize.set(item.size, list);
  }
  for (const [size, glyphs] of bySize) {
    let text = '';
    const clusters = new Uint32Array(glyphs.length);
    glyphs.forEach((glyph, i) => {
      // A glyph with no text of its own (a part of a tall bracket) shares the cluster before it.
      clusters[i] = glyph.text === '' && i > 0 ? (clusters[i - 1] as number) : text.length;
      text += glyph.text;
    });
    runs.push({
      fontId,
      size,
      color,
      text,
      glyphs: Uint16Array.from(glyphs.map((glyph) => glyph.glyph)),
      x: Float32Array.from(glyphs.map((glyph) => glyph.x)),
      y: Float32Array.from(glyphs.map((glyph) => glyph.y)),
      clusters,
      direction: 'ltr',
      script: 'Zmth',
    });
  }
  return { runs, rules };
}

/** The commands that draw `box`, glyphs first, then rules. */
export function mathCommands(box: MathBox, options: MathDrawOptions): DisplayCommand[] {
  const { runs, rules } = mathRuns(box, options);
  return [
    ...runs.map((run): DisplayCommand => ({ op: 'text', run })),
    ...rules.map(
      ({ x, y, width, height }): DisplayCommand => ({
        op: 'path',
        fill: options.color,
        path: {
          segments: [
            ['M', x, y],
            ['L', x + width, y],
            ['L', x + width, y + height],
            ['L', x, y + height],
            ['Z'],
          ],
        },
      }),
    ),
  ];
}

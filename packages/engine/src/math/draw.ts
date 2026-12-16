// A math box as display-list commands (adr/0115): one glyph run per size, rules as filled rectangles.
// The box's y is up from the baseline; the page's is down.
import type { DisplayCommand, Paint } from '@pageloom/display-list';
import type { MathBox } from './layout';

export interface MathDrawOptions {
  fontId: string;
  /** Left of the box and its baseline on the page. */
  x: number;
  baseline: number;
  color: Paint;
}

/** The commands that draw `box`, glyphs first, then rules. */
export function mathCommands(
  box: MathBox,
  { fontId, x, baseline, color }: MathDrawOptions,
): DisplayCommand[] {
  const bySize = new Map<number, { glyph: number; text: string; x: number; y: number }[]>();
  const commands: DisplayCommand[] = [];
  for (const item of box.items) {
    if (item.k !== 'glyph') continue;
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
    commands.push({
      op: 'text',
      run: {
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
      },
    });
  }
  for (const item of box.items) {
    if (item.k !== 'rule') continue;
    const left = x + item.x;
    const top = baseline - item.y - item.height;
    commands.push({
      op: 'path',
      fill: color,
      path: {
        segments: [
          ['M', left, top],
          ['L', left + item.width, top],
          ['L', left + item.width, top + item.height],
          ['L', left, top + item.height],
          ['Z'],
        ],
      },
    });
  }
  return commands;
}

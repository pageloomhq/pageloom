// Text in boxes of a set height, built in code until a template can ask for them (adr/0026).
import type { Color, DisplayCommand, DisplayList } from '../packages/display-list/src/index';
import type { ResolvedStyle, TextBox } from '../packages/engine/src/contracts';
import { createTextService } from '../packages/engine/src/text/service';
import { a4, loadFonts, rect } from './spike-scripts-doc';

const MARGIN = 72;
const WIDTH = 105;
const GAP = 10;
const SHADE: Color = [0.9, 0.93, 0.97];

const BOXES: TextBox[] = [
  { height: 90, valign: 'top' },
  { height: 90, valign: 'middle' },
  { height: 90, valign: 'bottom' },
  // Too low for its text, which starts at the top all the same.
  { height: 24, valign: 'bottom' },
];

const SAMPLES = [
  { text: 'Total due within thirty days of the invoice date.', direction: 'ltr', y: 72 },
  { text: 'المبلغ مستحق خلال ثلاثين يوما من تاريخ الفاتورة.', direction: 'rtl', y: 192 },
] as const;

function page(fonts: Uint8Array[], boxes: TextBox[], size: number): DisplayList {
  const chain = loadFonts(fonts);
  const service = createTextService(() => chain);

  const commands: DisplayCommand[] = [];
  for (const { text, direction, y } of SAMPLES) {
    const style: ResolvedStyle = {
      font: 'body',
      weight: 400,
      italic: false,
      size,
      color: { kind: 'solid', color: [0.1, 0.1, 0.1] },
      lineHeight: 1,
      letterSpacing: 0,
      align: 'start',
      direction,
    };
    for (const [i, box] of boxes.entries()) {
      const x = MARGIN + i * (WIDTH + GAP);
      commands.push(rect(x, y, WIDTH, box.height, SHADE));
      const { lines } = service.layout({ runs: [{ text, style }], style }, WIDTH, box);
      for (const line of lines) {
        for (const run of line.runs) {
          const moved = { x: run.x.map((v) => v + x), y: run.y.map((v) => v + y + line.y) };
          commands.push({ op: 'text', run: { ...run, ...moved } });
        }
      }
    }
  }
  return a4(commands);
}

const SHRINK_BOXES: TextBox[] = [
  // Enough room: nothing shrinks.
  { height: 110, minSize: 6 },
  { height: 60, minSize: 6 },
  { height: 60, minSize: 6, valign: 'middle' },
  // Too low even at the smallest size, which then overflows.
  { height: 18, minSize: 9, valign: 'bottom' },
];

export const textBoxPage = (fonts: Uint8Array[]): DisplayList => page(fonts, BOXES, 11);

export const textShrinkPage = (fonts: Uint8Array[]): DisplayList => page(fonts, SHRINK_BOXES, 16);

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

export function textBoxPage(fonts: Uint8Array[]): DisplayList {
  const chain = loadFonts(fonts);
  const service = createTextService(() => chain);

  const commands: DisplayCommand[] = [];
  for (const { text, direction, y } of SAMPLES) {
    const style: ResolvedStyle = {
      font: 'body',
      weight: 400,
      italic: false,
      size: 11,
      color: { kind: 'solid', color: [0.1, 0.1, 0.1] },
      lineHeight: 1,
      letterSpacing: 0,
      align: 'start',
      direction,
    };
    for (const [i, box] of BOXES.entries()) {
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

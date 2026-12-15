// bun run check:html-styles [--filter <name>]
// Compares the computed styles of the HTML renderer with Chromium's for every page of the HTML corpus
// (tests/corpus/html). Chromium is only a reference here: it never renders in production.
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { type ComputedStyle, computedStyles } from '../packages/html/src/index';
import { withPage } from '../packages/testing/src/browser';

const CORPUS = join(import.meta.dir, '../tests/corpus/html');

/** What Chromium computes, for the properties the renderer reads. */
type BrowserStyle = Record<string, string>;

const PROPERTIES = [
  'display',
  'color',
  'font-size',
  'font-weight',
  'font-style',
  'text-align',
  'line-height',
  'letter-spacing',
  'text-transform',
  'white-space',
  'direction',
  'vertical-align',
  'background-color',
  'flex-direction',
  'column-gap',
  'position',
  'z-index',
  'opacity',
  'border-top-left-radius',
  'border-top-right-radius',
  'border-bottom-right-radius',
  'border-bottom-left-radius',
  'box-sizing',
  'orphans',
  'widows',
  'break-before',
  'break-after',
  'break-inside',
  'top',
  'right',
  'bottom',
  'left',
  ...['top', 'right', 'bottom', 'left'].flatMap((side) => [
    `margin-${side}`,
    `padding-${side}`,
    `border-${side}-width`,
    `border-${side}-style`,
    `border-${side}-color`,
  ]),
];

// Elements the renderer drops before the cascade.
const DROPPED = ['script', 'noscript', 'template', 'iframe', 'object', 'embed', 'style'];

async function browserStyles(html: string): Promise<{ tag: string; style: BrowserStyle }[]> {
  const files = new Map([['/', { type: 'text/html', body: html }]]);
  return withPage(files, async (page) => {
    await page.emulateMedia({ media: 'print' });
    return page.evaluate(
      ({ properties, dropped }) => {
        const out: { tag: string; style: Record<string, string> }[] = [];
        const walk = (element: Element) => {
          for (const child of Array.from(element.children)) {
            const tag = child.tagName.toLowerCase();
            if (dropped.includes(tag)) continue;
            const computed = getComputedStyle(child);
            const style: Record<string, string> = {};
            for (const name of properties) style[name] = computed.getPropertyValue(name);
            out.push({ tag, style });
            walk(child);
          }
        };
        walk(document.body);
        return out;
      },
      { properties: PROPERTIES, dropped: DROPPED },
    );
  });
}

const px = (value: string) => (Number.parseFloat(value) || 0) * 0.75;
const near = (a: number, b: number) => Math.abs(a - b) < 0.02;

function rgb(value: string): string | undefined {
  const inner = value.slice(value.indexOf('(') + 1, value.lastIndexOf(')'));
  const parts = inner.split(',').map((p) => Number.parseFloat(p));
  if (parts.length === 4 && parts[3] === 0) return undefined;
  return `#${parts
    .slice(0, 3)
    .map((n) => Math.round(n).toString(16).padStart(2, '0'))
    .join('')}`;
}

const ALIGN: Record<string, string> = {
  start: 'start',
  left: 'start',
  '-webkit-left': 'start',
  end: 'end',
  right: 'end',
  '-webkit-right': 'end',
  center: 'center',
  '-webkit-center': 'center',
  justify: 'justify',
};

/** The differences between ours and the browser's for one element. */
export function compare(ours: ComputedStyle, theirs: BrowserStyle): string[] {
  const out: string[] = [];
  const check = (name: string, ok: boolean, mine: unknown) => {
    if (!ok) out.push(`${name}: ours ${JSON.stringify(mine)}, browser ${theirs[name]}`);
  };
  const get = (name: string) => theirs[name] ?? '';
  check('color', rgb(get('color')) === ours.color, ours.color);
  check('font-size', near(px(get('font-size')), ours.fontSize), ours.fontSize);
  check('font-weight', Number(get('font-weight')) >= 600 === ours.bold, ours.bold);
  check('font-style', (get('font-style') !== 'normal') === ours.italic, ours.italic);
  check('text-align', ALIGN[get('text-align')] === ours.textAlign, ours.textAlign);
  const lineHeight = get('line-height');
  check(
    'line-height',
    lineHeight === 'normal'
      ? ours.lineHeight === 1.2
      : near(px(lineHeight) / ours.fontSize, ours.lineHeight),
    ours.lineHeight,
  );
  const spacing = get('letter-spacing');
  check(
    'letter-spacing',
    near(spacing === 'normal' ? 0 : px(spacing), ours.letterSpacing),
    ours.letterSpacing,
  );
  check('text-transform', get('text-transform') === ours.textTransform, ours.textTransform);
  const whiteSpace = get('white-space').startsWith('pre') ? 'pre' : get('white-space');
  check('white-space', whiteSpace === ours.whiteSpace, ours.whiteSpace);
  check('direction', get('direction') === ours.direction, ours.direction);
  check('background-color', rgb(get('background-color')) === ours.background, ours.background);
  ['top', 'right', 'bottom', 'left'].forEach((side, i) => {
    check(`margin-${side}`, near(px(get(`margin-${side}`)), ours.margin[i] ?? 0), ours.margin[i]);
    check(
      `padding-${side}`,
      near(px(get(`padding-${side}`)), ours.padding[i] ?? 0),
      ours.padding[i],
    );
    const style = get(`border-${side}-style`);
    const width = px(get(`border-${side}-width`));
    const edge = ours.border[i];
    const drawn = style !== 'none' && style !== 'hidden' && width > 0;
    // Chromium snaps border widths to whole device pixels (at least one); we keep the width asked for.
    const snapped = (ours: number) => Math.max(0.75, Math.floor(ours / 0.75) * 0.75);
    check(
      `border-${side}-width`,
      drawn
        ? edge !== undefined && (near(edge.width, width) || near(snapped(edge.width), width))
        : edge === undefined,
      edge?.width,
    );
    if (drawn && edge) {
      check(`border-${side}-color`, rgb(get(`border-${side}-color`)) === edge.color, edge.color);
    }
    // A positioned box's auto and percentage offsets resolve to lengths in the browser.
    const inset = ours.inset[i];
    if (typeof inset === 'number') check(side, near(px(get(side)), inset), inset);
  });
  const position = get('position') === 'sticky' ? 'static' : get('position');
  check('position', position === ours.position, ours.position);
  const zIndex = get('z-index');
  check('z-index', (zIndex === 'auto' ? 0 : Number(zIndex)) === ours.zIndex, ours.zIndex);
  check('opacity', near(Number(get('opacity')), ours.opacity), ours.opacity);
  const corners = ['top-left', 'top-right', 'bottom-right', 'bottom-left'];
  corners.forEach((corner, i) => {
    const name = `border-${corner}-radius`;
    const mine = ours.radius[i] ?? 0;
    // A percentage stays one in the browser; an elliptical corner keeps its first radius here.
    const browser = get(name).split(' ')[0] ?? '0px';
    const same = typeof mine === 'number' ? near(px(browser), mine) : browser === mine;
    check(name, same, mine);
  });
  check('orphans', Number(get('orphans')) === ours.orphans, ours.orphans);
  check('widows', Number(get('widows')) === ours.widows, ours.widows);
  const breaks: Record<string, string> = { page: 'page', left: 'evenPage', right: 'oddPage' };
  for (const [name, mine] of [
    ['break-before', ours.breakBefore],
    ['break-after', ours.breakAfter],
  ] as const) {
    const value = get(name);
    const theirs = breaks[value] ?? (value.startsWith('avoid') ? 'avoid' : undefined);
    check(name, theirs === mine, mine);
  }
  check(
    'break-inside',
    get('break-inside').startsWith('avoid') === (ours.breakInside === 'avoid'),
    ours.breakInside,
  );
  check('box-sizing', (get('box-sizing') === 'border-box') === ours.borderBox, ours.borderBox);
  return out;
}

async function main(argv: string[]): Promise<number> {
  const { values } = parseArgs({ args: argv, options: { filter: { type: 'string' } } });
  const files = readdirSync(CORPUS)
    .filter((file) => file.endsWith('.html') && file.includes(values.filter ?? ''))
    .sort();
  let failed = 0;
  for (const file of files) {
    const html = await Bun.file(join(CORPUS, file)).text();
    const ours = computedStyles(html);
    const theirs = await browserStyles(html);
    const problems: string[] = [];
    if (ours.length !== theirs.length) {
      problems.push(`${ours.length} elements, the browser has ${theirs.length}`);
    }
    ours.forEach((element, i) => {
      const other = theirs[i];
      if (!other || other.tag !== element.tag) {
        problems.push(`element ${i}: ours ${element.tag}, browser ${other?.tag}`);
        return;
      }
      for (const problem of compare(element.style, other.style)) {
        problems.push(`${element.tag} #${i} ${problem}`);
      }
    });
    if (problems.length === 0) console.log(`✓ ${file}: ${ours.length} elements match`);
    else {
      failed += 1;
      console.log(`✗ ${file}: ${problems.length} differences`);
      for (const problem of problems.slice(0, 30)) console.log(`  ${problem}`);
    }
  }
  return failed === 0 ? 0 : 1;
}

if (import.meta.main) process.exit(await main(process.argv.slice(2)));

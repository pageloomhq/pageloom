// The Phase 0 proof (docs/design/contracts.md, section 9).
import { expect, test } from 'bun:test';
import { allFontOptions } from './all-fonts';
import { readSlice } from './identity-check';
import { renderDocument, sliceOptions } from './slice-doc';
import { readResources } from './spike-scripts';
import { loadFonts } from './spike-scripts-doc';

const { template, data } = await readSlice();
const options = await sliceOptions(await readResources());
const result = await renderDocument(options, template, data);
const pages = result.displayLists.map((list) =>
  list.commands.flatMap((command) => (command.op === 'text' ? [command.run] : [])),
);

test('has two pages with a repeated table header and page numbers', () => {
  expect(pages).toHaveLength(2);
  for (const [i, runs] of pages.entries()) {
    const text = runs.map((run) => run.text).join('|');
    expect(text).toContain('Item|Quantity|Amount');
    expect(text).toEndWith(`Page ${i + 1} of 2`);
  }
  expect(pages[0]?.[0]?.text).toBe('Delivery note');
});

test('mixes English, Hindi and Arabic in one paragraph', () => {
  const intro = result.pages[0]?.content.find((fragment) => fragment.box.id === 'intro');
  const runs = intro?.box.lines?.flatMap((line) => line.runs) ?? [];
  const scripts = new Set(runs.map((run) => run.script));
  for (const script of ['Latn', 'Deva', 'Arab']) expect(scripts).toContain(script);
});

test('renders the same with every font on offer', async () => {
  const all = await renderDocument(await allFontOptions(), template, data);
  expect(all.pdf).toEqual(result.pdf);
});

test('shows every row once', () => {
  const numbered = pages
    .flat()
    .flatMap((run) => /^(\d+)\. /.exec(run.text)?.[1] ?? [])
    .map(Number);
  const { lines } = data as { lines: unknown[] };
  expect(numbered).toEqual(lines.map((_, i) => i + 1));
});

// The page is A4 with margins of 56.69 pt all round; the footer sits in the bottom margin.
const MARGIN = 56.68;
const BOTTOM = 841.89 - MARGIN;
const FOOTER_BOTTOM = 841.89 - 36;

test('keeps text and borders within the margins, and the footer in its own band', async () => {
  const fonts = loadFonts((await readResources()).fonts);
  const within = (x: number, y: number, bottom: number) => {
    expect(x).toBeGreaterThanOrEqual(MARGIN);
    expect(x).toBeLessThanOrEqual(595.28 - MARGIN);
    expect(y).toBeGreaterThanOrEqual(MARGIN);
    expect(y).toBeLessThanOrEqual(bottom);
  };
  for (const list of result.displayLists) {
    // The footer is the last artifact on the page.
    const footer = list.commands.findLastIndex((c) => c.op === 'beginTag' && c.role === 'Artifact');
    for (const [i, command] of list.commands.entries()) {
      const bottom = i > footer ? FOOTER_BOTTOM : BOTTOM;
      if (command.op === 'path') {
        for (const segment of command.path.segments) {
          if (segment[0] !== 'Z') within(segment[1], segment[2], bottom);
        }
      } else if (command.op === 'text') {
        const { fontId, size, glyphs, x, y } = command.run;
        const font = fonts.find((candidate) => candidate.id === fontId);
        if (!font) throw new Error(`unknown font: ${fontId}`);
        for (const [n, id] of glyphs.entries()) {
          const advance = (font.font.glyphHAdvance(id) * size) / font.unitsPerEm;
          within(x[n] as number, y[n] as number, bottom);
          within((x[n] as number) + advance, y[n] as number, bottom);
        }
      }
    }
  }
});

// Compares the canvas backend in Chromium with mupdf's rendering of the PDF.
// bun run check:canvas [--report] [--shard=1/3]
import { join } from 'node:path';
import {
  type Color,
  type DisplayList,
  encodeDisplayList,
  type GlyphRun,
  type Paint,
} from '../packages/display-list/src/index';
import { type LoadedFont, loadFont } from '../packages/engine/src/text/shape';
import { glyphTexts } from '../packages/pdf/src/index';
import { withPage } from '../packages/testing/src/browser';
import { type Comparison, compareRasters } from '../packages/testing/src/compare';
import { decodePng, downsample, encodePng } from '../packages/testing/src/image';
import { rasterizePdf } from '../packages/testing/src/raster';
import { MANIFEST } from './fonts';
import { CANVAS_CASES, type GoldenCase } from './golden-cases';
import { fontPath, wasmPath } from './spike-scripts';

const root = join(import.meta.dir, '..');

// Both sides are drawn at three times the compared size and scaled down, which evens out the
// different ways the two renderers smooth edges and place small glyphs between pixels (adr/0013).
// A case may ask for a finer scale.
const SCALE = 6;
const COMPARED_SCALE = 2;
// How far apart two pixel colours may be, from 0 to 1.
export const OPTIONS = { threshold: 0.3 };
// The most differing pixels allowed in any 16 pixel tile.
export const TILE_LIMIT = 2;
// The most the average colour of a tile may differ, in levels of 255.
export const COLOUR_LIMIT = 6;

export const matches = (result: Comparison) =>
  result.worstTile <= TILE_LIMIT && result.worstColour <= COLOUR_LIMIT;

const textRuns = (page: DisplayList) =>
  page.commands.flatMap((command, index) =>
    command.op === 'text' ? [{ index, run: command.run }] : [],
  );

/** The run of the command at `index`, which must hold the glyph. */
function runAt(page: DisplayList, { item, glyph }: GlyphPlace): GlyphRun {
  const command = page.commands[item];
  if (command?.op !== 'text' || glyph >= command.run.glyphs.length) {
    throw new Error('no such glyph');
  }
  return command.run;
}

export interface GlyphPlace {
  /** Index of the text command. */
  item: number;
  glyph: number;
}

/** The page with one visible glyph moved by `distance` points: a difference to be caught. */
export function moveGlyph(
  page: DisplayList,
  distance: number,
  pick: number,
  fonts: readonly LoadedFont[] = [],
): DisplayList {
  // A colour glyph is drawn by its layers, which moving the glyph leaves (adr/0124).
  const coloured = (fontId: string, id: number) =>
    fonts.find((font) => font.id === fontId)?.colour?.layers(id) !== undefined;
  const visible = textRuns(page).flatMap(({ index, run }) =>
    glyphTexts(run).flatMap((text, glyph) =>
      text?.trim() && !coloured(run.fontId, run.glyphs[glyph] as number)
        ? [{ item: index, glyph }]
        : [],
    ),
  );
  const place = visible[Math.floor(pick * (visible.length - 1))];
  if (!place) throw new Error('the page has no text to move');
  return changeGlyph(page, place, distance);
}

async function bundle(): Promise<string> {
  const build = await Bun.build({
    entrypoints: [join(import.meta.dir, 'canvas-check-browser.ts')],
    target: 'browser',
    format: 'esm',
    // harfbuzzjs imports it only when it runs on Node.
    external: ['module'],
  });
  const [output] = build.outputs;
  if (!build.success || !output) throw new AggregateError(build.logs, 'browser build failed');
  return output.text();
}

/** The page with the image drawn by the command at `index` moved by `distance` points. */
function moveImage(page: DisplayList, index: number, distance: number): DisplayList {
  const copy = structuredClone(page);
  const command = copy.commands[index];
  if (command?.op !== 'image') throw new Error('no such image');
  command.x += distance;
  return copy;
}

/**
 * The `count` glyphs with the smallest outlines, such as the dots that tell Arabic letters apart:
 * the hardest differences to find.
 */
export function smallestGlyphs(page: DisplayList, fonts: readonly LoadedFont[], count: number) {
  const found: (GlyphPlace & { area: number })[] = [];
  for (const { index, run } of textRuns(page)) {
    const font = fonts.find((candidate) => candidate.id === run.fontId);
    if (!font) throw new Error(`unknown font: ${run.fontId}`);
    for (const [glyph, id] of run.glyphs.entries()) {
      // A colour glyph is drawn by its layers, which removing the glyph leaves (adr/0124).
      if (font.colour?.layers(id)) continue;
      const extents = font.font.glyphExtents(id);
      const unit = run.size / font.unitsPerEm;
      const area = Math.abs((extents?.width ?? 0) * (extents?.height ?? 0)) * unit * unit;
      if (area > 0) found.push({ item: index, glyph, area });
    }
  }
  return found.sort((a, b) => a.area - b.area).slice(0, count);
}

/** The page without one glyph, or with it moved by `shift` points. */
export function changeGlyph(page: DisplayList, place: GlyphPlace, shift?: number): DisplayList {
  const copy = structuredClone(page);
  const run = runAt(copy, place);
  const { glyph } = place;
  if (shift !== undefined) {
    run.x[glyph] = (run.x[glyph] as number) + shift;
    return copy;
  }
  const keep = <T>(_: T, i: number) => i !== glyph;
  run.glyphs = run.glyphs.filter(keep);
  run.x = run.x.filter(keep);
  run.y = run.y.filter(keep);
  run.clusters = run.clusters.filter(keep);
  // A run with glyphs needs a cluster at the start of its text.
  const first = Math.min(...run.clusters);
  run.clusters = run.clusters.map((cluster) => (cluster === first ? 0 : cluster));
  return copy;
}

/** The page with its filled paths, or else its text, in a slightly different colour. */
export function tint(page: DisplayList): DisplayList {
  const copy = structuredClone(page);
  const shift = (color: Color) =>
    color.map((part) => (part > 0.5 ? part - TINT : part + TINT)) as Color;
  const change = (paint: Paint) => {
    if (paint.kind === 'solid') paint.color = shift(paint.color);
    else for (const stop of paint.stops) stop.color = shift(stop.color);
  };
  const fills = copy.commands.flatMap((c) => (c.op === 'path' && c.fill ? [c.fill] : []));
  // Runs may share one paint object, which must change once.
  const paints = new Set(fills.length > 0 ? fills : textRuns(copy).map(({ run }) => run.color));
  for (const paint of paints) change(paint);
  return copy;
}
// 40 levels of 255. Thin text covers little of a tile, so smaller changes to it can pass.
const TINT = 40 / 255;

// Where in the text the moved glyph is taken from, from the first (0) to the last (1).
const PICKS = Array.from({ length: 11 }, (_, i) => i / 10);
// How many of the smallest glyphs are removed and moved.
const SMALL = 6;

const measured = ({ differing, worstTile, worstColour }: Comparison) =>
  `${differing} pixels differ, worst tile ${worstTile}, worst colour ${worstColour.toFixed(2)}`;

/**
 * One part of the cases, as `--shard=2/3` asks, or all of them without it. The parts share no case
 * and miss none. A part that would check nothing is an error, so that it cannot pass.
 */
export function shardOf<T>(cases: readonly T[], args: readonly string[]): readonly T[] {
  const given = args.find((arg) => arg.startsWith('--shard'));
  if (given === undefined) return cases;
  const [, part = 0, parts = 0] = (/^--shard=(\d+)\/(\d+)$/.exec(given) ?? []).map(Number);
  const taken = cases.filter((_, i) => i % parts === part - 1);
  if (part < 1 || part > parts || taken.length === 0) {
    throw new Error(`not a shard with cases to check: ${given}`);
  }
  return taken;
}

async function main(report: boolean, cases: readonly GoldenCase[]): Promise<number> {
  const files = new Map([
    [
      '/',
      { type: 'text/html', body: '<!doctype html><script type="module" src="/app.js"></script>' },
    ],
    ['/app.js', { type: 'text/javascript', body: await bundle() }],
    [
      '/harfbuzz.wasm',
      { type: 'application/wasm', body: await Bun.file(wasmPath('harfbuzz.wasm')).bytes() },
    ],
  ]);
  for (const { file: id } of MANIFEST) {
    files.set(`/fonts/${id}`, { type: 'font/ttf', body: await Bun.file(fontPath(id)).bytes() });
  }

  return withPage(files, async (tab) => {
    await tab.waitForFunction('typeof window.drawPageloomPage === "function"');
    const canvas = async (
      page: DisplayList,
      fontIds: string[],
      scale: number,
      images: [string, string][],
    ) => {
      const encoded = Buffer.from(encodeDisplayList(page)).toString('base64');
      const url = await tab.evaluate(
        ([p, scale, ids, images]) =>
          (
            window as unknown as { drawPageloomPage: (...a: unknown[]) => Promise<string> }
          ).drawPageloomPage(p, scale, ids, images),
        [encoded, scale, fontIds, images] as const,
      );
      const png = Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
      return downsample(decodePng(png), scale / COMPARED_SCALE);
    };

    let failed = false;
    for (const golden of cases) {
      const { pages, pdf, fonts, images = [] } = await golden.build();
      const pictures = images.map(({ id, data }): [string, string] => [
        id,
        Buffer.from(data).toString('base64'),
      ]);
      const scale = golden.canvasScale ?? SCALE;
      const rendered = rasterizePdf(pdf, scale);
      // A page on one side only would go unchecked.
      if (rendered.length !== pages.length) {
        throw new Error(
          `${golden.name}: the PDF has ${rendered.length} pages, not ${pages.length}`,
        );
      }
      const ids = fonts.map((font) => font.id);
      const loaded = fonts.map(loadFont);
      for (const [index, page] of pages.entries()) {
        const name = pages.length > 1 ? `${golden.name} page ${index + 1}` : golden.name;
        const expected = downsample(
          rendered[index] as (typeof rendered)[number],
          scale / COMPARED_SCALE,
        );
        const actual = await canvas(page, ids, scale, pictures);
        const result = compareRasters(expected, actual, OPTIONS);
        console.log(`${matches(result) ? '✓' : '✗'} ${name}: ${measured(result)}`);

        const output = join(root, 'out/canvas', golden.name, `page-${index + 1}`);
        await Bun.write(join(output, 'pdf.png'), encodePng(expected));
        await Bun.write(join(output, 'canvas.png'), encodePng(actual));
        if (result.diff) await Bun.write(join(output, 'diff.png'), encodePng(result.diff));
        failed ||= !matches(result);

        // The check proves it can fail: on glyphs missing or out of place, on a wrong colour, and
        // on images out of place.
        const picks = textRuns(page).length > 0 ? PICKS : [];
        const wrong: [string, DisplayList][] = [
          ...page.commands.flatMap((command, at): [string, DisplayList][] => {
            if (command.op !== 'image') return [];
            return [[`image ${at} moved by 1 pt`, moveImage(page, at, 1)]];
          }),
          ...picks.map((pick): [string, DisplayList] => [
            `a glyph moved by 1 pt (${pick})`,
            moveGlyph(page, 1, pick, loaded),
          ]),
          ...smallestGlyphs(page, loaded, SMALL).flatMap((small, i): [string, DisplayList][] => [
            [`small glyph ${i + 1} removed`, changeGlyph(page, small)],
            [`small glyph ${i + 1} moved by 1 pt`, changeGlyph(page, small, 1)],
          ]),
          ['a wrong colour', tint(page)],
        ];
        for (const [change, other] of wrong) {
          const drawn = await canvas(other, ids, scale, pictures);
          const comparison = compareRasters(expected, drawn, OPTIONS);
          if (report) console.log(`  ${change}: ${measured(comparison)}`);
          if (matches(comparison)) {
            console.log(`✗ ${name}: ${change} went unnoticed`);
            failed = true;
          }
        }
      }
    }
    return failed ? 1 : 0;
  });
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  process.exit(await main(args.includes('--report'), shardOf(CANVAS_CASES, args)));
}

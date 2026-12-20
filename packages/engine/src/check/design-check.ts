// The design check (docs/specs/design-check.md; adr/0161): rules that catch unreadable or low-quality output,
// read from the laid-out document — its pages and display lists — so they give the same results wherever
// the engine runs: the studio, the API and the linter of the publish step.
import type { Block } from '@pageloom/core';
import type { DisplayList, Rect } from '@pageloom/display-list';
import { imageInfo } from '@pageloom/pdf';
import type { LayoutBox } from '../contracts/layout';
import type { Page } from '../contracts/pagination';
import type { ReportAdjustment } from '../render/report';
import { MATH_SCRIPT } from '../resolve/math-font';
import { type FontData, type LoadedFont, tableOf } from '../text/shape';
import { contrast, fixedColour, hex } from './colour';
import {
  apply,
  type Box,
  backgroundAt,
  emptyBox,
  grow,
  intersect,
  invert,
  isEmpty,
  mapBox,
  over,
  type PixelSource,
  type Rgb,
  type Scene,
  samplePaint,
  scaleOf,
  sceneOf,
  toRect,
  unite,
} from './scene';
import {
  DESIGN_RULES,
  type DesignRule,
  type DesignSettings,
  type ResolvedDesignSettings,
  resolveDesignSettings,
} from './settings';

export interface DesignIssue {
  code: `design.${DesignRule}`;
  rule: DesignRule;
  /** Errors block publishing; warnings do not. */
  severity: 'error' | 'warning';
  /** A warning that matters more, such as a picture under the lower resolution threshold. */
  strong?: true;
  /** The block at fault; absent for the document as a whole. */
  blockId?: string;
  /** Index of the page, in the document, where it was found (the worst place, for a block on several). */
  page?: number;
  /** Where on that page, in points from its top-left corner, for a marker. */
  rect?: Rect;
  /** What was measured: a contrast ratio, points, pixels per inch, a count or a share. */
  measured: number;
  /** The value the rule asks for. */
  threshold: number;
  /** What is wrong, with the numbers. */
  message: string;
  /** What would fix it. */
  fix: string;
}

export interface DesignCheckOptions extends DesignSettings {
  /** Decoded pictures, for the contrast of text on them; without, text on a picture is not checked. */
  pixels?: PixelSource;
}

export interface DesignInput {
  pages: readonly Page[];
  displayLists: readonly DisplayList[];
  /** For each page, the block whose box drew each command. */
  owners: readonly (readonly (string | undefined)[])[];
  font(id: string): LoadedFont | undefined;
  fontFiles: readonly FontData[];
  images: readonly { id: string; data: Uint8Array }[];
  /** A laid-out block by its ID, with its fields filled. */
  block(id: string): Block | undefined;
  /** The faces text is set in: the template's font family, weight and style. */
  faces: readonly { family: string; weight: number; italic: boolean }[];
  /** Blocks with fields whose data is empty, and the fields' paths. */
  emptyFields: ReadonlyMap<string, readonly string[]>;
  adjustments: readonly ReportAdjustment[];
  options: DesignCheckOptions;
}

const round = (value: number, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits;
const mm = (points: number) => round((points * 25.4) / 72, 1);
const pt = (points: number) => round(points, 1);

/** A found fault with how bad it is, larger being worse, for keeping the worst one of each block. */
type Found = DesignIssue & { badness: number };

export function designCheck(input: DesignInput): DesignIssue[] {
  const printed = input.displayLists.some((list) => list.print !== undefined);
  const settings = resolveDesignSettings(input.options, printed);
  const found = new Map<string, Found>();
  const add = (issue: Found) => {
    if (!settings.on.has(issue.rule)) return;
    const key = `${issue.rule}|${issue.blockId ?? ''}`;
    const known = found.get(key);
    if (!known || issue.badness > known.badness) found.set(key, issue);
  };

  const places = placesOf(input.pages);
  const weights = weightsOf(input.fontFiles);
  const inks = inkCache(input.font);
  const infos = new Map(input.images.map(({ id, data }) => [id, sizeOf(data)]));

  input.displayLists.forEach((list, page) => {
    const owners = input.owners[page] ?? [];
    const scene = sceneOf(list);
    const itemInk = new Map<string, { box: Box; first: number }>();
    list.commands.forEach((command, index) => {
      const owner = owners[index];
      const state = scene.states[index];
      if (!state) return;
      if (command.op === 'image') {
        imageRules(add, settings, input, infos, command, state.ctm, owner, page);
        return;
      }
      if (command.op !== 'text' || command.run.glyphs.length === 0) return;
      const { run } = command;
      const glyphs = inks(run, state.ctm, state.clip);
      if (glyphs.length === 0) return;
      const ink = glyphs.reduce(unite);
      const size = run.size * scaleOf(state.ctm);
      const rect = toRect(ink);
      const base = { page, rect, ...(owner !== undefined && { blockId: owner }) };

      if (run.script !== MATH_SCRIPT && size < settings.textSize.min - 0.005) {
        add({
          ...base,
          ...issue('text_size', 'warning'),
          measured: pt(size),
          threshold: settings.textSize.min,
          message: `Text is ${pt(size)} pt; it should be at least ${settings.textSize.min} pt.`,
          fix: `Set the text at ${settings.textSize.min} pt or larger.`,
          badness: -size,
        });
      }

      edgeRules(add, settings, list, glyphs, base);
      contrastRule(add, settings, input, scene, index, state, run, glyphs, size, weights, base);

      const item = owner === undefined ? undefined : places.itemOf.get(owner);
      if (item !== undefined) {
        const known = itemInk.get(item);
        if (known) known.box = unite(known.box, ink);
        else itemInk.set(item, { box: ink, first: index });
      }
    });
    overlapRule(add, itemInk, page);
  });

  fontRule(add, settings, input.faces);
  placeholderRule(add, input, places);
  for (const adjustment of input.adjustments) {
    if (adjustment.kind !== 'text-shrunk' || adjustment.scale >= settings.shrunk.min) continue;
    const share = Math.round(adjustment.scale * 100);
    add({
      ...places.at(adjustment.blockId),
      ...issue('shrunk', 'warning'),
      blockId: adjustment.blockId,
      measured: round(adjustment.scale),
      threshold: settings.shrunk.min,
      message: `Text is shrunk to ${share}% of its size to fit its box.`,
      fix: 'Make the box larger or shorten the text.',
      badness: -adjustment.scale,
    });
  }

  const order = (issue: DesignIssue) => DESIGN_RULES.indexOf(issue.rule);
  return [...found.values()]
    .sort(
      (a, b) =>
        (a.page ?? -1) - (b.page ?? -1) ||
        order(a) - order(b) ||
        ((a.blockId ?? '') < (b.blockId ?? '')
          ? -1
          : (a.blockId ?? '') > (b.blockId ?? '')
            ? 1
            : 0),
    )
    .map(({ badness: _, ...rest }) => rest);
}

const issue = (rule: DesignRule, severity: DesignIssue['severity']) => ({
  code: `design.${rule}` as const,
  rule,
  severity,
});

type Add = (issue: Found) => void;
type Base = { page: number; rect: Rect; blockId?: string };

/** The ink of each glyph of a run on the page, cut to what the clip shows; glyphs with none left out. */
function inkCache(font: DesignInput['font']) {
  const boxes = new Map<string, Box | null>();
  const glyphBox = (fontId: string, glyph: number): Box | null => {
    const key = `${fontId}|${glyph}`;
    let found = boxes.get(key);
    if (found !== undefined) return found;
    const loaded = font(fontId);
    if (!loaded) {
      // Unknown here: an em-wide box standing on the baseline.
      found = { x0: 0, y0: -0.2, x1: 0.5, y1: 0.75 };
    } else {
      const box = emptyBox();
      for (const segment of loaded.outline(glyph)) {
        for (let i = 1; i + 1 < segment.length; i += 2) {
          grow(
            box,
            (segment[i] as number) / loaded.unitsPerEm,
            (segment[i + 1] as number) / loaded.unitsPerEm,
          );
        }
      }
      found = isEmpty(box) ? null : box;
    }
    boxes.set(key, found);
    return found;
  };
  return (
    run: Extract<DisplayList['commands'][number], { op: 'text' }>['run'],
    ctm: Parameters<typeof mapBox>[0],
    clip: Box | undefined,
  ): Box[] => {
    const out: Box[] = [];
    for (let k = 0; k < run.glyphs.length; k++) {
      const box = glyphBox(run.fontId, run.glyphs[k] as number);
      if (!box) continue;
      const [x, y, s] = [run.x[k] as number, run.y[k] as number, run.size];
      // Font units are y up; the page is y down.
      const placed = mapBox(ctm, {
        x0: x + box.x0 * s,
        y0: y - box.y1 * s,
        x1: x + box.x1 * s,
        y1: y - box.y0 * s,
      });
      const shown = intersect(placed, clip);
      if (!isEmpty(shown)) out.push(shown);
    }
    return out;
  };
}

function edgeRules(
  add: Add,
  settings: ResolvedDesignSettings,
  list: DisplayList,
  glyphs: readonly Box[],
  base: Base,
) {
  const { width, height } = list.pageSize;
  let out = 0;
  let nearest = Infinity;
  for (const box of glyphs) {
    out = Math.max(out, -box.x0, -box.y0, box.x1 - width, box.y1 - height);
    nearest = Math.min(nearest, box.x0, box.y0, width - box.x1, height - box.y1);
  }
  if (out > 0.1) {
    add({
      ...base,
      ...issue('off_page', 'error'),
      measured: mm(out),
      threshold: 0,
      message: `Text runs ${mm(out)} mm past the edge of the page, where it is cut off.`,
      fix: 'Move the text inside the page, or make its box smaller.',
      badness: out,
    });
  } else if (nearest < settings.edge.distance) {
    const wanted = mm(settings.edge.distance);
    add({
      ...base,
      ...issue('edge', 'warning'),
      measured: mm(Math.max(0, nearest)),
      threshold: wanted,
      message: `Text is ${mm(Math.max(0, nearest))} mm from the edge of the page; keep it at least ${wanted} mm in.`,
      fix: `Move the text at least ${wanted} mm in from the edge, or widen the page margins.`,
      badness: -nearest,
    });
  }
}

function contrastRule(
  add: Add,
  settings: ResolvedDesignSettings,
  input: DesignInput,
  scene: Scene,
  index: number,
  state: Scene['states'][number],
  run: Extract<DisplayList['commands'][number], { op: 'text' }>['run'],
  glyphs: readonly Box[],
  size: number,
  weights: ReadonlyMap<string, number>,
  base: Base,
) {
  const bold = (weights.get(run.fontId) ?? 400) >= 700;
  const large = size >= 18 || (size >= 14 && bold);
  const need = large ? settings.contrast.large : settings.contrast.normal;
  const inverse = invert(state.ctm);
  let worst: { ratio: number; text: Rgb; background: Rgb } | undefined;
  // A few glyphs spread over the run, each at the middle of its ink.
  const step = Math.max(1, Math.floor(glyphs.length / 6));
  for (let k = 0; k < glyphs.length; k += step) {
    const box = glyphs[k] as Box;
    const [x, y] = [(box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2];
    const background = backgroundAt(scene, index, x, y, input.options.pixels, size / 2);
    if (!background) continue;
    const [ux, uy] = apply(inverse, x, y);
    const paint = samplePaint(run.color, ux, uy);
    const alpha = paint[3] * state.opacity;
    // Text that does not show is not read.
    if (alpha < 0.05) return;
    const solid: Rgb = [paint[0], paint[1], paint[2]];
    const text = over([...solid, alpha], background);
    const ratio = contrast(text, background);
    if (!worst || ratio < worst.ratio) worst = { ratio, text: solid, background };
  }
  if (!worst || worst.ratio >= need - 0.005) return;
  const ratio = round(worst.ratio, 1);
  const severity = worst.ratio < settings.contrast.error ? 'error' : 'warning';
  const better = fixedColour(worst.text, worst.background, need);
  const darker = contrast([0, 0, 0], worst.background) >= contrast([1, 1, 1], worst.background);
  const colour = better
    ? `${darker ? 'Darken' : 'Lighten'} the text to ${hex(better)}`
    : `Change the background behind the text (now ${hex(worst.background)})`;
  const larger =
    !large && worst.ratio >= settings.contrast.large
      ? ', or set it at 18 pt (14 pt bold) or larger'
      : '';
  add({
    ...base,
    ...issue('contrast', severity),
    measured: ratio,
    threshold: need,
    message: `Text contrast is ${ratio}:1 against its background; ${large ? 'large ' : ''}text needs ${need}:1.`,
    fix: `${colour}${larger}.`,
    badness: -worst.ratio,
  });
}

function imageRules(
  add: Add,
  settings: ResolvedDesignSettings,
  input: DesignInput,
  infos: ReadonlyMap<string, { width: number; height: number } | undefined>,
  command: Extract<DisplayList['commands'][number], { op: 'image' }>,
  ctm: Parameters<typeof mapBox>[0],
  owner: string | undefined,
  page: number,
) {
  const { x, y, width, height, assetId } = command;
  const rect = toRect(mapBox(ctm, { x0: x, y0: y, x1: x + width, y1: y + height }));
  const base = { page, rect, ...(owner !== undefined && { blockId: owner }) };
  const block = owner === undefined ? undefined : input.block(owner);
  if (block?.t === 'image') {
    const { alt } = block as { alt?: string };
    // `alt: ""` marks a picture as decorative.
    if (alt !== '' && !alt?.trim()) {
      add({
        ...base,
        ...issue('alt_text', 'warning'),
        measured: 0,
        threshold: 1,
        message: 'The picture has no alternative text, so screen readers skip it.',
        fix: 'Describe the picture in its alternative text, or mark it as decorative.',
        badness: 1,
      });
    }
  }
  const info = infos.get(assetId);
  if (!info) return;
  const [a, b, c, d] = ctm;
  const wide = (width * Math.hypot(a, b)) / 72;
  const high = (height * Math.hypot(c, d)) / 72;
  if (!(wide > 0 && high > 0)) return;
  const dpi = Math.min(info.width / wide, info.height / high);
  const { warn, strong } = settings.imageDpi;
  if (dpi >= warn - 0.5) return;
  const shown = Math.round(dpi);
  const most = `${round(info.width / warn, 1)} × ${round(info.height / warn, 1)} in`;
  add({
    ...base,
    ...issue('image_dpi', 'warning'),
    ...(dpi < strong && { strong: true as const }),
    measured: shown,
    threshold: warn,
    message: `The picture is ${shown} pixels per inch at its size here; ${settings.medium === 'print' ? 'print' : 'it'} needs ${warn}.`,
    fix: `Use a picture with more pixels, or place it no larger than ${most}.`,
    badness: -dpi,
  });
}

function overlapRule(
  add: Add,
  items: ReadonlyMap<string, { box: Box; first: number }>,
  page: number,
) {
  const list = [...items].sort((a, b) => a[1].first - b[1].first);
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const [lowerId, lower] = list[i] as [string, { box: Box }];
      const [upperId, upper] = list[j] as [string, { box: Box }];
      const shared = intersect(lower.box, upper.box);
      if (isEmpty(shared)) continue;
      const area = (shared.x1 - shared.x0) * (shared.y1 - shared.y0);
      if (area < 1) continue;
      add({
        ...issue('overlap', 'warning'),
        blockId: upperId,
        page,
        rect: toRect(shared),
        measured: round(area, 0),
        threshold: 0,
        message: `The text of "${upperId}" overlaps the text of "${lowerId}".`,
        fix: `Move "${upperId}" or "${lowerId}" so that their text does not overlap.`,
        badness: area,
      });
    }
  }
}

function fontRule(add: Add, settings: ResolvedDesignSettings, faces: DesignInput['faces']) {
  const families = [...new Set(faces.map((face) => face.family))].sort();
  const styles = new Set(faces.map((face) => `${face.family}|${face.weight}|${face.italic}`));
  const { families: mostFamilies, styles: mostStyles } = settings.fonts;
  if (families.length > mostFamilies) {
    add({
      ...issue('fonts', 'warning'),
      measured: families.length,
      threshold: mostFamilies,
      message: `The document uses ${families.length} font families (${families.join(', ')}); keep to ${mostFamilies}.`,
      fix: `Use at most ${mostFamilies} font families.`,
      badness: families.length,
    });
  } else if (styles.size > mostStyles) {
    add({
      ...issue('fonts', 'warning'),
      measured: styles.size,
      threshold: mostStyles,
      message: `The document uses ${styles.size} font styles; keep to ${mostStyles}.`,
      fix: `Use at most ${mostStyles} weights and styles.`,
      badness: styles.size,
    });
  }
}

function placeholderRule(add: Add, input: DesignInput, places: Places) {
  for (const [blockId, paths] of input.emptyFields) {
    const names = [...new Set(paths)];
    const named = names.map((path) => `"${path}"`).join(', ');
    add({
      ...places.at(blockId),
      ...issue('placeholder', 'warning'),
      blockId,
      measured: names.length,
      threshold: 0,
      message: `${names.length === 1 ? 'The field' : 'The fields'} ${named} ${names.length === 1 ? 'has' : 'have'} no sample data.`,
      fix: 'Add sample data for it, so that the preview shows what a real document looks like.',
      badness: names.length,
    });
  }
  for (const item of new Set(places.itemOf.values())) {
    if (input.emptyFields.has(item)) continue;
    const block = input.block(item);
    if (block?.t !== 'paragraph' && block?.t !== 'heading') continue;
    const { runs } = block as { runs: { r: string; text?: string }[] };
    if (runs.some((run) => run.r !== 'text' || (run.text ?? '').trim() !== '')) continue;
    add({
      ...places.at(item),
      ...issue('placeholder', 'warning'),
      blockId: item,
      measured: 0,
      threshold: 1,
      message: 'The text box is empty.',
      fix: 'Type its text or delete the box.',
      badness: 0,
    });
  }
}

interface Places {
  /** The canvas item each block stands in, by block ID. */
  itemOf: ReadonlyMap<string, string>;
  /** Where a block first shows: its page and the boxes it has there. */
  at(blockId: string): { page?: number; rect?: Rect };
}

function placesOf(pages: readonly Page[]): Places {
  const itemOf = new Map<string, string>();
  const first = new Map<string, { page: number; box: Box }>();
  const walk = (box: LayoutBox, x: number, y: number, page: number, item?: string) => {
    const id = box.source.blockId;
    const own = { x0: x, y0: y, x1: x + box.width, y1: y + box.height };
    const known = first.get(id);
    if (!known) first.set(id, { page, box: own });
    else if (known.page === page) known.box = unite(known.box, own);
    if (item !== undefined && !itemOf.has(id)) itemOf.set(id, item);
    for (const child of box.children) {
      const held = box.type === 'canvas' ? child.source.blockId : item;
      walk(child, x + child.x, y + child.y, page, held);
    }
  };
  pages.forEach((page, index) => {
    const placed = [
      ...page.underlay,
      ...(page.header ? [page.header] : []),
      ...page.content.map((fragment) => fragment.box),
      ...(page.footer ? [page.footer] : []),
      ...page.overlay,
    ];
    for (const box of placed) walk(box, box.x, box.y, index);
  });
  return {
    itemOf,
    at(blockId) {
      const found = first.get(blockId);
      return found ? { page: found.page, rect: toRect(found.box) } : {};
    },
  };
}

/** The weight class of each font file, from its OS/2 table; 400 where it has none. */
function weightsOf(files: readonly FontData[]): Map<string, number> {
  return new Map(
    files.map((file) => [
      file.id,
      file.substitute?.weight ?? tableOf(file.data, 'OS/2', 6)?.getUint16(4) ?? 400,
    ]),
  );
}

function sizeOf(data: Uint8Array): { width: number; height: number } | undefined {
  try {
    const { width, height } = imageInfo(data);
    return { width, height };
  } catch {
    return undefined;
  }
}

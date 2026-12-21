// Turns a page of boxes into a display list: each box's own graphics by its plugin, then its text
// lines, then the boxes inside it.
import type { Block } from '@pageloom/core';
import type {
  DisplayCommand,
  DisplayList,
  GlyphRun,
  Layer,
  Matrix,
  PathData,
  PathSegment,
  Point,
  Size,
} from '@pageloom/display-list';
import { GROUP_BOX_TYPE, type LayoutBox, type LeaderLine } from '../contracts/layout';
import type { Page } from '../contracts/pagination';
import type { PluginRegistry } from '../contracts/plugin';
import { renderError } from '../render/error';

export interface DrawSources {
  plugins: PluginRegistry;
  /** The block that made a box, by its ID. */
  block(id: string): Block | undefined;
  /**
   * The blocks that links lead to and no page has shown yet, each with a block that links to it.
   * Drawing a page notes the place of those on it and takes them out, so what is left after the
   * last page is not in the document.
   */
  targets?: Map<string, string>;
  /** Told of each command before it is kept, and throws once there are too many. */
  count?(command: DisplayCommand): void;
  /** Told, for each command kept, the block whose box drew it, for the design check (adr/0161). */
  owner?(blockId: string | undefined): void;
}

/** The blocks that links on these pages lead to, each with the first block that links to it. */
export function linkTargets(pages: readonly Page[]): Map<string, string> {
  const found = new Map<string, string>();
  const visit = (box: LayoutBox) => {
    for (const line of box.lines ?? []) {
      for (const { target } of line.links ?? []) {
        if ('blockId' in target && !found.has(target.blockId)) {
          found.set(target.blockId, box.source.blockId);
        }
      }
    }
    for (const child of box.children) visit(child);
  };
  for (const page of pages) {
    const running = [page.header, page.footer].flatMap((box) => (box ? [box] : []));
    for (const box of [...page.underlay, ...running, ...page.overlay]) visit(box);
    for (const { box, repeat = [] } of page.content) {
      visit(box);
      for (const again of repeat) visit(again);
    }
  }
  return found;
}

/** A run of a line, moved to its place on the page. */
/** Six decimals: the same matrix in every runtime, whatever its sine and cosine round to. */
const fixed = (n: number) => Math.round(n * 1e6) / 1e6 + 0;

/** Turns by `degrees` clockwise about a point, in the list's space (y downwards). */
function turn(degrees: number, { x: cx, y: cy }: Point): Matrix {
  const radians = (degrees * Math.PI) / 180;
  const cos = fixed(Math.cos(radians));
  const sin = fixed(Math.sin(radians));
  return [cos, sin, -sin, cos, fixed(cx - cos * cx + sin * cy), fixed(cy - sin * cx - cos * cy)];
}

function moved(run: GlyphRun, { x, y }: Point): GlyphRun {
  // Gradient points would have to move too, which nothing needs yet.
  if (run.color.kind !== 'solid') {
    throw renderError('render.unsupported', undefined, 'Gradient text.');
  }
  return { ...run, x: run.x.map((value) => value + x), y: run.y.map((value) => value + y) };
}

/** A leader or decoration of a line, moved to its place on the page. */
function stroked({ x, y, length, stroke }: LeaderLine, origin: Point): DisplayCommand {
  const [left, top] = [origin.x + x, origin.y + y];
  const segments: PathSegment[] = [
    ['M', left, top],
    ['L', left + length, top],
  ];
  return { op: 'path', path: { segments }, stroke };
}

/** A path moved by `origin`. */
function shifted({ segments, ...rest }: PathData, origin: Point): PathData {
  const moved = segments.map((segment): PathSegment => {
    if (segment[0] === 'Z') return segment;
    const values = (segment.slice(1) as number[]).map(
      (v, i) => v + (i % 2 === 0 ? origin.x : origin.y),
    );
    return [segment[0], ...values] as PathSegment;
  });
  return { ...rest, segments: moved };
}

export function drawPage(page: Page, sources: DrawSources): DisplayList {
  const { plugins, block, targets, count } = sources;
  const commands: DisplayCommand[] = [];
  // The opacity a box is drawn in, by which any opacity set inside it is multiplied (adr/0090).
  let faded = 1;
  // Boxes turned around this one: links and anchors stay out of them.
  let turned = 0;
  // Inside a print-only or screen-only block: an inner one adds nothing (adr/0180).
  let layered = false;
  // Paint that reaches an edge of the page runs on into the bleed (adr/0129). Only while nothing is
  // transformed: the stack holds, for each saved state, whether a transform was set in it.
  const bleed = page.print?.bleed ?? 0;
  const transformed: boolean[] = [false];
  const emit = (command: DisplayCommand) => {
    let drawn =
      command.op === 'opacity' && faded < 1
        ? { ...command, value: command.value * faded }
        : command;
    if (bleed > 0) {
      if (drawn.op === 'save') transformed.push(transformed[transformed.length - 1] === true);
      else if (drawn.op === 'restore' && transformed.length > 1) transformed.pop();
      else if (drawn.op === 'transform') transformed[transformed.length - 1] = true;
      else if (transformed[transformed.length - 1] !== true) drawn = bled(drawn, page.size, bleed);
    }
    count?.(drawn);
    sources.owner?.(owners[owners.length - 1]);
    commands.push(drawn);
  };

  // The blocks whose boxes are being drawn, innermost last.
  const owners: string[] = [];
  const box = (target: LayoutBox, origin: Point, tagged: boolean) => {
    owners.push(target.source.blockId);
    let plugin: ReturnType<PluginRegistry['get']>;
    if (target.type !== GROUP_BOX_TYPE) {
      plugin = plugins.get(target.type);
      if (!plugin) throw renderError('template.block_type', target.id, target.type);
    }
    const own = target.id === target.source.blockId ? block(target.id) : undefined;
    // Where a block first appears in the document's own content, which artifacts are not.
    if (tagged && own && turned === 0 && targets?.delete(target.id)) {
      emit({ op: 'anchor', blockId: target.id, x: origin.x, y: origin.y });
    }
    // A block's plugin says what its box is; a box made for no block says so itself.
    const alt = tagged && plugin && own ? plugin.alt?.(own) : undefined;
    // A footnote's paragraph is a note, whatever its plugin says (adr/0128).
    const ownTag =
      tagged && plugin && own
        ? target.tag?.role === 'Note'
          ? target.tag
          : { role: plugin.tags(own), ...(alt !== undefined && { alt }) }
        : undefined;
    const tag = ownTag ?? (tagged ? target.tag : undefined);
    const layer = !layered ? (own as { layer?: Layer } | undefined)?.layer : undefined;
    if (layer) {
      emit({ op: 'beginLayer', layer });
      layered = true;
    }
    if (tag) emit({ op: 'beginTag', ...tag });
    const outer = faded;
    const fading = target.opacity !== undefined && target.opacity < 1;
    if (fading) {
      emit({ op: 'save' });
      emit({ op: 'opacity', value: target.opacity ?? 1 });
      faded = outer * (target.opacity ?? 1);
    }
    const rotation = target.rotation;
    const turning = rotation !== undefined && rotation.degrees % 360 !== 0;
    if (turning) {
      const centre = { x: origin.x + rotation.centre.x, y: origin.y + rotation.centre.y };
      emit({ op: 'save' });
      emit({ op: 'transform', m: turn(rotation.degrees, centre) });
      turned++;
    }
    // The background and border of a container are not part of what it says.
    const decoration = tagged && plugin?.decorative === true;
    if (decoration) emit({ op: 'beginTag', role: 'Artifact' });
    plugin?.draw(target, { origin, emit });
    if (decoration) emit({ op: 'endTag' });
    for (const line of target.lines ?? []) {
      const top = { x: origin.x, y: origin.y + line.y };
      for (const drawn of line.highlights ?? []) emit(stroked(drawn, top));
      for (const drawn of line.leaders ?? []) emit(stroked(drawn, top));
      for (const run of line.runs) emit({ op: 'text', run: moved(run, top) });
      for (const { path, fill } of line.shapes ?? []) {
        emit({ op: 'path', path: shifted(path, top), fill });
      }
      for (const drawn of line.decorations ?? []) emit(stroked(drawn, top));
      for (const { assetId, x, y, width, height } of line.images ?? []) {
        // A picture in a line has no description of its own, so a reader skips it.
        if (tagged) emit({ op: 'beginTag', role: 'Artifact' });
        emit({ op: 'image', assetId, x: top.x + x, y: top.y + y, width, height });
        if (tagged) emit({ op: 'endTag' });
      }
      for (const { rect, target: to, text } of turned > 0 ? [] : (line.links ?? [])) {
        const placedAt = { ...rect, x: top.x + rect.x, y: top.y + rect.y };
        emit({ op: 'link', rect: placedAt, target: to, ...(text !== undefined && { text }) });
      }
    }
    for (const child of target.children) {
      box(child, { x: origin.x + child.x, y: origin.y + child.y }, tagged);
    }
    if (turning) {
      emit({ op: 'restore' });
      turned--;
    }
    if (fading) {
      emit({ op: 'restore' });
      faded = outer;
    }
    if (tag) emit({ op: 'endTag' });
    if (layer) {
      emit({ op: 'endLayer' });
      layered = false;
    }
    owners.pop();
  };
  const placed = (target: LayoutBox, tagged = true) =>
    box(target, { x: target.x, y: target.y }, tagged);
  // Headers, footers, underlays and overlays are not part of the document's reading order.
  const artifact = (targets: readonly LayoutBox[]) => {
    for (const target of targets) {
      emit({ op: 'beginTag', role: 'Artifact' });
      placed(target, false);
      emit({ op: 'endTag' });
    }
  };

  if (page.background) {
    // A form's page is not the document's own content.
    const { id, width, height } = page.background;
    emit({ op: 'beginTag', role: 'Artifact' });
    emit({ op: 'pdfPage', id, x: 0, y: 0, width, height });
    emit({ op: 'endTag' });
  }
  artifact(page.underlay);
  artifact(page.header ? [page.header] : []);
  for (const fragment of page.content) {
    // Repeated rows were read where they first appeared.
    artifact(fragment.repeat ?? []);
    placed(fragment.box);
  }
  artifact(page.footer ? [page.footer] : []);
  artifact(page.overlay);

  const fonts = commands.flatMap((command) => (command.op === 'text' ? [command.run.fontId] : []));
  const images = commands.flatMap((command) => (command.op === 'image' ? [command.assetId] : []));
  const pdfPages = commands.flatMap((command) => (command.op === 'pdfPage' ? [command.id] : []));
  return {
    pageSize: page.size,
    ...(page.print && { print: page.print }),
    commands,
    resources: {
      fonts: [...new Set(fonts)],
      images: [...new Set(images)],
      // Left out where there are none, as lists were before format 3.
      ...(pdfPages.length > 0 && { pdfPages: [...new Set(pdfPages)] }),
    },
  };
}

/** How close to an edge a side counts as touching it, in points. */
const EDGE = 0.01;

/**
 * A filled or clipping rectangle that touches an edge of the page, pushed out by the bleed on that side,
 * so that colour printed to the edge survives a cut that is a little off (adr/0129).
 */
export function bled(command: DisplayCommand, size: Size, bleed: number): DisplayCommand {
  if (command.op !== 'clip' && !(command.op === 'path' && command.fill && !command.stroke)) {
    return command;
  }
  const { segments } = command.path;
  const corners = segments.filter((segment) => segment[0] !== 'Z');
  if (
    corners.length < 4 ||
    corners.length > 5 ||
    corners.some((segment, i) => segment[0] !== (i === 0 ? 'M' : 'L'))
  ) {
    return command;
  }
  const points = corners as (['M', number, number] | ['L', number, number])[];
  const xs = [...new Set(points.map((point) => point[1]))];
  const ys = [...new Set(points.map((point) => point[2]))];
  if (xs.length !== 2 || ys.length !== 2) return command;
  const [left, right] = [Math.min(...xs), Math.max(...xs)];
  const [top, bottom] = [Math.min(...ys), Math.max(...ys)];
  if (left > EDGE && top > EDGE && right < size.width - EDGE && bottom < size.height - EDGE) {
    return command;
  }
  const x = (value: number) => {
    if (value === left && left <= EDGE) return left - bleed;
    if (value === right && right >= size.width - EDGE) return right + bleed;
    return value;
  };
  const y = (value: number) => {
    if (value === top && top <= EDGE) return top - bleed;
    if (value === bottom && bottom >= size.height - EDGE) return bottom + bleed;
    return value;
  };
  const moved = segments.map((segment) =>
    segment[0] === 'Z' ? segment : [segment[0], x(segment[1]), y(segment[2])],
  ) as PathSegment[];
  return { ...command, path: { ...command.path, segments: moved } };
}

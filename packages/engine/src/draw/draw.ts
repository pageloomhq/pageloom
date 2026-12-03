// Turns a page of boxes into a display list: each box's own graphics by its plugin, then its text
// lines, then the boxes inside it.
import type { Block } from '@pageloom/core';
import type {
  DisplayCommand,
  DisplayList,
  GlyphRun,
  PathSegment,
  Point,
} from '@pageloom/display-list';
import { GROUP_BOX_TYPE, type LayoutBox, type LeaderLine } from '../contracts/layout';
import type { Page } from '../contracts/pagination';
import type { PluginRegistry } from '../contracts/plugin';
import { renderError } from '../render/error';

export interface DrawSources {
  plugins: PluginRegistry;
  /** The block that made a box, by its ID. */
  block(id: string): Block | undefined;
}

/** A run of a line, moved to its place on the page. */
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

export function drawPage(page: Page, { plugins, block }: DrawSources): DisplayList {
  const commands: DisplayCommand[] = [];
  const emit = (command: DisplayCommand) => void commands.push(command);

  const box = (target: LayoutBox, origin: Point, tagged: boolean) => {
    let plugin: ReturnType<PluginRegistry['get']>;
    if (target.type !== GROUP_BOX_TYPE) {
      plugin = plugins.get(target.type);
      if (!plugin) throw renderError('template.block_type', target.id, target.type);
    }
    const own = target.id === target.source.blockId ? block(target.id) : undefined;
    const tag = tagged && plugin && own ? plugin.tags(own) : undefined;
    if (tag) emit({ op: 'beginTag', role: tag });
    plugin?.draw(target, { origin, emit });
    for (const line of target.lines ?? []) {
      const top = { x: origin.x, y: origin.y + line.y };
      for (const drawn of line.leaders ?? []) emit(stroked(drawn, top));
      for (const run of line.runs) emit({ op: 'text', run: moved(run, top) });
      for (const drawn of line.decorations ?? []) emit(stroked(drawn, top));
      for (const { rect, target: to } of line.links ?? []) {
        const placedAt = { ...rect, x: top.x + rect.x, y: top.y + rect.y };
        emit({ op: 'link', rect: placedAt, target: to });
      }
    }
    for (const child of target.children) {
      box(child, { x: origin.x + child.x, y: origin.y + child.y }, tagged);
    }
    if (tag) emit({ op: 'endTag' });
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
  return {
    pageSize: page.size,
    commands,
    resources: { fonts: [...new Set(fonts)], images: [] },
  };
}

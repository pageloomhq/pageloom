/// <reference lib="webworker" />
// The studio's engine worker: layouts and page bitmaps off the main thread, so typing and dragging never
// wait for the engine (docs/design/editor.md). The same engine and display list as the PDF; this file only
// loads fonts, keeps the latest layout and draws its pages on an OffscreenCanvas.
import {
  createFontCache,
  createLayoutCache,
  createMemoryResources,
  drawCanvasPage,
  type LaidOutDocument,
  type LoadedFont,
  layoutDocument,
  loadFont,
  RenderError,
  type ResourceProvider,
} from '@pageloom/engine';
import { builtinPlugins } from '@pageloom/plugins';
import { NOTO_FACES } from '@pageloom/print-fonts-noto';
import { PREVIEW_FONTS } from './fonts';
import type { EngineFailure, EngineReply, EngineRequest, PageBox, PageInfo } from './protocol';

const scope = self as unknown as DedicatedWorkerGlobalScope;
const post = (reply: EngineReply, transfer: Transferable[] = []) =>
  scope.postMessage(reply, transfer);

async function fontBytes(file: string): Promise<Uint8Array> {
  const response = await fetch(new URL(`/fonts/${file}`, scope.location.origin));
  if (!response.ok) throw new Error(`fonts/${file}: ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

let resources: Promise<ResourceProvider> | undefined;
const ready = () => {
  resources ??= Promise.all(
    NOTO_FACES.filter((face) => PREVIEW_FONTS.includes(face.file)).map(async (face) => ({
      id: face.file,
      family: face.family,
      weight: face.weight,
      style: face.style,
      scripts: face.scripts,
      data: await fontBytes(face.file),
    })),
  ).then((fonts) => createMemoryResources(fonts));
  return resources;
};
const fontCache = createFontCache({ limit: 32 * 1024 * 1024 });
const layoutCache = createLayoutCache();

/** The newest layout asked for; an older one finishing later is stale. */
let latest = 0;
let current: { id: number; layout: LaidOutDocument; fonts: LoadedFont[] } | undefined;

function failure(error: unknown): EngineFailure {
  if (error instanceof RenderError) {
    const [first] = error.errors;
    return { code: first?.code ?? 'render.failed', message: error.message };
  }
  return { code: 'engine.failed', message: String((error as Error)?.message ?? error) };
}

/** The most boxes sent for one page: enough to select by pointer, small enough to post quickly. */
const MOST_BOXES = 4000;

type Box = { id: string; x: number; y: number; width: number; height: number; children: Box[] };

function boxesOf(roots: Box[]): PageBox[] {
  const out: PageBox[] = [];
  const visit = (box: Box, dx: number, dy: number) => {
    if (out.length >= MOST_BOXES) return;
    const x = dx + box.x;
    const y = dy + box.y;
    out.push({ id: box.id, x, y, width: box.width, height: box.height });
    for (const child of box.children) visit(child, x, y);
  };
  for (const root of roots) visit(root, 0, 0);
  return out;
}

/** Each page's section: the section of the first top-level block on it, else the page before's. */
function pagesOf(template: unknown, laidOut: LaidOutDocument): PageInfo[] {
  const sections = (template as { sections?: { body?: { id?: string }[] }[] }).sections ?? [];
  const sectionOf = new Map<string, number>();
  sections.forEach((section, index) => {
    for (const block of section.body ?? []) if (block.id) sectionOf.set(block.id, index);
  });
  let section = 0;
  return laidOut.pages.map((page) => {
    const first = page.content.find((fragment) => sectionOf.has(fragment.box.id));
    if (first) section = sectionOf.get(first.box.id) as number;
    const roots = [
      ...page.underlay,
      ...page.content.map((fragment) => fragment.box),
      ...(page.header ? [page.header] : []),
      ...(page.footer ? [page.footer] : []),
      ...page.overlay,
    ] as unknown as Box[];
    return { width: page.size.width, height: page.size.height, section, boxes: boxesOf(roots) };
  });
}

async function layout(request: Extract<EngineRequest, { kind: 'layout' }>) {
  latest = request.id;
  const started = performance.now();
  const laidOut = await layoutDocument(request.template, request.data, {
    plugins: builtinPlugins,
    resources: await ready(),
    fontCache,
    layoutCache,
  });
  if (request.id !== latest) return post({ kind: 'stale', id: request.id });
  current = { id: request.id, layout: laidOut, fonts: laidOut.fonts.map(loadFont) };
  post({
    kind: 'laid-out',
    id: request.id,
    pages: pagesOf(request.template, laidOut),
    ms: performance.now() - started,
  });
}

function draw(request: Extract<EngineRequest, { kind: 'draw' }>) {
  if (!current || current.id !== request.layout) return post({ kind: 'stale', id: request.id });
  const started = performance.now();
  const page = current.layout.pages[request.page];
  const list = current.layout.displayLists[request.page];
  if (!page || !list) throw new RangeError(`The layout has no page ${request.page + 1}.`);
  const canvas = new OffscreenCanvas(
    Math.ceil(page.size.width * request.scale),
    Math.ceil(page.size.height * request.scale),
  );
  const surface = canvas.getContext('2d');
  if (!surface) throw new Error('No 2D canvas in this worker.');
  surface.fillStyle = 'white';
  surface.fillRect(0, 0, canvas.width, canvas.height);
  drawCanvasPage(surface as never, list, {
    fonts: current.fonts,
    scale: request.scale,
    createPath: (data) => new Path2D(data),
  });
  const bitmap = canvas.transferToImageBitmap();
  post({ kind: 'drawn', id: request.id, bitmap, ms: performance.now() - started }, [bitmap]);
}

scope.onmessage = async ({ data }: MessageEvent<EngineRequest>) => {
  try {
    if (data.kind === 'layout') await layout(data);
    else draw(data);
  } catch (error) {
    post({ kind: 'failed', id: data.id, error: failure(error) });
  }
};

// HarfBuzz has loaded by the time this runs (the engine waits for it at the top level).
post({ kind: 'ready' });

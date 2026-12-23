/// <reference lib="webworker" />
// The studio's engine worker: layouts and page bitmaps off the main thread, so typing and dragging never
// wait for the engine (docs/design/editor.md). The same engine and display list as the PDF; this file only
// loads fonts, keeps the latest layout and draws its pages on an OffscreenCanvas.

import type { JsonValue, TemplateDocument } from '@pageloom/core';
import {
  createFontCache,
  createLayoutCache,
  createMemoryResources,
  drawCanvasPage,
  forPreview,
  type LaidOutDocument,
  type LoadedFont,
  layoutDocument,
  layoutMath,
  loadFont,
  type MathFont,
  mathCommands,
  mathFont,
  type Pixels,
  RenderError,
  type ResourceProvider,
} from '@pageloom/engine';
import { builtinPlugins } from '@pageloom/plugins';
import { NOTO_FACES } from '@pageloom/print-fonts-noto';
import type { FormulaMark } from '../editor/formula-model';
import { rowKeys } from '../editor/formula-model';
import { editView, TEXT_TYPES } from '../editor/text-view';
import { afterSpaces, lineGeometry } from './caret';
import { createLazyFonts } from './font-provider';
import { BODY_FAMILY, PREVIEW_FONTS, STUDIO_FONTS } from './fonts';
import { createLazyImages } from './image-provider';
import { diffPixels } from './pixel-diff';
import type {
  CatalogFace,
  ComparedPage,
  EngineFailure,
  EngineReply,
  EngineRequest,
  PageBox,
  PageInfo,
  PageText,
  TextLine,
} from './protocol';
import { changedPages } from './same-pages';

const scope = self as unknown as DedicatedWorkerGlobalScope;
const post = (reply: EngineReply, transfer: Transferable[] = []) =>
  scope.postMessage(reply, transfer);

/** An embed token (adr/0194), sent only to the API, never with cookies. */
let bearer: string | null = null;

async function bytesAt(url: string): Promise<Uint8Array> {
  const target = new URL(url, scope.location.origin);
  const api =
    bearer !== null &&
    target.origin === scope.location.origin &&
    target.pathname.startsWith('/v1/');
  const response = await fetch(
    target,
    api
      ? { credentials: 'omit', headers: { authorization: `Bearer ${bearer}` } }
      : { credentials: 'same-origin' },
  );
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}
const fontBytes = (file: string) => bytesAt(`/fonts/${file}`);

const builtinCatalog = (): CatalogFace[] =>
  NOTO_FACES.filter((face) => STUDIO_FONTS.includes(face.file)).map((face) => ({
    id: face.file,
    family: face.family,
    weight: face.weight,
    style: face.style,
    url: `/fonts/${face.file}`,
    scripts: face.scripts,
  }));

// Fonts beyond the bundled ones load when a layout first needs them.
const lazyFonts = createLazyFonts((face) => bytesAt(face.url), BODY_FAMILY);
// Pictures load on first use too; the layout waits for them, once.
const lazyImages = createLazyImages(bytesAt);
lazyFonts.setCatalog(builtinCatalog());
let waitingForFonts = false;
/** Once the fonts a layout asked for arrive, the editor is told to lay out again. */
function afterFonts() {
  if (waitingForFonts) return;
  waitingForFonts = true;
  void lazyFonts.settled().then((any) => {
    waitingForFonts = false;
    if (any || lazyFonts.failed().length > 0) {
      post({ kind: 'fonts-loaded', failed: lazyFonts.failed() });
    }
  });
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

// A font is loaded once: HarfBuzz faces and glyph outlines are kept across layouts, so typing does not
// load fonts again for every keystroke.
const loadedFonts = new WeakMap<Uint8Array, LoadedFont>();
function loaded(font: LaidOutDocument['fonts'][number]): LoadedFont {
  let found = loadedFonts.get(font.data);
  if (!found) {
    found = loadFont(font);
    loadedFonts.set(font.data, found);
  }
  return found;
}

/** The newest layout asked for; an older one finishing later is stale. */
let latest = 0;
let current:
  | {
      id: number;
      layout: LaidOutDocument;
      fonts: LoadedFont[];
      images: ReadonlyMap<string, ImageBitmap>;
    }
  | undefined;

/** Pictures decoded for the canvas, by ID, kept while layouts use them. */
const decoded = new Map<string, Promise<ImageBitmap | null>>();

/** The layout's pictures, decoded as the PDF shows them: not turned, colours as they are. */
async function decodeImages(
  images: LaidOutDocument['images'],
): Promise<ReadonlyMap<string, ImageBitmap>> {
  const used = new Set(images.map((image) => image.id));
  for (const [id, bitmap] of decoded) {
    if (used.has(id)) continue;
    decoded.delete(id);
    void bitmap.then((done) => done?.close());
  }
  const out = new Map<string, ImageBitmap>();
  for (const { id, data } of images) {
    let found = decoded.get(id);
    if (!found) {
      found = createImageBitmap(new Blob([forPreview(data).slice()]), {
        colorSpaceConversion: 'none',
      }).catch(() => null);
      decoded.set(id, found);
    }
    const bitmap = await found;
    if (bitmap) out.set(id, bitmap);
  }
  return out;
}

/** Pictures as pixels for the design check's contrast, at most 256 on a side, by asset ID. */
const pixelCache = new Map<string, Pixels | null>();
const MOST_PIXEL_SETS = 64;
const PIXEL_SIDE = 256;

/** Decodes the pictures the check has no pixels for yet; whether any were added. */
async function addPixels(images: LaidOutDocument['images']): Promise<boolean> {
  let added = false;
  for (const { id, data } of images) {
    if (pixelCache.has(id)) continue;
    let found: Pixels | null = null;
    try {
      const bitmap = await createImageBitmap(new Blob([forPreview(data).slice()]), {
        colorSpaceConversion: 'none',
      });
      const shrink = Math.min(1, PIXEL_SIDE / Math.max(bitmap.width, bitmap.height));
      const width = Math.max(1, Math.round(bitmap.width * shrink));
      const height = Math.max(1, Math.round(bitmap.height * shrink));
      const canvas = new OffscreenCanvas(width, height);
      const context = canvas.getContext('2d');
      if (context) {
        context.drawImage(bitmap, 0, 0, width, height);
        found = { width, height, data: context.getImageData(0, 0, width, height).data };
      }
      bitmap.close();
    } catch {
      found = null;
    }
    if (pixelCache.size >= MOST_PIXEL_SETS) {
      const [oldest] = pixelCache.keys();
      if (oldest !== undefined) pixelCache.delete(oldest);
    }
    pixelCache.set(id, found);
    added = true;
  }
  return added;
}

/** The design check of the template as it prints (adr/0161). */
async function check(request: Extract<EngineRequest, { kind: 'check' }>) {
  const started = performance.now();
  const run = async () =>
    layoutDocument(request.template, request.data, {
      plugins: builtinPlugins,
      resources: lazyImages.provider(lazyFonts.provider(await ready())),
      fontCache,
      designCheck: { ...request.settings, pixels: (id) => pixelCache.get(id) ?? undefined },
    });
  let laidOut = await run();
  // Text on a picture is judged once its pixels are known: the first time, they are decoded and the
  // check runs again.
  if (await addPixels(laidOut.images)) laidOut = await run();
  post({
    kind: 'checked',
    id: request.id,
    design: laidOut.report.design ?? [],
    ms: performance.now() - started,
  });
}

// ---- The publish dialog's visual diffs (adr/0162) ----

/** A page drawn on a canvas of its own, white under it; null past the document's end. */
function drawToCanvas(
  laidOut: LaidOutDocument,
  fonts: LoadedFont[],
  images: ReadonlyMap<string, ImageBitmap>,
  index: number,
  scale: number,
): OffscreenCanvas | null {
  const page = laidOut.pages[index];
  const list = laidOut.displayLists[index];
  if (!page || !list) return null;
  const canvas = new OffscreenCanvas(
    Math.ceil(page.size.width * scale),
    Math.ceil(page.size.height * scale),
  );
  const surface = canvas.getContext('2d');
  if (!surface) throw new Error('No 2D canvas in this worker.');
  surface.fillStyle = 'white';
  surface.fillRect(0, 0, canvas.width, canvas.height);
  drawCanvasPage(surface as never, list, {
    fonts,
    images,
    scale,
    createPath: (data) => new Path2D(data),
  });
  return canvas;
}

/** Pictures for a comparison, decoded apart from the editor's, which keeps only its own layout's. */
async function decodeOwn(images: LaidOutDocument['images']): Promise<Map<string, ImageBitmap>> {
  const out = new Map<string, ImageBitmap>();
  for (const { id, data } of images) {
    const bitmap = await createImageBitmap(new Blob([forPreview(data).slice()]), {
      colorSpaceConversion: 'none',
    }).catch(() => null);
    if (bitmap) out.set(id, bitmap);
  }
  return out;
}

const pixelsOf = (canvas: OffscreenCanvas) => {
  const context = canvas.getContext('2d') as OffscreenCanvasRenderingContext2D;
  return {
    width: canvas.width,
    height: canvas.height,
    data: context.getImageData(0, 0, canvas.width, canvas.height).data,
  };
};

/** A template laid out as it prints, apart from the editor's latest layout. */
async function layOut(template: unknown, data: JsonValue, profile?: string) {
  const run = async () =>
    layoutDocument(template, data, {
      plugins: builtinPlugins,
      resources: lazyImages.provider(lazyFonts.provider(await ready())),
      fontCache,
      ...(profile !== undefined && { profile }),
    });
  try {
    return await run();
  } catch (error) {
    // A font still loading: wait for it, then once more (as `layout` does).
    if (!(await lazyFonts.settled())) throw error;
    return run();
  }
}

/** One page of a template as it prints, such as a starter's first page for the gallery (adr/0163). */
async function thumbnail(request: Extract<EngineRequest, { kind: 'thumbnail' }>) {
  const started = performance.now();
  const laidOut = await layOut(request.template, request.data);
  afterFonts();
  const images = await decodeOwn(laidOut.images);
  const canvas = drawToCanvas(
    laidOut,
    laidOut.fonts.map(loaded),
    images,
    request.page - 1,
    request.scale,
  );
  for (const bitmap of images.values()) bitmap.close();
  const bitmap = canvas ? canvas.transferToImageBitmap() : null;
  post(
    {
      kind: 'thumbnail',
      id: request.id,
      bitmap,
      pages: laidOut.pages.length,
      ms: performance.now() - started,
    },
    bitmap ? [bitmap] : [],
  );
}

async function compare(request: Extract<EngineRequest, { kind: 'compare' }>) {
  const started = performance.now();
  const before = await layOut(request.before.template, request.before.data, request.before.profile);
  const after = await layOut(request.after.template, request.after.data, request.after.profile);
  afterFonts();
  const sides = await Promise.all(
    [before, after].map(async (laidOut) => ({
      laidOut,
      fonts: laidOut.fonts.map(loaded),
      images: await decodeOwn(laidOut.images),
    })),
  );
  const pages: ComparedPage[] = [];
  const transfer: ImageBitmap[] = [];
  for (const number of request.pages) {
    const [a, b] = sides.map((side) =>
      drawToCanvas(side.laidOut, side.fonts, side.images, number - 1, request.scale),
    );
    let diff: ImageBitmap | null = null;
    let share = 1;
    if (a && b) {
      const result = diffPixels(pixelsOf(a), pixelsOf(b));
      share = result.share;
      const canvas = new OffscreenCanvas(result.overlay.width, result.overlay.height);
      (canvas.getContext('2d') as OffscreenCanvasRenderingContext2D).putImageData(
        new ImageData(result.overlay.data as never, result.overlay.width, result.overlay.height),
        0,
        0,
      );
      diff = canvas.transferToImageBitmap();
    }
    const page: ComparedPage = {
      page: number,
      before: a ? a.transferToImageBitmap() : null,
      after: b ? b.transferToImageBitmap() : null,
      diff,
      share,
    };
    for (const bitmap of [page.before, page.after, page.diff]) if (bitmap) transfer.push(bitmap);
    pages.push(page);
  }
  for (const side of sides) for (const bitmap of side.images.values()) bitmap.close();
  post({ kind: 'compared', id: request.id, pages, ms: performance.now() - started }, transfer);
}

function failure(error: unknown): EngineFailure {
  if (error instanceof RenderError) {
    const [first] = error.errors;
    return { code: first?.code ?? 'render.failed', message: error.message };
  }
  return { code: 'engine.failed', message: String((error as Error)?.message ?? error) };
}

/** The most boxes sent for one page: enough to select by pointer, small enough to post quickly. */
const MOST_BOXES = 4000;

type Box = {
  id: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  children: Box[];
  lines?: LaidOutDocument['pages'][number]['content'][number]['box']['lines'];
};
/**
 * How much text the engine set in front of each editable block's own: a list item's marker and tab
 * (adr/0077). The editor's offsets start after it.
 */
function prefixes(laidOut: LaidOutDocument, lengths: ReadonlyMap<string, number>) {
  const ends = new Map<string, number>();
  const visit = (box: Box) => {
    if (box.lines && lengths.has(box.id)) {
      for (const line of box.lines) ends.set(box.id, Math.max(ends.get(box.id) ?? 0, line.end));
    }
    for (const child of box.children) visit(child);
  };
  for (const page of laidOut.pages) {
    for (const root of [
      ...page.underlay,
      ...page.content.map((fragment) => fragment.box),
      ...(page.header ? [page.header] : []),
      ...(page.footer ? [page.footer] : []),
      ...page.overlay,
    ] as unknown as Box[])
      visit(root);
  }
  // A block with no lines yet (an empty paragraph) has nothing in front of it.
  const out = new Map<string, number>([...lengths.keys()].map((id) => [id, 0]));
  for (const [id, end] of ends) out.set(id, Math.max(0, end - (lengths.get(id) ?? end)));
  return out;
}

/** What the ends of the blocks' texts need: see `afterSpaces`. */
interface TextEnds {
  /** Without the spaces they end with. */
  lengths: ReadonlyMap<string, number>;
  trailing: ReadonlyMap<string, number>;
  /** The width of a space in a font of the layout, in points. */
  spaceWidth(fontId: string, size: number): number;
}

function boxesOf(
  roots: Box[],
  prefix: ReadonlyMap<string, number>,
  { trailing, lengths, spaceWidth }: TextEnds,
): { boxes: PageBox[]; texts: PageText[] } {
  const boxes: PageBox[] = [];
  const texts: PageText[] = [];
  const visit = (box: Box, dx: number, dy: number) => {
    if (boxes.length >= MOST_BOXES) return;
    const x = dx + box.x;
    const y = dy + box.y;
    const shown =
      box.type === 'image'
        ? (box as { content?: { shown?: { x: number; y: number; width: number; height: number } } })
            .content?.shown
        : undefined;
    boxes.push({
      id: box.id,
      x,
      y,
      width: box.width,
      height: box.height,
      ...(shown && {
        picture: { x: x + shown.x, y: y + shown.y, width: shown.width, height: shown.height },
      }),
    });
    const skip = prefix.get(box.id);
    if (box.lines && TEXT_TYPES.has(box.type) && skip !== undefined) {
      texts.push({
        id: box.id,
        x,
        y,
        width: box.width,
        height: box.height,
        lines: box.lines
          .filter((line) => line.end >= skip)
          .map((line): TextLine => {
            const cut = Math.max(0, skip - line.start);
            const geometry = lineGeometry(line);
            const alt: number[] = [];
            for (let i = 0; i < (geometry.alt?.length ?? 0); i += 2) {
              const at = (geometry.alt?.[i] ?? 0) - cut;
              if (at >= 0) alt.push(at, x + (geometry.alt?.[i + 1] ?? 0));
            }
            const last = line.runs.at(-1);
            const end = line.end - skip;
            const spaces =
              line === box.lines?.at(-1) && end === lengths.get(box.id)
                ? (trailing.get(box.id) ?? 0)
                : 0;
            const drawn = geometry.xs.slice(cut).map((value) => x + value);
            const xs =
              spaces && last
                ? afterSpaces(drawn, spaces, spaceWidth(last.fontId, last.size), [x, x + box.width])
                : drawn;
            // The spaces after the text have no characters drawn, so their spans are empty.
            const after = xs.slice(drawn.length).flatMap((value) => [value, value]);
            return {
              y: y + line.y,
              height: line.height,
              baseline: line.baseline,
              ...(last && { size: Math.max(...line.runs.map((run) => run.size)) }),
              start: line.start + cut - skip,
              end: line.end - skip + xs.length - drawn.length,
              xs,
              ...(geometry.spans && {
                spans: [...geometry.spans.slice(cut * 2).map((value) => x + value), ...after],
              }),
              ...(alt.length > 0 && { alt }),
            };
          }),
      });
    }
    for (const child of box.children) visit(child, x, y);
  };
  for (const root of roots) visit(root, 0, 0);
  return { boxes, texts };
}

/** Each page's section: the section of the first top-level block on it, else the page before's. */
function pagesOf(template: unknown, laidOut: LaidOutDocument, ends: TextEnds): PageInfo[] {
  const prefix = prefixes(laidOut, ends.lengths);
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
    return {
      width: page.size.width,
      height: page.size.height,
      section,
      ...boxesOf(roots, prefix, ends),
    };
  });
}

/** The pages of the layout sent last, as the page side holds them. */
let sentPages: PageInfo[] = [];

async function layout(request: Extract<EngineRequest, { kind: 'layout' }>) {
  latest = request.id;
  const started = performance.now();
  const view = request.edit
    ? editView(request.template as TemplateDocument, request.edit === 'running')
    : { template: request.template, lengths: new Map(), trailing: new Map() };
  const run = async () =>
    layoutDocument(view.template, request.data, {
      plugins: builtinPlugins,
      resources: lazyImages.provider(lazyFonts.provider(await ready())),
      fontCache,
      layoutCache,
    });
  let laidOut: LaidOutDocument;
  const fontsBefore = lazyFonts.loadedCount();
  try {
    laidOut = await run();
  } catch (error) {
    // Text in a script whose font was still loading (the first Arabic or Hindi letter typed): wait for
    // the fonts it asked for, then lay out once more. Another layout may have waited for the same
    // font already, so a font that arrived since this one began counts too.
    const arrived = await lazyFonts.settled();
    if (!arrived && lazyFonts.loadedCount() === fontsBefore) throw error;
    laidOut = await run();
  }
  afterFonts();
  const images = await decodeImages(laidOut.images);
  if (request.id !== latest) return post({ kind: 'stale', id: request.id });
  current = { id: request.id, layout: laidOut, fonts: laidOut.fonts.map(loaded), images };
  const { fonts } = current;
  const pages = pagesOf(request.template, laidOut, {
    lengths: view.lengths,
    trailing: view.trailing,
    spaceWidth: (fontId, size) => {
      const font = fonts[laidOut.fonts.findIndex((each) => each.id === fontId)];
      const glyph = font?.font.nominalGlyph(0x20);
      return font && glyph !== undefined
        ? (font.font.glyphHAdvance(glyph) * size) / font.unitsPerEm
        : size / 4;
    },
  });
  const changed = changedPages(pages, sentPages);
  sentPages = pages;
  post({
    kind: 'laid-out',
    id: request.id,
    pages: changed,
    ms: performance.now() - started,
  });
  // The pages the editor shows are drawn right away, saving a round trip per keystroke.
  for (const page of request.draw?.pages ?? []) {
    if (page < laidOut.pages.length) {
      draw({
        kind: 'draw',
        id: request.id,
        layout: request.id,
        page,
        scale: request.draw?.scale ?? 1,
      });
    }
  }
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
    images: current.images,
    scale: request.scale,
    createPath: (data) => new Path2D(data),
  });
  const bitmap = canvas.transferToImageBitmap();
  post(
    { kind: 'drawn', id: request.id, page: request.page, bitmap, ms: performance.now() - started },
    [bitmap],
  );
}

// ---- The formula editor's drawing (adr/0159) ----

const MATH_FILE = 'NotoSansMath-Regular.ttf';
let math: Promise<{ font: MathFont; loaded: LoadedFont }> | undefined;
const mathReady = () => {
  math ??= fontBytes(MATH_FILE).then((data) => {
    const source = { id: MATH_FILE, data };
    const loadedFont = loadFont(source);
    const font = mathFont(source, loadedFont);
    if (!font) throw new Error('The math font has no MATH table.');
    return { font, loaded: loadedFont };
  });
  return math;
};

async function formula(request: Extract<EngineRequest, { kind: 'formula' }>) {
  const started = performance.now();
  const { font, loaded: face } = await mathReady();
  const box = layoutMath(request.tree, {
    font,
    size: request.size,
    style: request.display ? 'display' : 'text',
    marks: rowKeys(request.tree),
  });
  const pad = Math.round(request.size * 0.4);
  const width = box.width + 2 * pad;
  const height = box.ascent + box.descent + 2 * pad;
  const baseline = pad + box.ascent;
  const marks: FormulaMark[] = [];
  for (const item of box.items) {
    if (item.k !== 'mark') continue;
    marks.push({
      row: item.row,
      index: item.index,
      x: pad + item.x,
      top: baseline - item.y - item.ascent,
      bottom: baseline - item.y + item.descent,
      ...(item.width !== undefined && { width: item.width }),
    });
  }
  const commands = mathCommands(box, {
    fontId: MATH_FILE,
    x: pad,
    baseline,
    color: { kind: 'solid', color: [0, 0, 0] },
  });
  const canvas = new OffscreenCanvas(
    Math.max(1, Math.ceil(width * request.scale)),
    Math.max(1, Math.ceil(height * request.scale)),
  );
  const surface = canvas.getContext('2d');
  if (!surface) throw new Error('No 2D canvas in this worker.');
  drawCanvasPage(
    surface as never,
    { pageSize: { width, height }, commands, resources: { fonts: [MATH_FILE], images: [] } },
    { fonts: [face], scale: request.scale, createPath: (data) => new Path2D(data) },
  );
  const bitmap = canvas.transferToImageBitmap();
  post(
    {
      kind: 'formula-drawn',
      id: request.id,
      bitmap,
      width,
      height,
      baseline,
      marks,
      ms: performance.now() - started,
    },
    [bitmap],
  );
}

scope.onmessage = async ({ data }: MessageEvent<EngineRequest>) => {
  try {
    if (data.kind === 'layout') await layout(data);
    else if (data.kind === 'formula') await formula(data);
    else if (data.kind === 'check') await check(data);
    else if (data.kind === 'compare') await compare(data);
    else if (data.kind === 'thumbnail') await thumbnail(data);
    else if (data.kind === 'fonts') {
      lazyFonts.setCatalog([...builtinCatalog(), ...data.faces]);
      // Text set in a stand-in before the list arrived can now load its own font.
      post({ kind: 'fonts-loaded', failed: lazyFonts.failed() });
    } else if (data.kind === 'auth') {
      bearer = data.token;
    } else if (data.kind === 'assets') {
      // Pages laid out before the pictures could load are laid out again.
      if (lazyImages.setBase(data.base)) post({ kind: 'fonts-loaded', failed: lazyFonts.failed() });
    } else draw(data);
  } catch (error) {
    post({ kind: 'failed', id: data.id, error: failure(error) });
  }
};

// HarfBuzz has loaded by the time this runs (the engine waits for it at the top level).
post({ kind: 'ready' });

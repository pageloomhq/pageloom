// The page side of the engine worker: promises for layouts and page bitmaps. Only the newest layout is
// answered; an older one rejects with `StaleLayout`, which callers ignore.
import type { JsonValue, MathRow } from '@pageloom/core';
import type { DesignIssue, DesignSettings } from '@pageloom/engine';
import type {
  CatalogFace,
  ComparedPage,
  EngineFailure,
  EngineReply,
  EngineRequest,
  PageInfo,
} from './protocol';
import { allPages } from './same-pages';

export class StaleLayout extends Error {
  override name = 'StaleLayout';
}

export class EngineError extends Error {
  override name = 'EngineError';
  readonly code: string;
  constructor({ code, message }: EngineFailure) {
    super(message);
    this.code = code;
  }
}

export interface Layout {
  id: number;
  pages: PageInfo[];
  ms: number;
}

type Pending = { resolve(reply: EngineReply): void; reject(error: Error): void };

export interface EngineClient {
  /** `draw` asks for pages to be drawn as soon as the layout is done; `draw()` then gets them. */
  layout(
    template: unknown,
    data: JsonValue,
    edit?: boolean | 'running',
    draw?: { pages: number[]; scale: number },
  ): Promise<Layout>;
  draw(layout: number, page: number, scale: number): Promise<{ bitmap: ImageBitmap; ms: number }>;
  /** The design check of the template as it prints (adr/0161); the latest layout stays as it is. */
  check(
    template: unknown,
    data: JsonValue,
    settings: DesignSettings,
  ): Promise<{ design: DesignIssue[]; ms: number }>;
  /**
   * The publish dialog's visual diffs (adr/0162): `pages` (from 1) of the published version and the draft,
   * drawn as they print, with their difference. The latest layout stays as it is.
   */
  compare(
    before: { template: unknown; data: JsonValue; profile: string },
    after: { template: unknown; data: JsonValue; profile?: string },
    pages: number[],
    scale: number,
  ): Promise<{ pages: ComparedPage[]; ms: number }>;
  /** One page (from 1) of a template as it prints, with its page count; the latest layout stays. */
  thumbnail(
    template: unknown,
    data: JsonValue,
    page: number,
    scale: number,
  ): Promise<{ bitmap: ImageBitmap | null; pages: number; ms: number }>;
  /** The formula editor's drawing of a math tree, with its caret marks (adr/0159). */
  formula(
    tree: MathRow,
    size: number,
    display: boolean,
    scale: number,
  ): Promise<Omit<Extract<EngineReply, { kind: 'formula-drawn' }>, 'kind' | 'id'>>;
  /** Resolves once the worker has loaded the engine and HarfBuzz. */
  ready: Promise<void>;
  /**
   * Called with each page drawn together with a layout as soon as it arrives, before anyone asks for it;
   * returning true takes it, so `draw()` is not answered with it.
   */
  onEarlyPage(
    handler:
      | ((layout: number, page: number, drawn: { bitmap: ImageBitmap; ms: number }) => boolean)
      | null,
  ): void;
  /** The workspace's font faces, which the worker loads when a layout first uses them. */
  setFonts(faces: CatalogFace[]): void;
  /** Where the workspace's pictures are, for templates that show them. */
  setAssets(base: string | null): void;
  /** The embed token for fonts and pictures (adr/0194); null for the session cookie. */
  setToken(token: string | null): void;
  /** Called when fonts a layout asked for have arrived (lay out again) or failed, by family. */
  onFontsLoaded(handler: ((failed: string[]) => void) | null): void;
  dispose(): void;
}

/** Starts a worker from `create` (a test may pass its own) and talks to it. */
export function createEngineClient(
  create: () => Worker = () =>
    new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'engine' }),
): EngineClient {
  const worker = create();
  const pending = new Map<number, Pending>();
  type Drawn = { bitmap: ImageBitmap; ms: number };
  /** Pages drawn with a layout, by `layout:page`. */
  const early = new Map<
    string,
    { scale: number; promise: Promise<Drawn>; resolve(d: Drawn): void; reject(e: Error): void }
  >();
  const dropEarly = (layout: number, error: Error) => {
    for (const [key, entry] of early) {
      if (key.startsWith(`${layout}:`)) {
        entry.reject(error);
        early.delete(key);
      }
    }
  };
  let earlyHandler:
    | ((layout: number, page: number, drawn: { bitmap: ImageBitmap; ms: number }) => boolean)
    | null = null;
  let next = 1;
  const started = new Promise<void>((resolve) => {
    worker.addEventListener('message', function first({ data }: MessageEvent<EngineReply>) {
      if (data.kind === 'ready') {
        worker.removeEventListener('message', first);
        resolve();
      }
    });
  });
  let lastPages: PageInfo[] = [];
  let fontsHandler: ((failed: string[]) => void) | null = null;
  worker.addEventListener('message', ({ data }: MessageEvent<EngineReply>) => {
    if (data.kind === 'ready') return;
    if (data.kind === 'fonts-loaded') {
      fontsHandler?.(data.failed);
      return;
    }
    // Every layout sent is kept, also one nobody waits for: the next is sent as what changed since.
    if (data.kind === 'laid-out') {
      lastPages = allPages(data.pages, lastPages);
      data.pages = lastPages;
    }
    const waiting = pending.get(data.id);
    if (data.kind === 'drawn' && !waiting) {
      const key = `${data.id}:${data.page}`;
      const drawn = { bitmap: data.bitmap, ms: data.ms };
      if (earlyHandler?.(data.id, data.page, drawn)) early.delete(key);
      else early.get(key)?.resolve(drawn);
      return;
    }
    if (data.kind === 'stale' || data.kind === 'failed') {
      dropEarly(data.id, data.kind === 'stale' ? new StaleLayout() : new EngineError(data.error));
    }
    if (!waiting) return;
    pending.delete(data.id);
    if (data.kind === 'stale') waiting.reject(new StaleLayout());
    else if (data.kind === 'failed') waiting.reject(new EngineError(data.error));
    else waiting.resolve(data);
  });

  async function send<K extends EngineReply['kind']>(
    request: Omit<EngineRequest, 'id'>,
    before?: (id: number) => void,
  ): Promise<Extract<EngineReply, { kind: K }>> {
    await started;
    const id = next++;
    before?.(id);
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve: resolve as Pending['resolve'], reject });
      worker.postMessage({ ...request, id } as EngineRequest);
    });
  }

  return {
    ready: started,
    onEarlyPage(handler) {
      earlyHandler = handler;
    },
    async layout(template, data, edit = false, draw) {
      const reply = await send<'laid-out'>(
        { kind: 'layout', template, data, edit, ...(draw && { draw }) } as never,
        (id) => {
          for (const page of draw?.pages ?? []) {
            let resolve!: (d: Drawn) => void;
            let reject!: (e: Error) => void;
            const promise = new Promise<Drawn>((yes, no) => {
              resolve = yes;
              reject = no;
            });
            // Nobody may ask for it: a rejection then is not an error.
            promise.catch(() => {});
            early.set(`${id}:${page}`, { scale: draw?.scale ?? 1, promise, resolve, reject });
          }
        },
      );
      // Pages past the end of the new layout are never drawn; those of older layouts are let go.
      for (const [key, entry] of early) {
        const [layout, page] = key.split(':').map(Number);
        if ((layout ?? 0) < reply.id) {
          void entry.promise.then(
            ({ bitmap }) => bitmap.close(),
            () => {},
          );
          early.delete(key);
        } else if (layout === reply.id && (page ?? 0) >= reply.pages.length) {
          entry.reject(new StaleLayout());
          early.delete(key);
        }
      }
      return { id: reply.id, pages: reply.pages as PageInfo[], ms: reply.ms };
    },
    async check(template, data, settings) {
      const reply = await send<'checked'>({ kind: 'check', template, data, settings } as never);
      return { design: reply.design, ms: reply.ms };
    },
    async compare(before, after, pages, scale) {
      const reply = await send<'compared'>({
        kind: 'compare',
        before,
        after,
        pages,
        scale,
      } as never);
      return { pages: reply.pages, ms: reply.ms };
    },
    async thumbnail(template, data, page, scale) {
      const reply = await send<'thumbnail'>({
        kind: 'thumbnail',
        template,
        data,
        page,
        scale,
      } as never);
      return { bitmap: reply.bitmap, pages: reply.pages, ms: reply.ms };
    },
    async formula(tree, size, display, scale) {
      const {
        kind: _kind,
        id: _id,
        ...drawn
      } = await send<'formula-drawn'>({
        kind: 'formula',
        tree,
        size,
        display,
        scale,
      } as never);
      return drawn;
    },
    async draw(layout, page, scale) {
      const ready = early.get(`${layout}:${page}`);
      if (ready) {
        early.delete(`${layout}:${page}`);
        if (Math.abs(ready.scale - scale) < 1e-6) return ready.promise;
        void ready.promise.then(
          ({ bitmap }) => bitmap.close(),
          () => {},
        );
      }
      const reply = await send<'drawn'>({ kind: 'draw', layout, page, scale } as never);
      return { bitmap: reply.bitmap, ms: reply.ms };
    },
    setAssets(base) {
      void started.then(() =>
        worker.postMessage({ kind: 'assets', id: next++, base } satisfies EngineRequest),
      );
    },
    setToken(token) {
      void started.then(() =>
        worker.postMessage({ kind: 'auth', id: next++, token } satisfies EngineRequest),
      );
    },
    setFonts(faces) {
      void started.then(() =>
        worker.postMessage({ kind: 'fonts', id: next++, faces } satisfies EngineRequest),
      );
    },
    onFontsLoaded(handler) {
      fontsHandler = handler;
    },
    dispose() {
      worker.terminate();
      for (const waiting of pending.values()) waiting.reject(new StaleLayout());
      for (const entry of early.values()) entry.reject(new StaleLayout());
      early.clear();
      pending.clear();
    },
  };
}

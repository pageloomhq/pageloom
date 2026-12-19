// The page side of the engine worker: promises for layouts and page bitmaps. Only the newest layout is
// answered; an older one rejects with `StaleLayout`, which callers ignore.
import type { JsonValue } from '@pageloom/core';
import type { EngineFailure, EngineReply, EngineRequest, PageInfo } from './protocol';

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
  layout(template: unknown, data: JsonValue): Promise<Layout>;
  draw(layout: number, page: number, scale: number): Promise<{ bitmap: ImageBitmap; ms: number }>;
  /** Resolves once the worker has loaded the engine and HarfBuzz. */
  ready: Promise<void>;
  dispose(): void;
}

/** Starts a worker from `create` (a test may pass its own) and talks to it. */
export function createEngineClient(
  create: () => Worker = () =>
    new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'engine' }),
): EngineClient {
  const worker = create();
  const pending = new Map<number, Pending>();
  let next = 1;
  const started = new Promise<void>((resolve) => {
    worker.addEventListener('message', function first({ data }: MessageEvent<EngineReply>) {
      if (data.kind === 'ready') {
        worker.removeEventListener('message', first);
        resolve();
      }
    });
  });
  worker.addEventListener('message', ({ data }: MessageEvent<EngineReply>) => {
    if (data.kind === 'ready') return;
    const waiting = pending.get(data.id);
    if (!waiting) return;
    pending.delete(data.id);
    if (data.kind === 'stale') waiting.reject(new StaleLayout());
    else if (data.kind === 'failed') waiting.reject(new EngineError(data.error));
    else waiting.resolve(data);
  });

  async function send<K extends EngineReply['kind']>(
    request: Omit<EngineRequest, 'id'>,
  ): Promise<Extract<EngineReply, { kind: K }>> {
    await started;
    const id = next++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve: resolve as Pending['resolve'], reject });
      worker.postMessage({ ...request, id } as EngineRequest);
    });
  }

  return {
    ready: started,
    async layout(template, data) {
      const reply = await send<'laid-out'>({ kind: 'layout', template, data } as never);
      return { id: reply.id, pages: reply.pages, ms: reply.ms };
    },
    async draw(layout, page, scale) {
      const reply = await send<'drawn'>({ kind: 'draw', layout, page, scale } as never);
      return { bitmap: reply.bitmap, ms: reply.ms };
    },
    dispose() {
      worker.terminate();
      for (const waiting of pending.values()) waiting.reject(new StaleLayout());
      pending.clear();
    },
  };
}

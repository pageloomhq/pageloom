// A pool of render threads (adr/0136), so a bulk job uses every core and a record that takes too long
// is stopped: its thread is terminated and replaced. Server only.
import { Worker } from 'node:worker_threads';
import type { JsonValue } from '@pageloom/core';
import { RenderError } from '@pageloom/engine';
import type { OwnFont, RenderOutput } from './render';
import type { ThreadReply } from './thread';

export interface RenderTask {
  /** Names the template, so each thread is sent it once. */
  templateKey: string;
  template: unknown;
  /** The template's asset images, sent with it. */
  images?: readonly { id: string; data: Uint8Array }[] | undefined;
  /** The workspace fonts the template names, sent with it. */
  fonts?: readonly OwnFont[] | undefined;
  /** Post-processing of each file (adr/0148), sent with every record. */
  output?: RenderOutput | undefined;
  /** The PDF assets section backgrounds name, sent with it. */
  pdfs?: readonly { id: string; data: Uint8Array }[] | undefined;
  data: JsonValue;
  profile: string;
  now: Date;
  maxPages: number;
}

/** A record that ran past the pool's time limit. */
export class RenderTimeout extends Error {
  override name = 'RenderTimeout';
}

export interface RenderPool {
  readonly size: number;
  render(task: RenderTask): Promise<{ pdf: Uint8Array; pages: number }>;
  close(): Promise<void>;
}

interface Slot {
  worker: Worker;
  busy: boolean;
  templateKey?: string;
}

export interface RenderPoolOptions {
  /**
   * Threads; default 1. Rendering already keeps more than one core busy (the engine's WebAssembly and
   * the garbage collector), so throughput comes from more worker processes, not more threads; the pool
   * is there to stop a record that runs too long.
   */
  size?: number;
  /** Time one record may take; default 60 s. */
  timeoutMs?: number;
  /** Heap limit of each thread in MB; default 1024. */
  memoryMb?: number;
}

export function createRenderPool(options: RenderPoolOptions = {}): RenderPool {
  const size = options.size ?? 1;
  const timeoutMs = options.timeoutMs ?? 60_000;
  const memoryMb = options.memoryMb ?? 1_024;
  const spawn = (): Slot => {
    const worker = new Worker(new URL('./thread.ts', import.meta.url), {
      resourceLimits: { maxOldGenerationSizeMb: memoryMb },
    });
    // An idle pool does not keep the process running.
    worker.unref();
    return { worker, busy: false };
  };
  const slots = Array.from({ length: size }, spawn);
  const waiting: ((slot: Slot) => void)[] = [];
  let nextId = 0;
  let closed = false;

  const take = (): Promise<Slot> => {
    const free = slots.find((slot) => !slot.busy);
    if (free) {
      free.busy = true;
      return Promise.resolve(free);
    }
    return new Promise((resolve) => waiting.push(resolve));
  };
  const give = (slot: Slot) => {
    const next = waiting.shift();
    if (next) next(slot);
    else slot.busy = false;
  };
  const replace = (slot: Slot): Slot => {
    void slot.worker.terminate();
    const fresh = { ...spawn(), busy: true };
    slots[slots.indexOf(slot)] = fresh;
    return fresh;
  };

  return {
    size,
    async render(task) {
      if (closed) throw new Error('the render pool is closed');
      let slot = await take();
      const id = nextId++;
      const sendTemplate = slot.templateKey !== task.templateKey;
      try {
        const reply = await new Promise<ThreadReply>((resolve, reject) => {
          const timer = setTimeout(() => {
            cleanup();
            reject(new RenderTimeout(`a record took longer than ${timeoutMs} ms`));
          }, timeoutMs);
          const onMessage = (message: ThreadReply) => {
            if (message.id !== id) return;
            cleanup();
            resolve(message);
          };
          const onError = (error: Error) => {
            cleanup();
            reject(error);
          };
          const cleanup = () => {
            clearTimeout(timer);
            slot.worker.off('message', onMessage);
            slot.worker.off('error', onError);
          };
          slot.worker.on('message', onMessage);
          slot.worker.on('error', onError);
          slot.worker.postMessage({
            id,
            templateKey: task.templateKey,
            ...(sendTemplate && {
              template: task.template,
              images: task.images,
              fonts: task.fonts,
            }),
            data: task.data,
            ...(task.output && { output: task.output }),
            profile: task.profile,
            now: task.now.getTime(),
            maxPages: task.maxPages,
          });
        });
        slot.templateKey = task.templateKey;
        if (reply.ok) return { pdf: reply.pdf, pages: reply.pages };
        if (reply.errors) throw new RenderError(reply.errors);
        throw new Error(reply.message);
      } catch (error) {
        // A thread that timed out or crashed is replaced; an engine refusal leaves it as it is.
        if (!(error instanceof RenderError)) slot = replace(slot);
        throw error;
      } finally {
        give(slot);
      }
    },
    async close() {
      closed = true;
      await Promise.all(slots.map((slot) => slot.worker.terminate()));
    },
  };
}

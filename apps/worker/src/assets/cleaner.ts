// Cleans images on a thread of their own with a heap and time limit (images design, section 4.1:
// 10 s an image, in a worker with a memory cap; adr/0143). One thread a process, one image at a
// time; a thread that runs over is ended and replaced. Server only.
import { Worker } from 'node:worker_threads';
import { AssetError, type CleanImage } from './clean';
import type { CleanReply } from './clean-thread';

export interface CleanerOptions {
  /** Default 10 s. */
  timeoutMs?: number;
  /** Heap limit in MB; default 1024 (a 50-megapixel image takes 200 MB as RGBA). */
  memoryMb?: number;
}

export interface Cleaner {
  clean(bytes: Uint8Array): Promise<CleanImage>;
}

export function createCleaner(options: CleanerOptions = {}): Cleaner {
  const timeoutMs = options.timeoutMs ?? 10_000;
  const memoryMb = options.memoryMb ?? 1_024;
  let worker: Worker | undefined;
  let queue: Promise<unknown> = Promise.resolve();
  let nextId = 0;
  const spawn = () => {
    const fresh = new Worker(new URL('./clean-thread.ts', import.meta.url), {
      resourceLimits: { maxOldGenerationSizeMb: memoryMb },
    });
    fresh.unref();
    return fresh;
  };

  const run = (bytes: Uint8Array): Promise<CleanImage> =>
    new Promise((resolve, reject) => {
      worker ??= spawn();
      const current = worker;
      nextId += 1;
      const id = nextId;
      const end = () => {
        clearTimeout(timer);
        current.off('message', onMessage);
        current.off('error', onError);
        current.off('exit', onExit);
      };
      const drop = () => {
        if (worker === current) worker = undefined;
        void current.terminate();
      };
      const timer = setTimeout(() => {
        end();
        drop();
        reject(new AssetError('image_timeout', 'the image took too long to process'));
      }, timeoutMs);
      const onMessage = (reply: CleanReply) => {
        if (reply.id !== id) return;
        end();
        if (reply.ok) resolve(reply.image);
        else reject(new AssetError(reply.code, reply.message));
      };
      // Out of memory or a crash: the image is refused and the thread replaced.
      const onError = () => {
        end();
        drop();
        reject(new AssetError('image_too_large', 'the image needs more memory than allowed'));
      };
      const onExit = onError;
      current.on('message', onMessage);
      current.on('error', onError);
      current.on('exit', onExit);
      current.postMessage({ id, bytes });
    });

  return {
    clean(bytes) {
      const result = queue.then(() => run(bytes));
      queue = result.catch(() => {});
      return result;
    },
  };
}

let shared: Cleaner | undefined;

/** The process's cleaner, made on first use. */
export function cleanInThread(bytes: Uint8Array): Promise<CleanImage> {
  shared ??= createCleaner();
  return shared.clean(bytes);
}

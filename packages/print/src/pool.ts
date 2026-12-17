// Batch printing on a pool of worker threads (adr/0110). Each worker keeps its own printer and caches, so
// fonts and the subsetter load once per worker, not once per job. Jobs holding functions (data helpers, an
// image `fetch`) cannot cross to a worker and print on the calling thread instead. Server only.
import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';
import { defaultPrinter } from './default-printer';
import { PrintError, type PrintErrorCode } from './errors';
import { DEFAULTS, type PrintOptions } from './options';
import type { PrintResult } from './printer';
import type { WorkerFailure, WorkerReply } from './worker';

/** At most this many workers in one pool. */
export const MOST_WORKERS = 64;

/** Time a worker gets past a job's `limits.timeoutMs` to stop by itself before it is terminated. */
export const TIMEOUT_GRACE_MS = 5_000;

/** Default heap limit of each worker, in MB. */
export const DEFAULT_WORKER_MEMORY_MB = 2_048;

export interface PrintPoolOptions {
  /** Worker threads; default one fewer than the machine's cores, at least 1. */
  size?: number;
  /**
   * Heap limit of each worker in MB; default 2048. A job that needs more fails, and its worker is
   * replaced, without affecting the rest of the process.
   */
  workerMemoryMb?: number;
}

export interface PrintPool {
  /** Prints on the next free worker; the same bytes as `printHtml`. */
  print(options: PrintOptions): Promise<PrintResult>;
  /** Waits for running jobs, then stops the workers. Later prints are refused. */
  close(): Promise<void>;
}

export interface PrintManyOptions {
  /** Jobs printed at once, each on its own worker; default as `PrintPoolOptions.size`. */
  concurrency?: number;
}

/** One job's outcome; a failed job does not stop the others. */
export type PrintManyResult = { ok: true; result: PrintResult } | { ok: false; error: Error };

function sizeOf(given: number | undefined, path: string): number {
  if (given === undefined) return Math.max(1, Math.min(MOST_WORKERS, availableParallelism() - 1));
  if (!Number.isInteger(given) || given < 1 || given > MOST_WORKERS) {
    throw new PrintError(
      'print.invalid_options',
      `must be a whole number from 1 to ${MOST_WORKERS}`,
      path,
    );
  }
  return given;
}

/** True when `value` holds a function, which structured cloning refuses. */
export function needsCaller(value: unknown, depth = 0): boolean {
  if (typeof value === 'function') return true;
  if (value === null || typeof value !== 'object' || depth > 32) return false;
  if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) return false;
  const values = Array.isArray(value) ? value : Object.values(value);
  return values.some((item) => needsCaller(item, depth + 1));
}

/** The error a worker reported, rebuilt on this thread. */
export function errorOf(failure: WorkerFailure): Error {
  const error =
    failure.code === undefined
      ? new Error(failure.message)
      : new PrintError(failure.code as PrintErrorCode, '', failure.path);
  error.message = failure.message;
  error.name = failure.name;
  return error;
}

// Source runs as TypeScript (Bun, tests); the npm bundle ships `worker.js` beside this code.
const WORKER = new URL(
  import.meta.url.endsWith('.ts') ? './worker.ts' : './worker.js',
  import.meta.url,
);

interface Pending {
  resolve(result: PrintResult): void;
  reject(error: Error): void;
}

/** The job's own time limit, or the default; a bad value is refused by the worker, so any number will do. */
function timeoutOf(options: PrintOptions): number {
  const given = (options as { limits?: { timeoutMs?: unknown } }).limits?.timeoutMs;
  return typeof given === 'number' && Number.isFinite(given) && given > 0
    ? Math.min(given, 3_600_000)
    : DEFAULTS.limits.timeoutMs;
}

class Slot {
  private worker: Worker | undefined;
  private readonly pending = new Map<number, Pending>();

  constructor(private readonly memoryMb: number) {}

  run(id: number, options: PrintOptions): Promise<PrintResult> {
    const worker = this.start();
    return new Promise((resolve, reject) => {
      // The printer stops itself at its deadline between steps; one stuck inside a step is terminated.
      const timer = setTimeout(() => {
        if (!this.pending.has(id)) return;
        this.pending.delete(id);
        reject(
          new PrintError('render.timeout', `The print took longer than ${timeoutOf(options)} ms.`),
        );
        void this.stop();
      }, timeoutOf(options) + TIMEOUT_GRACE_MS);
      const done =
        <T>(settle: (value: T) => void) =>
        (value: T) => {
          clearTimeout(timer);
          settle(value);
        };
      this.pending.set(id, { resolve: done(resolve), reject: done(reject) });
      worker.postMessage({ id, options });
    });
  }

  private start(): Worker {
    if (this.worker) return this.worker;
    const worker = new Worker(WORKER, {
      resourceLimits: { maxOldGenerationSizeMb: this.memoryMb },
    });
    worker.on('message', (reply: WorkerReply) => {
      const waiting = this.pending.get(reply.id);
      this.pending.delete(reply.id);
      if (!waiting) return;
      if (reply.ok) waiting.resolve(reply.result);
      else waiting.reject(errorOf(reply.error));
    });
    // A worker that dies fails its job; the next job starts a fresh one.
    const stopped = (error: Error) => {
      if (this.worker === worker) this.worker = undefined;
      for (const waiting of this.pending.values()) waiting.reject(error);
      this.pending.clear();
    };
    worker.on('error', stopped);
    worker.on('exit', (code) => stopped(new Error(`print worker stopped (exit code ${code})`)));
    this.worker = worker;
    return worker;
  }

  async stop(): Promise<void> {
    const worker = this.worker;
    this.worker = undefined;
    if (worker) await worker.terminate();
  }
}

/** A pool of print workers, started as jobs need them. Close it when done. */
export function createPrintPool(options: PrintPoolOptions = {}): PrintPool {
  const memory = options.workerMemoryMb ?? DEFAULT_WORKER_MEMORY_MB;
  if (!Number.isInteger(memory) || memory < 64 || memory > 65_536) {
    throw new PrintError(
      'print.invalid_options',
      'must be a whole number of MB from 64 to 65536',
      'workerMemoryMb',
    );
  }
  const slots = Array.from({ length: sizeOf(options.size, 'size') }, () => new Slot(memory));
  const idle = [...slots];
  const queue: Array<(slot: Slot) => void> = [];
  const running = new Set<Promise<unknown>>();
  let next = 0;
  let closed = false;

  const take = (): Promise<Slot> => {
    const slot = idle.pop();
    return slot ? Promise.resolve(slot) : new Promise((resolve) => queue.push(resolve));
  };
  const give = (slot: Slot) => {
    const waiting = queue.shift();
    if (waiting) waiting(slot);
    else idle.push(slot);
  };

  return {
    async print(job) {
      if (closed) throw new PrintError('print.cancelled', 'the print pool is closed');
      const slot = await take();
      const id = next++;
      // Functions cannot cross threads: such a job keeps its slot but prints here.
      const work = needsCaller(job)
        ? defaultPrinter().then((printer) => printer.print(job))
        : slot.run(id, job);
      running.add(work);
      try {
        return await work;
      } finally {
        running.delete(work);
        give(slot);
      }
    },
    async close() {
      closed = true;
      await Promise.allSettled([...running]);
      await Promise.all(slots.map((slot) => slot.stop()));
    },
  };
}

/** Prints every job on a pool of workers; results come back in the order of `jobs`. */
export async function printMany(
  jobs: readonly PrintOptions[],
  options: PrintManyOptions = {},
): Promise<PrintManyResult[]> {
  if (!Array.isArray(jobs)) {
    throw new PrintError('print.invalid_options', 'must be a list of print options', 'jobs');
  }
  const wanted = sizeOf(options.concurrency, 'concurrency');
  if (jobs.length === 0) return [];
  const pool = createPrintPool({ size: Math.min(wanted, jobs.length) });
  try {
    return await Promise.all(
      jobs.map((job) =>
        pool.print(job).then(
          (result): PrintManyResult => ({ ok: true, result }),
          (error: unknown): PrintManyResult => ({
            ok: false,
            error: error instanceof Error ? error : new Error(String(error)),
          }),
        ),
      ),
    );
  } finally {
    await pool.close();
  }
}

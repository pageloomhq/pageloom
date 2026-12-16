// One worker of the print pool (adr/0110): prints the jobs it is sent with its own default printer and sends
// each result back, the PDF's buffer transferred rather than copied. Server only.
import { parentPort } from 'node:worker_threads';
import { defaultPrinter } from './default-printer';
import { PrintError } from './errors';
import type { PrintOptions } from './options';
import type { PrintResult } from './printer';

/** A job from the pool. */
export interface WorkerJob {
  id: number;
  options: PrintOptions;
}

/** What went wrong, as plain data: errors do not keep their class across threads. */
export interface WorkerFailure {
  name: string;
  message: string;
  code?: string;
  path?: string;
}

export type WorkerReply =
  | { id: number; ok: true; result: PrintResult }
  | { id: number; ok: false; error: WorkerFailure };

export function failureOf(error: unknown): WorkerFailure {
  if (error instanceof PrintError) {
    return {
      name: error.name,
      message: error.message,
      code: error.code,
      ...(error.path === undefined ? {} : { path: error.path }),
    };
  }
  if (error instanceof Error) return { name: error.name, message: error.message };
  return { name: 'Error', message: String(error) };
}

const port = parentPort;
if (port) {
  port.on('message', async ({ id, options }: WorkerJob) => {
    let reply: WorkerReply;
    try {
      const result = await (await defaultPrinter()).print(options);
      reply = { id, ok: true, result };
    } catch (error) {
      reply = { id, ok: false, error: failureOf(error) };
    }
    // Hand the PDF over without a copy, but only when it owns its whole buffer.
    const pdf = reply.ok ? reply.result.pdf : undefined;
    const owned =
      pdf !== undefined &&
      pdf.buffer instanceof ArrayBuffer &&
      pdf.byteOffset === 0 &&
      pdf.byteLength === pdf.buffer.byteLength;
    port.postMessage(reply, owned ? [pdf.buffer] : []);
  });
}

// One render thread of the pool: keeps its own fonts, subsetter and caches, and renders one record
// at a time. Server only.
import { parentPort } from 'node:worker_threads';
import type { JsonValue } from '@pageloom/core';
import { RenderError } from '@pageloom/engine';
import { type OwnFont, type RenderOutput, renderVersion } from './render';

export interface ThreadTask {
  id: number;
  template: unknown;
  data: JsonValue;
  profile: string;
  now: number;
  maxPages: number;
  output?: RenderOutput;
}

export type ThreadReply =
  | { id: number; ok: true; pdf: Uint8Array; pages: number }
  | { id: number; ok: false; errors?: RenderError['errors']; message: string };

// The last template is kept parsed, so a job's records do not send it again.
let template:
  | {
      key: string;
      value: unknown;
      images?: { id: string; data: Uint8Array }[] | undefined;
      fonts?: OwnFont[] | undefined;
      pdfs?: { id: string; data: Uint8Array }[] | undefined;
    }
  | undefined;

parentPort?.on(
  'message',
  async (
    task: ThreadTask & {
      templateKey: string;
      template?: unknown;
      images?: { id: string; data: Uint8Array }[];
      fonts?: OwnFont[];
      pdfs?: { id: string; data: Uint8Array }[];
    },
  ) => {
    try {
      if (task.template !== undefined) {
        template = {
          key: task.templateKey,
          value: task.template,
          images: task.images,
          fonts: task.fonts,
        };
      }
      if (template?.key !== task.templateKey)
        throw new Error('the template was not sent to this thread');
      const chunks: Uint8Array[] = [];
      const written = await renderVersion((chunk) => void chunks.push(chunk.slice()), {
        template: template.value,
        data: task.data,
        profile: task.profile,
        now: new Date(task.now),
        maxPages: task.maxPages,
        images: template.images,
        fonts: template.fonts,
        pdfs: template.pdfs,
        output: task.output,
      });
      const pdf = new Uint8Array(Buffer.concat(chunks));
      const reply: ThreadReply = { id: task.id, ok: true, pdf, pages: written.pages.length };
      parentPort?.postMessage(reply, [pdf.buffer]);
    } catch (error) {
      const reply: ThreadReply =
        error instanceof RenderError
          ? { id: task.id, ok: false, errors: error.errors, message: error.message }
          : {
              id: task.id,
              ok: false,
              message: error instanceof Error ? error.message : String(error),
            };
      parentPort?.postMessage(reply);
    }
  },
);

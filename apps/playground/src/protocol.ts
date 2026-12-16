// Messages between the playground page and its print worker.
import type { PrintLayout, PrintOptions, PrintWarning } from '@pageloom/print';

export type Request =
  | { id: number; kind: 'layout'; options: PrintOptions }
  | { id: number; kind: 'print'; options: PrintOptions };

export interface Failure {
  code: string;
  message: string;
}

export type Reply =
  | { id: number; ok: true; kind: 'layout'; layout: PrintLayout; ms: number }
  | { id: number; ok: true; kind: 'print'; pdf: Uint8Array; hash: string; warnings: PrintWarning[] }
  | { id: number; ok: false; error: Failure };

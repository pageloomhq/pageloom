import { PdfParseError } from './error';

/** What a file may cost before it is refused (adr/0053). Work is counted in steps, not time. */
export interface PdfLimits {
  /** Bytes in the file. */
  maxFileBytes: number;
  /** Entries in the cross-reference data, and objects in a graph. */
  maxObjects: number;
  /** Decoded size over encoded size, for any one stream (small streams may reach 1 MiB). */
  maxExpansion: number;
  /** Decoded bytes of one stream. */
  maxStreamBytes: number;
  /** Decoded bytes of all streams together. */
  maxDecodedBytes: number;
  /** Nesting of arrays and dictionaries. */
  maxDepth: number;
  /** Pages in the page tree. */
  maxPages: number;
  /** Tokens read, objects loaded and decoded bytes (one per 64), all together. */
  maxSteps: number;
  /** Cross-reference sections followed through `Prev`. */
  maxXrefSections: number;
}

export const DEFAULT_LIMITS: PdfLimits = {
  maxFileBytes: 20 * 1024 * 1024,
  maxObjects: 1_000_000,
  maxExpansion: 100,
  maxStreamBytes: 64 * 1024 * 1024,
  maxDecodedBytes: 256 * 1024 * 1024,
  maxDepth: 64,
  maxPages: 100_000,
  maxSteps: 50_000_000,
  maxXrefSections: 1000,
};

export class Budget {
  private steps = 0;
  private decoded = 0;
  constructor(readonly limits: PdfLimits) {}

  spend(steps = 1): void {
    this.steps += steps;
    if (this.steps > this.limits.maxSteps) {
      throw new PdfParseError('pdf.limit', 'the file takes too much work to read');
    }
  }

  decode(bytes: number): void {
    this.decoded += bytes;
    if (this.decoded > this.limits.maxDecodedBytes) {
      throw new PdfParseError('pdf.limit', 'the streams of the file decode to too much data');
    }
    this.spend(bytes >> 6);
  }
}

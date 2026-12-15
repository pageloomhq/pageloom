// Limits on the input, the error for refused input, and the list of skipped features.

export const LIMITS = {
  /** Characters of HTML, style elements included. */
  htmlChars: 2_000_000,
  /** Characters of CSS in all style elements and attributes together. */
  cssChars: 500_000,
  elements: 50_000,
  /** Element nesting below `html`. */
  depth: 64,
  /** Style rules across all style elements. */
  rules: 10_000,
  /** Steps of selector matching for the whole document. */
  matchSteps: 20_000_000,
} as const;

export type HtmlErrorCode =
  | 'html.too_large'
  | 'html.too_deep'
  | 'html.too_complex'
  | 'html.invalid';

export class HtmlError extends Error {
  constructor(
    readonly code: HtmlErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'HtmlError';
  }
}

/** Features that were skipped, each named once, such as `property float` or `element img`. */
export class Report {
  private readonly items = new Set<string>();

  add(item: string): void {
    if (this.items.size < 1_000) this.items.add(item);
  }

  list(): string[] {
    return [...this.items].sort();
  }
}

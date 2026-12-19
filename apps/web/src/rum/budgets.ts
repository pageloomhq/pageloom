// The browser budgets of docs/design/editor.md ("Browser performance"), p95 on a mid-range laptop. The
// CI browser benchmark fails above them; real-user samples are rated against them.
export const BUDGETS = {
  /** Studio usable on a first visit (the return-visit budget is 1 s). */
  'studio.usable': 2000,
  /** First page of a 10-page template, from asking to seeing it. */
  'preview.first-page': 500,
  /** One page drawn again in the worker. */
  'preview.page-render': 50,
  /** Keystroke to the page drawn again with it. */
  'editor.keystroke': 16,
} as const;

export type Stage = keyof typeof BUDGETS;
export type Rating = 'good' | 'needs-improvement' | 'poor';

/** Within budget is good; up to twice the budget needs improvement; beyond that is poor. */
export function rate(stage: Stage, ms: number): Rating {
  const budget = BUDGETS[stage];
  if (ms <= budget) return 'good';
  return ms <= budget * 2 ? 'needs-improvement' : 'poor';
}

export type Device = 'desktop' | 'tablet' | 'phone';

/** A coarse device class from the viewport width; nothing finer is ever sent. */
export function deviceClass(width: number): Device {
  if (width < 640) return 'phone';
  return width < 1024 ? 'tablet' : 'desktop';
}

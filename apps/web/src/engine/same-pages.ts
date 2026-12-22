// Which pages of a new layout are the same as the layout before. Sending a page between threads copies
// every caret position on it, so a page the change left alone is not sent again.
import type { PageInfo } from './protocol';

/** Whether two plain values (objects, arrays, numbers, strings) hold the same. */
export function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) if (!sameValue(a[i], b[i])) return false;
    return true;
  }
  if (Array.isArray(b)) return false;
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  for (const key of keys) {
    if (!Object.hasOwn(b, key)) return false;
    if (!sameValue((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]))
      return false;
  }
  return true;
}

/** The pages to send: null for one that is as it was, at the same place, in the pages sent before. */
export const changedPages = (
  pages: readonly PageInfo[],
  before: readonly PageInfo[],
): (PageInfo | null)[] =>
  pages.map((page, index) => (sameValue(page, before[index]) ? null : page));

/** The whole layout again, from the pages sent and the layout before. */
export const allPages = (
  sent: readonly (PageInfo | null)[],
  before: readonly PageInfo[],
): PageInfo[] => sent.map((page, index) => page ?? (before[index] as PageInfo));

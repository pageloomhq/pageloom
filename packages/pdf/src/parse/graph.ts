import type { PdfDocument } from './document';
import { PdfParseError } from './error';
import type { PdfPage } from './pages';
import { dictOf, isRef, isStream, type PdfRef, type PdfValue } from './value';

/** What a page needs to be drawn alone: its resources and content, and every object they reach. */
export interface PageGraph {
  resources: PdfValue;
  contents: PdfRef[];
  /** By object number, in the order found. Never the page tree above the page. */
  objects: Map<number, PdfValue>;
}

/**
 * `skip` names dictionary keys whose values are not followed, as well as `Parent`, which would lead back
 * into the page tree.
 */
export function pageGraph(
  doc: PdfDocument,
  page: PdfPage,
  skip: ReadonlySet<string> = new Set(),
): PageGraph {
  const objects = new Map<number, PdfValue>();
  const stack: PdfValue[] = [page.resources, ...page.contents];
  while (stack.length > 0) {
    const value = stack.pop() as PdfValue;
    if (isRef(value)) {
      if (objects.has(value.num)) continue;
      if (objects.size >= doc.limits.maxObjects) {
        throw new PdfParseError('pdf.limit', 'the page reaches too many objects');
      }
      doc.budget.spend();
      const target = doc.get(value.num);
      objects.set(value.num, target);
      stack.push(target);
    } else if (Array.isArray(value)) {
      for (let i = value.length - 1; i >= 0; i--) stack.push(value[i] as PdfValue);
    } else if (dictOf(value)) {
      const dict = dictOf(value);
      const entries = [...(dict?.map ?? [])].filter(([key]) => key !== 'Parent' && !skip.has(key));
      for (let i = entries.length - 1; i >= 0; i--)
        stack.push((entries[i] as [string, PdfValue])[1]);
    }
  }
  for (const c of page.contents) {
    if (!isStream(objects.get(c.num)))
      throw new PdfParseError('pdf.damaged', 'a page content is not a stream');
  }
  return { resources: page.resources, contents: page.contents, objects };
}

// Replaces field, page-number, `now` and break runs with text before plugins see a block, so only the engine
// reads data and page numbers into text (docs/design/contracts.md, section 5).
import type { Block, Marks, Run } from '@pageloom/core';
import type { RunningPage } from '../contracts/pagination';
import type { ValueReader } from '../contracts/plugin';
import { renderError } from '../render/error';
import { assetOf } from './asset';
import { formatTime } from './format';
import { checkFormat } from './format-value';
import { formatNumber } from './number-format';

export interface RunValues {
  values: ValueReader;
  /** The page's numbers and running titles: absent in the body, where they are not known (items 2.3 and 2.6). */
  page?: RunningPage;
  /** The generation time, which `now` runs show. */
  now?: Date;
  /** The block a link to `#target` leads to from here, where a repeat has made copies of it. */
  linkTarget?(target: string): string;
  /** The text a reference shows, and where it leads (adr/0079). */
  reference?(run: Extract<Run, { r: 'ref' }>, path: string): Run;
  /** Told of each field whose data is empty, for the design check's placeholders (adr/0161). */
  emptyField?(path: string): void;
  /**
   * Page numbers, page counts and running titles stay as runs where no page is given: an export
   * to a format that counts its own pages writes them as fields (adr/0217).
   */
  keepPageRuns?: boolean;
}

// Free JSON, in which nothing is a run.
const FREE = new Set(['meta', 'props']);

const text = (value: string, marks?: Marks): Run => ({
  r: 'text',
  text: value,
  ...(marks && { marks }),
});

/** Marks whose link to a block leads to the right copy of it. */
function relinked(marks: Marks | undefined, { linkTarget }: RunValues): Marks | undefined {
  const link = marks?.link;
  if (!linkTarget || !link?.startsWith('#')) return marks;
  return { ...marks, link: `#${linkTarget(link.slice(1))}` };
}

function replace(run: Run, context: RunValues, path: string): Run {
  const { values, page, now } = context;
  if (run.r === 'text') {
    const marks = relinked(run.marks, context);
    return marks === run.marks ? run : text(run.text, marks);
  }
  // A newline ends the line but not the paragraph, whose settings and direction stay.
  if (run.r === 'break') return text('\n');
  if (run.r === 'now') {
    if (!now || Number.isNaN(now.getTime())) throw renderError('render.generation_time', path);
    return text(formatTime(now, run.format, run.timeZone, path));
  }
  if (run.r === 'field') {
    // A format that cannot work is the template's fault, whatever the data holds.
    if (run.format !== undefined) checkFormat(run.format, path);
    const shown = values.text(run.path, run.format);
    if (shown === '') context.emptyField?.(run.path);
    return text(shown, relinked(run.marks, context));
  }
  if (
    !page &&
    context.keepPageRuns &&
    (run.r === 'pageNumber' || run.r === 'pageCount' || run.r === 'runningTitle')
  ) {
    return run;
  }
  if (run.r === 'pageNumber' || run.r === 'pageCount') {
    if (!page) throw renderError('render.unsupported', path, 'Page numbers in the body.');
    const found = page.numbers[run.scope ?? 'document'];
    return text(formatNumber(run.r === 'pageNumber' ? found.number : found.count, run.format));
  }
  if (run.r === 'runningTitle') {
    if (!page) throw renderError('render.unsupported', path, 'Running titles in the body.');
    return text(page.titles[run.level] ?? '');
  }
  if (run.r === 'ref') {
    if (!context.reference) throw renderError('render.unsupported', path, 'References.');
    return context.reference(run, path);
  }
  // A formula is laid out by the text service, with the math font (adr/0117); a bound one takes
  // its LaTeX from the data (adr/0147).
  if (run.r === 'formula') {
    if (run.binding === undefined) return run;
    const { binding, ...rest } = run;
    return { ...rest, latex: values.text(binding) };
  }
  // The asset a picture shows, named by the data in a repeat's copy of it.
  if (run.r === 'image') return { ...run, source: assetOf(run.source, values, path) };
  // Ruby is set by the text service, over its base (adr/0226).
  if (run.r === 'ruby') {
    const { marks: own, ...rest } = run;
    const marks = relinked(own, context);
    return marks ? { ...rest, marks } : rest;
  }
  if (run.r === 'footnote') {
    throw renderError('render.unsupported', path, 'Footnotes stand in the body of a section only.');
  }
  throw renderError('render.unsupported', path, `"${(run as Run).r}" runs.`);
}

/** A copy of the block with its runs, and those of blocks inside it, replaced. */
export function replaceRuns<B extends Block>(block: B, values: RunValues): B {
  const copy = (value: unknown, path: string): unknown => {
    if (Array.isArray(value)) return value.map((item, i) => copy(item, `${path}[${i}]`));
    if (typeof value !== 'object' || value === null) return value;
    if (typeof (value as Run).r === 'string') return replace(value as Run, values, path);
    return Object.fromEntries(
      Object.entries(value).map(([key, child]) => {
        if (FREE.has(key)) return [key, child];
        // A column's cell is read once for each row, by the plugin, with the row's item (adr/0071);
        // so are the runs of the columns and groups a table adds from data (adr/0075).
        if (key === 'cell' || key === 'columnsFrom' || key === 'groups') return [key, child];
        return [key, copy(child, `${path}.${key}`)];
      }),
    );
  };
  return copy(block, block.id) as B;
}

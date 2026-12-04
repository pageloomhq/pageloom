// Replaces field, page-number, `now` and break runs with text before plugins see a block, so only the engine
// reads data and page numbers into text (docs/design/contracts.md, section 5).
import type { Block, Marks, Run } from '@pageloom/core';
import type { PageNumbers } from '../contracts/pagination';
import type { ValueReader } from '../contracts/plugin';
import { renderError } from '../render/error';
import { formatTime } from './format';
import { checkFormat } from './format-value';

export interface RunValues {
  values: ValueReader;
  /** Absent in the body, where page numbers are not available (items 2.3 and 2.6). */
  numbers?: PageNumbers;
  /** The generation time, which `now` runs show. */
  now?: Date;
}

// Free JSON, in which nothing is a run.
const FREE = new Set(['meta', 'props']);

const text = (value: string, marks?: Marks): Run => ({
  r: 'text',
  text: value,
  ...(marks && { marks }),
});

function replace(run: Run, { values, numbers, now }: RunValues, path: string): Run {
  if (run.r === 'text') return run;
  // A newline ends the line but not the paragraph, whose settings and direction stay.
  if (run.r === 'break') return text('\n');
  if (run.r === 'now') {
    if (!now || Number.isNaN(now.getTime())) throw renderError('render.generation_time', path);
    return text(formatTime(now, run.format, run.timeZone, path));
  }
  if (run.r === 'field') {
    // A format that cannot work is the template's fault, whatever the data holds.
    if (run.format !== undefined) checkFormat(run.format, path);
    return text(values.text(run.path, run.format), run.marks);
  }
  if (run.r === 'pageNumber' || run.r === 'pageCount') {
    if (!numbers) throw renderError('render.unsupported', path, 'Page numbers in the body.');
    if (run.format !== undefined && run.format !== '1') {
      throw renderError('render.unsupported', path, 'Page number styles.');
    }
    const found = numbers[run.scope ?? 'document'];
    return text(String(run.r === 'pageNumber' ? found.number : found.count));
  }
  throw renderError('render.unsupported', path, `"${run.r}" runs.`);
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
        // A column's cell is read once for each row, which the engine cannot do yet.
        if (key === 'cell') throw renderError('render.unsupported', path, 'Column cell content.');
        return [key, copy(child, `${path}.${key}`)];
      }),
    );
  };
  return copy(block, block.id) as B;
}

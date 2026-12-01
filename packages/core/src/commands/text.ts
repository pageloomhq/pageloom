// Offsets in styled text: UTF-16 code units, with every run that is not text counting as one.
import type { Run } from '../model/types';
import { CommandError } from './error';

const length = (run: Run) => (run.r === 'text' ? run.text.length : 1);

export const textLength = (runs: readonly Run[]) =>
  runs.reduce((total, run) => total + length(run), 0);

const isHigh = (code: number) => code >= 0xd800 && code <= 0xdbff;
const isLow = (code: number) => code >= 0xdc00 && code <= 0xdfff;

export function checkOffset(runs: readonly Run[], offset: number): void {
  if (!Number.isInteger(offset) || offset < 0 || offset > textLength(runs)) {
    throw new CommandError('command.invalid_range', { offset });
  }
}

/** The runs before and after an offset, splitting the text run it falls inside. */
export function splitRuns(runs: readonly Run[], offset: number): [Run[], Run[]] {
  checkOffset(runs, offset);
  let start = 0;
  for (const [i, run] of runs.entries()) {
    if (offset === start) return [runs.slice(0, i), runs.slice(i)];
    const end = start + length(run);
    if (offset < end && run.r === 'text') {
      const at = offset - start;
      if (isHigh(run.text.charCodeAt(at - 1)) && isLow(run.text.charCodeAt(at))) {
        throw new CommandError('command.invalid_range', { offset, surrogatePair: true });
      }
      return [
        [...runs.slice(0, i), { ...run, text: run.text.slice(0, at) }],
        [{ ...run, text: run.text.slice(at) }, ...runs.slice(i + 1)],
      ];
    }
    start = end;
  }
  return [[...runs], []];
}

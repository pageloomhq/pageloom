import type { Run } from '@pageloom/core';
import {
  type MeasureContext,
  type ResolvedStyle,
  type ResourceRequest,
  renderError,
  type TextContent,
} from '@pageloom/engine';

/** The text runs of a block: the engine has already turned fields and page numbers into text. */
function textRuns(runs: readonly Run[], path: string) {
  return runs.map((run) => {
    if (run.r !== 'text') throw renderError('render.unsupported', path, `"${run.r}" runs.`);
    return run;
  });
}

/** What the text service sets: each run in the block's style with its own marks over it. */
export function textContent(
  runs: readonly Run[],
  style: ResolvedStyle,
  { resolveStyle }: Pick<MeasureContext, 'resolveStyle'>,
  path: string,
): TextContent {
  return {
    runs: textRuns(runs, path).map((run) => ({
      text: run.text,
      style: run.marks ? resolveStyle(run.marks, style) : style,
    })),
    style,
  };
}

/**
 * The strings the runs will set, so that fonts for all of them are loaded. The block's own style
 * is asked for even without text, because its first font counts for every line.
 */
export const textRequests = (runs: readonly Run[], path: string): ResourceRequest[] => [
  { kind: 'text', text: '' },
  ...textRuns(runs, path).map(
    (run): ResourceRequest => ({
      kind: 'text',
      text: run.text,
      ...(run.marks && { style: run.marks }),
    }),
  ),
];

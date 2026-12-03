import type { Marks, Run } from '@pageloom/core';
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

/** A mark's link apart from its other marks, which are the ones that make a style. */
function parted({ link, ...style }: Marks = {}) {
  const target =
    link === undefined
      ? undefined
      : link.startsWith('#')
        ? { blockId: link.slice(1) }
        : { url: link };
  return { target, style: Object.keys(style).length > 0 ? style : undefined };
}

/** What the text service sets: each run in the block's style with its own marks over it. */
export function textContent(
  runs: readonly Run[],
  style: ResolvedStyle,
  { resolveStyle }: Pick<MeasureContext, 'resolveStyle'>,
  path: string,
): TextContent {
  return {
    runs: textRuns(runs, path).map((run) => {
      const marks = parted(run.marks);
      return {
        text: run.text,
        style: marks.style ? resolveStyle(marks.style, style) : style,
        ...(marks.target && { link: marks.target }),
      };
    }),
    style,
  };
}

/**
 * The strings the runs will set, so that fonts for all of them are loaded. The block's own style
 * is asked for even without text, because its first font counts for every line.
 */
export const textRequests = (runs: readonly Run[], path: string): ResourceRequest[] => [
  { kind: 'text', text: '' },
  ...textRuns(runs, path).map((run): ResourceRequest => {
    const { style } = parted(run.marks);
    return { kind: 'text', text: run.text, ...(style && { style }) };
  }),
];

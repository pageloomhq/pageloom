import type { Marks, Run } from '@pageloom/core';
import {
  formulaProblem,
  type MeasureContext,
  type ResolvedStyle,
  type ResourceRequest,
  renderError,
  type TextContent,
} from '@pageloom/engine';

/** The runs of a block that show something: the engine has already turned fields into text. */
function shownRuns(runs: readonly Run[], path: string) {
  return runs.map((run) => {
    if (run.r !== 'text' && run.r !== 'image' && run.r !== 'formula' && run.r !== 'ruby') {
      throw renderError('render.unsupported', path, `"${run.r}" runs.`);
    }
    return run;
  });
}

/** The data paths the runs read: those of fields, and of pictures that the data names. */
export const runPaths = (runs: readonly Run[]): string[] =>
  runs.flatMap((run) => {
    if (run.r === 'field') return [run.path];
    if (run.r === 'formula' && run.binding !== undefined) return [run.binding];
    return run.r === 'image' && run.source.kind === 'binding' ? [run.source.path] : [];
  });

// The most pictures one paragraph holds, and the largest size of one in points (adr/0047).
const MOST_PICTURES = 200;
const LARGEST = 1_000_000;
const SMALLEST = 0.001;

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
  { resolveStyle, resources }: Pick<MeasureContext, 'resolveStyle' | 'resources'>,
  path: string,
): TextContent {
  const shown = shownRuns(runs, path);
  if (shown.filter((run) => run.r === 'image').length > MOST_PICTURES) {
    const detail = `A paragraph holds at most ${MOST_PICTURES} pictures.`;
    throw renderError('image.too_large', path, detail);
  }
  return {
    runs: shown.map((run) => {
      if (run.r === 'formula') {
        // Checked here as well, since a run's text can come from a component or an import.
        const problem = formulaProblem(run.latex, run.mode);
        if (problem) {
          const detail = `${problem.message} (at ${problem.position})`;
          throw renderError('math.parse_error', path, detail);
        }
        // One character stands for it, as for a picture (adr/0117).
        return { text: '\uFFFC', style, formula: { latex: run.latex, mode: run.mode } };
      }
      if (run.r === 'image') {
        const { assetId, width, height } = resources.image(run.source);
        const wide = (run.height * width) / height;
        if (!(Math.max(wide, run.height) <= LARGEST && Math.min(wide, run.height) >= SMALLEST)) {
          const detail = 'A picture in a line is far too large or too small to draw.';
          throw renderError('render.unsupported', path, detail);
        }
        // One character stands for it, which no font needs to have.
        const image = { assetId, width: wide, height: run.height };
        return { text: '\uFFFC', style, image };
      }
      const marks = parted(run.marks);
      if (run.r === 'ruby') {
        // Its base is the run's text, so that search and copy find it (adr/0226).
        return {
          text: run.base,
          style: marks.style ? resolveStyle(marks.style, style) : style,
          ruby: run.text,
          ...(marks.target && { link: marks.target }),
        };
      }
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
  ...shownRuns(runs, path).map((run): ResourceRequest => {
    if (run.r === 'image') return { kind: 'image', source: run.source };
    if (run.r === 'formula') return { kind: 'math' };
    const { style } = parted(run.marks);
    const text = run.r === 'ruby' ? run.base + run.text : run.text;
    return { kind: 'text', text, ...(style && { style }) };
  }),
];

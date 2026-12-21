// A signature that has been given (adr/0221): the signer's typed name or the strokes they drew, with
// who signed and when, read from the data at the signature block's path. Drawn as text and lines,
// never as a picture, so it stays sharp and the same data always gives the same bytes.
import { RenderError, renderError, type ValueReader } from '@pageloom/engine';

export interface Signed {
  signedBy: string;
  signedAt?: string;
  typed?: string;
  /** Each stroke a list of x, y pairs from 0 to 1 across a pad three times as wide as it is tall. */
  strokes?: number[][];
}

/** The most strokes, and points in all of them, a drawn signature has. */
export const MOST_STROKES = 100;
export const MOST_POINTS = 5000;
/** The signing pad's width to its height. */
export const PAD_RATIO = 3;

const optionalText = (values: ValueReader, path: string): string | undefined => {
  try {
    const text = values.text(path);
    return text === '' ? undefined : text;
  } catch (error) {
    // Nothing there, or not an object with that name: no signature.
    if (error instanceof RenderError) return undefined;
    throw error;
  }
};

const optionalList = (values: ValueReader, path: string): readonly unknown[] | undefined => {
  try {
    return values.list(path);
  } catch (error) {
    if (error instanceof RenderError) return undefined;
    throw error;
  }
};

/** The signature at `field`, or nothing where no one has signed there. */
export function signedAt(values: ValueReader, field: string, blockId: string): Signed | undefined {
  const signedBy = optionalText(values, `${field}.signedBy`);
  if (signedBy === undefined) return undefined;
  const when = optionalText(values, `${field}.signedAt`);
  const typed = optionalText(values, `${field}.typed`);
  const list = optionalList(values, `${field}.strokes`);
  let strokes: number[][] | undefined;
  if (list && list.length > 0) {
    const bad = (detail: string) => renderError('render.form_field', `${blockId}.strokes`, detail);
    if (list.length > MOST_STROKES) throw bad(`At most ${MOST_STROKES} strokes.`);
    let points = 0;
    strokes = list.map((stroke) => {
      if (!Array.isArray(stroke) || stroke.length < 4 || stroke.length % 2 !== 0) {
        throw bad('Each stroke is a list of at least two x, y pairs.');
      }
      points += stroke.length / 2;
      for (const n of stroke) {
        if (typeof n !== 'number' || !(n >= 0 && n <= 1)) {
          throw bad('Stroke points are numbers from 0 to 1.');
        }
      }
      return stroke as number[];
    });
    if (points > MOST_POINTS) throw bad(`At most ${MOST_POINTS} points in all.`);
  }
  if (typed === undefined && strokes === undefined) {
    throw renderError('render.form_field', blockId, 'A signature has typed text or strokes.');
  }
  return {
    signedBy,
    ...(when !== undefined && { signedAt: when }),
    ...(typed !== undefined && { typed }),
    ...(strokes && { strokes }),
  };
}

/** What a signed signature says under it. */
export const captionOf = ({ signedBy, signedAt }: Signed) =>
  signedAt ? `Signed by ${signedBy} · ${signedAt}` : `Signed by ${signedBy}`;

/**
 * The strokes as path segments in a box: the pad fitted inside, keeping its shape, at the box's
 * start and in the middle of its height.
 */
export function strokeSegments(
  strokes: readonly number[][],
  box: { x: number; y: number; width: number; height: number },
): (['M', number, number] | ['L', number, number])[] {
  const width = Math.min(box.width, box.height * PAD_RATIO);
  const height = width / PAD_RATIO;
  const top = box.y + (box.height - height) / 2;
  const segments: (['M', number, number] | ['L', number, number])[] = [];
  for (const stroke of strokes) {
    for (let i = 0; i < stroke.length; i += 2) {
      const x = box.x + (stroke[i] as number) * width;
      const y = top + (stroke[i + 1] as number) * height;
      segments.push([i === 0 ? 'M' : 'L', x, y]);
    }
  }
  return segments;
}

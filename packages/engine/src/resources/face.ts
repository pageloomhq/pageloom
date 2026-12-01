// The nearest face of a family, matched as CSS does: style first, then weight.
import type { FontFace } from '../contracts/resources';

// Weights from here to there look for a heavier face first, up to the second.
const NORMAL = 400;
const MEDIUM = 500;

/** How far a weight is from the wanted one: lower is better. */
function distance(weight: number, wanted: number): [group: number, gap: number] {
  const gap = Math.abs(weight - wanted);
  if (wanted >= NORMAL && wanted <= MEDIUM) {
    if (weight >= wanted && weight <= MEDIUM) return [0, gap];
    return weight < wanted ? [1, gap] : [2, gap];
  }
  // Light weights look lighter first, bold ones bolder first.
  const preferred = wanted < NORMAL ? weight <= wanted : weight >= wanted;
  return [preferred ? 0 : 1, gap];
}

/** The best of a family's faces for what is wanted, or undefined if there are none. */
export function nearestFace<F extends FontFace>(
  faces: readonly F[],
  wanted: FontFace,
): F | undefined {
  const rank = ({ weight, style }: F) => [
    style === wanted.style ? 0 : 1,
    ...distance(weight, wanted.weight),
  ];
  return [...faces].sort((a, b) => {
    const [first, second] = [rank(a), rank(b)];
    const at = first.findIndex((value, i) => value !== second[i]);
    return at < 0 ? 0 : (first[at] as number) - (second[at] as number);
  })[0];
}

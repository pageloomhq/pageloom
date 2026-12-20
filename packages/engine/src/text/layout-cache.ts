// Text laid out once and kept for the next document (adr/0058). Setting text is a function of the text, its
// styles, the width and the fonts, and is where the time goes, so an editor that changes one paragraph sets
// only that paragraph again.
import type { LineBox } from '../contracts/layout';
import type { ResolvedStyle, TextBox, TextContent } from '../contracts/text';
import type { LoadedFont } from './shape';

export interface LayoutCacheStats {
  hits: number;
  misses: number;
  entries: number;
}

/** Text results kept between documents. Whoever runs the engine creates it and decides its size. */
export interface LayoutCache {
  readonly stats: LayoutCacheStats;
  /** @internal The text service keeps and finds results here. */
  find(key: string): unknown;
  /** @internal */
  keep(key: string, value: unknown): void;
}

/** Holds up to `limit` results and drops the least recently used. */
export function createLayoutCache({ limit = 5000 }: { limit?: number } = {}): LayoutCache {
  if (!(limit >= 0)) throw new RangeError(`the cache limit must not be negative: ${limit}`);
  // Oldest first.
  const held = new Map<string, unknown>();
  const stats: LayoutCacheStats = {
    hits: 0,
    misses: 0,
    get entries() {
      return held.size;
    },
  };
  return {
    stats,
    find(key) {
      const value = held.get(key);
      if (value === undefined) {
        stats.misses += 1;
        return undefined;
      }
      // Used now: it is the last to go.
      held.delete(key);
      held.set(key, value);
      stats.hits += 1;
      return value;
    },
    keep(key, value) {
      if (limit === 0) return;
      held.set(key, value);
      while (held.size > limit) held.delete(held.keys().next().value as string);
    },
  };
}

const serials = new WeakMap<object, number>();
let next = 0;
/**
 * A number for a loaded font that no other has. A chain makes a new object for a font each render, but the parsed
 * font inside is the one the font cache keeps, so two renders share a font only if they share that.
 */
const serialOf = (loaded: LoadedFont): string => {
  let serial = serials.get(loaded.font);
  if (serial === undefined) {
    serial = next++;
    serials.set(loaded.font, serial);
  }
  // The ID is in the laid-out runs: the same file under another ID (two workspaces that uploaded
  // it) must not get runs that name the other. Which scripts a font stands in for is part of how
  // text is itemized.
  return `${serial}:${JSON.stringify(loaded.id)}${loaded.serves ? JSON.stringify([...loaded.serves]) : ''}`;
};

/**
 * What text laid out under `chain` depends on besides its content: which fonts each of its styles gets. Fonts are
 * known by the object, so a render that loads its fonts anew finds nothing and sets its text anew, correctly.
 */
export function fontsKey(
  content: TextContent,
  chain: (style: ResolvedStyle) => readonly LoadedFont[],
): string {
  const styles = new Set<ResolvedStyle>([content.style]);
  for (const { style } of content.runs) styles.add(style);
  return [...styles].map((style) => chain(style).map(serialOf).join(',')).join(';');
}

/** The key of one question put to the text service. Content is plain data, so its JSON says it all. */
export function textKey(
  kind: 'measure' | 'layout',
  content: TextContent,
  chain: (style: ResolvedStyle) => readonly LoadedFont[],
  width?: number,
  box?: TextBox,
): string {
  return `${kind}\n${width ?? ''}\n${JSON.stringify(box ?? null)}\n${fontsKey(content, chain)}\n${JSON.stringify(content)}`;
}

/**
 * A kept line is copied down to its lists, so that whoever lays it out further cannot change what the next document
 * finds. The glyph runs, links and the maps are shared: after layout they are read, not changed (adr/0058).
 */
export const copyLines = (lines: readonly LineBox[]): LineBox[] =>
  lines.map((line) => ({
    ...line,
    runs: [...line.runs],
    ...(line.leaders && { leaders: [...line.leaders] }),
    ...(line.decorations && { decorations: [...line.decorations] }),
    ...(line.highlights && { highlights: [...line.highlights] }),
    ...(line.shapes && { shapes: [...line.shapes] }),
    ...(line.images && { images: [...line.images] }),
    ...(line.links && { links: [...line.links] }),
  }));

// Chemistry layout (adr/0116): the tokens of `\ce{…}` set as upright symbols with counts and charges as
// scripts, isotopes as prescripts and arrows stretched over their conditions. Sizes come from the MATH
// table through the shared layout helpers; nothing here is drawn.
import { type ChemToken, chemTokens } from '@pageloom/core';
import type { AtomKind } from './atoms';
import { symbolAtom } from './atoms';
import {
  attach,
  type Context,
  codeBox,
  em,
  empty,
  glyphBox,
  hpack,
  k,
  type MathBox,
  type MathItem,
  moved,
  onAxis,
  sizeOf,
  smaller,
  textBox,
} from './layout';

const MINUS = 0x2212;
const ARROWS: Record<string, number> = { '->': 0x2192, '<-': 0x2190, '<=>': 0x21cc, '<->': 0x2194 };
const MOST_PARTS = 200;

const mu = (c: Context, n: number) => (n * em(c)) / 18;

/** Upright text with `-` drawn as a minus sign. */
function upright(c: Context, text: string, kind: AtomKind = 'ord'): MathBox {
  const parts = [...text].map((char) =>
    codeBox(c, char === '-' ? MINUS : (char.codePointAt(0) ?? 0x20), kind),
  );
  return { ...hpack(parts.map((box) => ({ box, gap: 0 }))), kind, italic: 0 };
}

const scriptContext = (c: Context): Context => ({ ...c, style: smaller(c.style) });

/** A glyph at least `target` points wide: a horizontal variant, else an assembly of parts. */
function wide(c: Context, code: number, target: number): MathBox {
  const font = c.font;
  const glyph = font.glyph(code) ?? 0;
  const text = String.fromCodePoint(code);
  const scale = sizeOf(c) / font.unitsPerEm;
  const built = font.horizontal(glyph);
  const wanted = target / scale;
  if (!built) return glyphBox(c, glyph, text, 'rel');
  for (const variant of [{ glyph, advance: font.box(glyph).advance }, ...built.variants]) {
    if (variant.advance >= wanted) return glyphBox(c, variant.glyph, text, 'rel');
  }
  const parts = built.assembly?.parts ?? [];
  if (!parts.some((part) => part.extender)) {
    return glyphBox(c, built.variants.at(-1)?.glyph ?? glyph, text, 'rel');
  }
  const overlap = font.minConnectorOverlap;
  let list = parts.filter((part) => !part.extender);
  for (let repeat = 1; repeat < MOST_PARTS; repeat++) {
    list = parts.flatMap((part) => (part.extender ? Array(repeat).fill(part) : [part]));
    const longest =
      list.reduce((sum, part) => sum + part.fullAdvance, 0) - (list.length - 1) * overlap;
    if (longest >= wanted || list.length >= MOST_PARTS) break;
  }
  const total = list.reduce((sum, part) => sum + part.fullAdvance, 0);
  let most = Number.POSITIVE_INFINITY;
  for (let i = 0; i + 1 < list.length; i++) {
    const a = list[i];
    const b = list[i + 1];
    if (a && b) most = Math.min(most, a.endConnector, b.startConnector);
  }
  const joints = Math.max(1, list.length - 1);
  const shared = Math.min(Math.max(overlap, (total - wanted) / joints), Math.max(overlap, most));
  const size = sizeOf(c);
  const items: MathItem[] = [];
  let at = 0;
  let ascent = 0;
  let descent = 0;
  for (const [i, part] of list.entries()) {
    const box = font.box(part.glyph);
    items.push({
      k: 'glyph',
      glyph: part.glyph,
      text: i === 0 ? text : '',
      x: at * scale,
      y: 0,
      size,
    });
    ascent = Math.max(ascent, box.ascent * scale);
    descent = Math.max(descent, box.descent * scale);
    at += part.fullAdvance - shared;
  }
  return { width: (at + shared) * scale, ascent, descent, italic: 0, kind: 'rel', items };
}

/** A reaction arrow, stretched to cover its conditions, which sit above and below it. */
function arrow(c: Context, token: Extract<ChemToken, { t: 'arrow' }>): MathBox {
  const small = scriptContext(c);
  const above = token.above?.length ? species(small, token.above) : undefined;
  const below = token.below?.length ? species(small, token.below) : undefined;
  const longest = Math.max(above?.width ?? 0, below?.width ?? 0);
  const target = Math.max(longest + 0.5 * em(c), 1.5 * em(c));
  const shaft = onAxis(c, wide(c, ARROWS[token.kind] ?? 0x2192, target));
  const width = Math.max(shaft.width, longest);
  const items = moved(shaft.items, (width - shaft.width) / 2, 0);
  let ascent = shaft.ascent;
  let descent = shaft.descent;
  const gap = k(c, 'upperLimitGapMin') / 2;
  if (above) {
    const up = shaft.ascent + gap + above.descent;
    items.push(...moved(above.items, (width - above.width) / 2, up));
    ascent = up + above.ascent;
  }
  if (below) {
    const down = shaft.descent + gap + below.ascent;
    items.push(...moved(below.items, (width - below.width) / 2, -down));
    descent = down + below.descent;
  }
  return { width, ascent, descent, italic: 0, kind: 'rel', items };
}

/** Mass and atomic numbers before an element, right-aligned. */
function prescripts(c: Context, token: Extract<ChemToken, { t: 'isotope' }>): MathBox {
  const small = scriptContext(c);
  const sup = upright(small, token.mass);
  const sub = token.number === undefined ? undefined : upright(small, token.number);
  const width = Math.max(sup.width, sub?.width ?? 0);
  const box = attach(c, { ...empty(), width: 0 }, sup, sub, {
    supX: width - sup.width,
    subX: width - (sub?.width ?? 0),
  });
  return { ...box, width };
}

interface Piece {
  box: MathBox;
  gap: number;
}

/** Lays out a token list: one reaction, or the conditions on an arrow. */
function species(c: Context, tokens: readonly ChemToken[]): MathBox {
  const pieces: Piece[] = [];
  let gapNext = 0;
  const push = (box: MathBox, before = 0, after = 0) => {
    pieces.push({ box, gap: gapNext + (pieces.length ? before : 0) });
    gapNext = after;
  };
  const script = (raw: string) => upright(scriptContext(c), raw);
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i] as ChemToken;
    switch (token.t) {
      case 'count':
      case 'charge': {
        // A count followed by a charge sits as one pair of scripts on the part before.
        let sub: MathBox | undefined;
        let sup: MathBox | undefined;
        if (token.t === 'count') {
          sub = script(token.v);
          const next = tokens[i + 1];
          if (next?.t === 'charge') {
            sup = script(next.v);
            i++;
          }
        } else {
          sup = script(token.v);
        }
        const last = pieces.pop();
        const base = last?.box ?? empty();
        const plain = { ...base, simple: true };
        pieces.push({ box: attach(c, plain, sup, sub), gap: last?.gap ?? gapNext });
        break;
      }
      case 'element':
      case 'coefficient':
        push(upright(c, token.t === 'element' ? token.symbol : token.v));
        break;
      case 'isotope':
        push(prescripts(c, token));
        break;
      case 'state':
        push(upright({ ...c, base: c.base * 0.85 }, `(${token.v})`));
        break;
      case 'open':
      case 'close':
        push(upright(c, token.v));
        break;
      case 'plus':
        push(upright(c, '+'), mu(c, 4), mu(c, 4));
        break;
      case 'dot':
        push(codeBox(c, 0x22c5, 'bin'), mu(c, 3), mu(c, 3));
        break;
      case 'arrow':
        push(arrow(c, token), mu(c, 5), mu(c, 5));
        break;
      case 'gas':
        push(codeBox(c, 0x2191, 'ord'), mu(c, 3), 0);
        break;
      case 'precipitate':
        push(codeBox(c, 0x2193, 'ord'), mu(c, 3), 0);
        break;
      case 'symbol': {
        const atom = symbolAtom(token.name);
        push(codeBox(c, atom?.code ?? 0x3f, 'ord'));
        break;
      }
      case 'text':
        push(textBox(c, token.v, 'ord'));
        break;
      case 'space':
        gapNext += mu(c, 4);
        break;
    }
  }
  return { ...hpack(pieces), italic: 0 };
}

/** The box of a `\ce{…}` node. Text the tokenizer refuses (already reported by the parser) is set as is. */
export function chemistry(c: Context, text: string): MathBox {
  const parsed = chemTokens(text);
  if (!parsed.ok) return textBox(c, text, 'ord');
  return { ...species(c, parsed.tokens), kind: 'ord', simple: false };
}

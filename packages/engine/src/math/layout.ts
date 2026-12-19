// Math layout (adr/0115): TeX's rules (The TeXbook, appendix G) with every size and gap from the font's
// MATH table. A pure function from the math tree to a box of glyphs and rules; nothing is drawn here.
// Boxes measure in points, y up from the baseline.
import type { AccentKind, MathNode, MathRow } from '@pageloom/core';
import {
  type AtomKind,
  atomSpace,
  BIG_OP_CODES,
  charAtom,
  delimiterCode,
  symbolAtom,
} from './atoms';
import { chemistry } from './chem-layout';
import type { MathFont } from './font';
import type { MathConstants } from './ot-math';

export type MathStyle = 'display' | 'text' | 'script' | 'scriptscript';

export type MathItem =
  | { k: 'glyph'; glyph: number; text: string; x: number; y: number; size: number }
  /** A filled rectangle; `y` is its bottom. */
  | { k: 'rule'; x: number; y: number; width: number; height: number }
  /**
   * Editing only (`marks`): where a caret goes in a row of the tree. `index` -1 is the row's own box,
   * `width` wide; other indexes are caret places before that item. Drawing skips marks.
   */
  | {
      k: 'mark';
      row: string;
      index: number;
      x: number;
      y: number;
      ascent: number;
      descent: number;
      width?: number;
    };

export interface MathBox {
  width: number;
  ascent: number;
  descent: number;
  italic: number;
  kind: AtomKind;
  items: MathItem[];
  /** True for one glyph of a letter, digit or symbol: scripts attach to it as to a character. */
  simple?: boolean;
}

export interface MathLayoutOptions {
  font: MathFont;
  /** The text size in points. */
  size: number;
  style?: 'display' | 'text';
  /**
   * For the formula editor: a key for each row of the tree. Rows then carry caret marks, empty rows
   * show as placeholder boxes and empty limits and root indexes keep their place.
   */
  marks?: ReadonlyMap<MathRow, string>;
}

export interface Context {
  font: MathFont;
  base: number;
  style: MathStyle;
  cramped: boolean;
  marks?: ReadonlyMap<MathRow, string>;
}

const MOST_ASSEMBLY_PARTS = 200;

export const empty = (kind: AtomKind = 'ord'): MathBox => ({
  width: 0,
  ascent: 0,
  descent: 0,
  italic: 0,
  kind,
  items: [],
});

export const moved = (items: readonly MathItem[], dx: number, dy: number): MathItem[] =>
  items.map((item) => ({ ...item, x: item.x + dx, y: item.y + dy }));

/** Font size in points for a style. */
export function sizeOf(c: Context, style: MathStyle = c.style): number {
  const k = c.font.constants;
  if (style === 'script') return (c.base * k.scriptPercentScaleDown) / 100;
  if (style === 'scriptscript') return (c.base * k.scriptScriptPercentScaleDown) / 100;
  return c.base;
}

/** A MATH constant in points at the context's size. */
export function k(c: Context, name: keyof MathConstants): number {
  return (c.font.constants[name] * sizeOf(c)) / c.font.unitsPerEm;
}

export const em = (c: Context) => sizeOf(c);
const isScript = (style: MathStyle) => style === 'script' || style === 'scriptscript';
export const smaller = (style: MathStyle): MathStyle =>
  style === 'display' || style === 'text' ? 'script' : 'scriptscript';
const fractionStyle = (style: MathStyle): MathStyle =>
  style === 'display' ? 'text' : style === 'text' ? 'script' : 'scriptscript';

export function glyphBox(c: Context, glyph: number, text: string, kind: AtomKind, dy = 0): MathBox {
  const size = sizeOf(c);
  const scale = size / c.font.unitsPerEm;
  const box = c.font.box(glyph);
  const italic = c.font.italicCorrection(glyph) * scale;
  return {
    width: box.advance * scale,
    ascent: box.ascent * scale + dy,
    descent: box.descent * scale - dy,
    italic,
    kind,
    items: [{ k: 'glyph', glyph, text, x: 0, y: dy, size }],
    simple: true,
  };
}

export function codeBox(c: Context, code: number, kind: AtomKind): MathBox {
  const glyph = c.font.glyph(code) ?? 0;
  return glyphBox(c, glyph, String.fromCodePoint(code), kind);
}

/** Upright text, glyph by glyph from the math font. */
export function textBox(c: Context, text: string, kind: AtomKind): MathBox {
  const parts = [...text].map((char) => codeBox(c, char.codePointAt(0) ?? 0x20, kind));
  return { ...hpack(parts.map((part) => ({ box: part, gap: 0 }))), kind, italic: 0 };
}

/** Boxes side by side, each after the gap before it. */
export function hpack(parts: readonly { box: MathBox; gap: number }[]): MathBox {
  const out = empty();
  let x = 0;
  for (const { box, gap } of parts) {
    x += gap;
    out.items.push(...moved(box.items, x, 0));
    out.ascent = Math.max(out.ascent, box.ascent);
    out.descent = Math.max(out.descent, box.descent);
    x += box.width;
  }
  out.width = x;
  out.italic = parts.at(-1)?.box.italic ?? 0;
  return out;
}

/** A glyph of at least `target` points tall: a size variant, else an assembly of parts. */
function stretched(c: Context, code: number, target: number, kind: AtomKind): MathBox {
  const font = c.font;
  const glyph = font.glyph(code) ?? 0;
  const size = sizeOf(c);
  const scale = size / font.unitsPerEm;
  const built = font.vertical(glyph);
  const text = String.fromCodePoint(code);
  if (!built) return glyphBox(c, glyph, text, kind);
  const wanted = target / scale;
  for (const variant of [{ glyph, advance: heightOf(font, glyph) }, ...built.variants]) {
    if (variant.advance >= wanted) return glyphBox(c, variant.glyph, text, kind);
  }
  const assembly = built.assembly;
  if (!assembly || !assembly.parts.some((part) => part.extender)) {
    const last = built.variants.at(-1);
    return glyphBox(c, last?.glyph ?? glyph, text, kind);
  }
  return assemble(c, assembly.parts, wanted, text, kind);
}

const heightOf = (font: MathFont, glyph: number) => {
  const box = font.box(glyph);
  return box.ascent + box.descent;
};

/** Parts bottom to top, extenders repeated until the stack is at least `wanted` font units tall. */
function assemble(
  c: Context,
  parts: readonly {
    glyph: number;
    startConnector: number;
    endConnector: number;
    fullAdvance: number;
    extender: boolean;
  }[],
  wanted: number,
  text: string,
  kind: AtomKind,
): MathBox {
  const font = c.font;
  const overlap = font.minConnectorOverlap;
  let list = parts.filter((part) => !part.extender);
  for (let repeat = 1; repeat < MOST_ASSEMBLY_PARTS; repeat++) {
    list = parts.flatMap((part) => (part.extender ? Array(repeat).fill(part) : [part]));
    const longest =
      list.reduce((sum, part) => sum + part.fullAdvance, 0) - (list.length - 1) * overlap;
    if (longest >= wanted || list.length >= MOST_ASSEMBLY_PARTS) break;
  }
  // Spread the overlaps evenly, from the least the font allows to what the connectors allow.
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
  const scale = size / font.unitsPerEm;
  const items: MathItem[] = [];
  let at = 0;
  let width = 0;
  for (const [i, part] of list.entries()) {
    const box = font.box(part.glyph);
    // Each part sits with the bottom of its ink at the running height; only the first carries the text.
    items.push({
      k: 'glyph',
      glyph: part.glyph,
      text: i === 0 ? text : '',
      x: 0,
      y: (at + box.descent) * scale,
      size,
    });
    width = Math.max(width, box.advance);
    at += part.fullAdvance - shared;
  }
  const height = (at + shared) * scale;
  return { width: width * scale, ascent: height, descent: 0, italic: 0, kind, items };
}

/** Centres a box on the math axis. */
export function onAxis(c: Context, box: MathBox): MathBox {
  const axis = k(c, 'axisHeight');
  const shift = axis - (box.ascent - box.descent) / 2;
  return {
    ...box,
    ascent: box.ascent + shift,
    descent: box.descent - shift,
    items: moved(box.items, 0, shift),
  };
}

/** A delimiter that covers `body`'s height around the axis; an empty one is a small space. */
function delimiter(
  c: Context,
  delim: string,
  ascent: number,
  descent: number,
  kind: AtomKind,
): MathBox {
  const code = delimiterCode(delim);
  if (code === undefined) return { ...empty(kind), width: 0.12 * em(c) };
  const axis = k(c, 'axisHeight');
  const half = Math.max(ascent - axis, descent + axis);
  const shortfall = 0.1 * em(c);
  const target = Math.max(
    2 * half * 0.901,
    2 * half - shortfall,
    (c.font.constants.delimitedSubFormulaMinHeight * sizeOf(c)) / c.font.unitsPerEm,
  );
  return onAxis(c, stretched(c, code, target, kind));
}

function fraction(c: Context, node: Extract<MathNode, { t: 'frac' }>): MathBox {
  const style: MathStyle =
    node.style === 'display' ? 'display' : node.style === 'text' ? 'text' : c.style;
  const at = { ...c, style };
  const display = style === 'display';
  const num = layoutRow({ ...c, style: fractionStyle(style) }, node.num);
  const den = layoutRow({ ...c, style: fractionStyle(style), cramped: true }, node.den);
  const axis = k(at, 'axisHeight');
  const t = k(at, 'fractionRuleThickness');
  let up = k(at, display ? 'fractionNumeratorDisplayStyleShiftUp' : 'fractionNumeratorShiftUp');
  let down = k(
    at,
    display ? 'fractionDenominatorDisplayStyleShiftDown' : 'fractionDenominatorShiftDown',
  );
  const numGap = k(at, display ? 'fractionNumDisplayStyleGapMin' : 'fractionNumeratorGapMin');
  const denGap = k(at, display ? 'fractionDenomDisplayStyleGapMin' : 'fractionDenominatorGapMin');
  up = Math.max(up, axis + t / 2 + numGap + num.descent);
  down = Math.max(down, denGap + den.ascent - axis + t / 2);
  const pad = 0.12 * em(at);
  const width = Math.max(num.width, den.width) + 2 * pad;
  const items: MathItem[] = [
    ...moved(num.items, (width - num.width) / 2, up),
    ...moved(den.items, (width - den.width) / 2, -down),
    { k: 'rule', x: pad / 2, y: axis - t / 2, width: width - pad, height: t },
  ];
  return {
    width,
    ascent: Math.max(up + num.ascent, axis + t / 2),
    descent: Math.max(down + den.descent, -(axis - t / 2)),
    italic: 0,
    kind: 'inner',
    items,
  };
}

/** Attaches a superscript and a subscript to a base. */
function scripts(
  c: Context,
  base: MathBox,
  sup: MathRow | undefined,
  sub: MathRow | undefined,
  side = { supX: base.width + base.italic, subX: base.width },
): MathBox {
  const scriptContext = { ...c, style: smaller(c.style) };
  const supBox = sup && layoutRow(scriptContext, sup);
  const subBox = sub && layoutRow({ ...scriptContext, cramped: true }, sub);
  return attach(c, base, supBox, subBox, side);
}

/** Places script boxes, already laid out in the script style, beside a base (TeX's rule 18). */
export function attach(
  c: Context,
  base: MathBox,
  supBox: MathBox | undefined,
  subBox: MathBox | undefined,
  side = { supX: base.width + base.italic, subX: base.width },
): MathBox {
  const scriptScale = sizeOf(c, smaller(c.style)) / c.font.unitsPerEm;
  let u = base.simple ? 0 : base.ascent - c.font.constants.superscriptBaselineDropMax * scriptScale;
  let v = base.simple ? 0 : base.descent + c.font.constants.subscriptBaselineDropMin * scriptScale;
  if (supBox) {
    u = Math.max(
      u,
      k(c, c.cramped ? 'superscriptShiftUpCramped' : 'superscriptShiftUp'),
      supBox.descent + k(c, 'superscriptBottomMin'),
    );
  }
  if (subBox && !supBox) {
    v = Math.max(v, k(c, 'subscriptShiftDown'), subBox.ascent - k(c, 'subscriptTopMax'));
  }
  if (subBox && supBox) {
    v = Math.max(v, k(c, 'subscriptShiftDown'));
    const gap = u - supBox.descent - (subBox.ascent - v);
    const least = k(c, 'subSuperscriptGapMin');
    if (gap < least) {
      v += least - gap;
      const lift = k(c, 'superscriptBottomMaxWithSubscript') - (u - supBox.descent);
      if (lift > 0) {
        u += lift;
        v -= lift;
      }
    }
  }
  const after = k(c, 'spaceAfterScript');
  const items = [...base.items];
  let width = base.width;
  let ascent = base.ascent;
  let descent = base.descent;
  if (supBox) {
    items.push(...moved(supBox.items, side.supX, u));
    width = Math.max(width, side.supX + supBox.width + after);
    ascent = Math.max(ascent, u + supBox.ascent);
  }
  if (subBox) {
    items.push(...moved(subBox.items, side.subX, -v));
    width = Math.max(width, side.subX + subBox.width + after);
    descent = Math.max(descent, v + subBox.descent);
  }
  return { width, ascent, descent, italic: 0, kind: base.kind, items };
}

function radical(c: Context, body: MathRow, index: MathRow | undefined): MathBox {
  const inner = layoutRow({ ...c, cramped: true }, body);
  const display = c.style === 'display';
  let gap = k(c, display ? 'radicalDisplayStyleVerticalGap' : 'radicalVerticalGap');
  const t = k(c, 'radicalRuleThickness');
  const extra = k(c, 'radicalExtraAscender');
  const sign = stretched(c, 0x221a, inner.ascent + inner.descent + gap + t, 'ord');
  const height = sign.ascent + sign.descent;
  const delta = height - (inner.ascent + inner.descent + gap + t);
  if (delta > 0) gap += delta / 2;
  // The sign's top meets the top of the rule.
  const top = inner.ascent + gap + t;
  const lift = top - sign.ascent;
  const parts: MathItem[] = [
    ...moved(sign.items, 0, lift),
    ...moved(inner.items, sign.width, 0),
    { k: 'rule', x: sign.width, y: inner.ascent + gap, width: inner.width, height: t },
  ];
  let box: MathBox = {
    width: sign.width + inner.width,
    ascent: top + extra,
    descent: Math.max(inner.descent, sign.descent - lift),
    italic: 0,
    kind: 'ord',
    items: parts,
  };
  if (index && (index.items.length > 0 || c.marks)) {
    const degree = layoutRow({ ...c, style: 'scriptscript' }, index);
    const before = k(c, 'radicalKernBeforeDegree');
    const after = k(c, 'radicalKernAfterDegree');
    const raise = (c.font.constants.radicalDegreeBottomRaisePercent / 100) * height;
    const bottom = lift - sign.descent;
    const y = bottom + raise + degree.descent;
    const shift = Math.max(0, before + degree.width + after);
    box = {
      width: shift + box.width,
      ascent: Math.max(box.ascent, y + degree.ascent),
      descent: box.descent,
      italic: 0,
      kind: 'ord',
      items: [...moved(degree.items, before, y), ...moved(box.items, shift, 0)],
    };
  }
  return box;
}

function bigOperator(
  c: Context,
  node: Extract<MathNode, { t: 'bigop' }>,
  sup?: MathRow,
  sub?: MathRow,
): MathBox {
  const display = c.style === 'display';
  let base: MathBox;
  if (node.name === 'lim') {
    base = { ...textBox(c, 'lim', 'op'), simple: false };
  } else {
    const code = BIG_OP_CODES[node.name];
    const glyph = c.font.glyph(code) ?? 0;
    let chosen = glyph;
    if (display) {
      const least = c.font.constants.displayOperatorMinHeight;
      for (const variant of c.font.vertical(glyph)?.variants ?? []) {
        chosen = variant.glyph;
        if (variant.advance >= least) break;
      }
    }
    base = { ...onAxis(c, glyphBox(c, chosen, String.fromCodePoint(code), 'op')), simple: false };
  }
  // While editing, empty limits keep their place unless a script stands in for them.
  const upper = node.upper.items.length > 0 || (c.marks && !sup) ? node.upper : sup;
  const lower = node.lower.items.length > 0 || (c.marks && !sub) ? node.lower : sub;
  const integral = node.name === 'int' || node.name === 'oint' || node.name === 'iint';
  if (!upper && !lower) return { ...base, kind: 'op' };
  if (!display || integral) {
    const italic = base.italic;
    return {
      ...scripts(c, { ...base, italic: 0 }, upper, lower, {
        supX: base.width,
        subX: base.width - italic,
      }),
      kind: 'op',
    };
  }
  // Limits above and below, centred.
  const script = { ...c, style: smaller(c.style) };
  const up = upper && layoutRow(script, upper);
  const low = lower && layoutRow({ ...script, cramped: true }, lower);
  const width = Math.max(base.width, up?.width ?? 0, low?.width ?? 0);
  const items = moved(base.items, (width - base.width) / 2, 0);
  let ascent = base.ascent;
  let descent = base.descent;
  if (up) {
    const shift = Math.max(
      k(c, 'upperLimitBaselineRiseMin') + 0,
      base.ascent + k(c, 'upperLimitGapMin') + up.descent,
    );
    items.push(...moved(up.items, (width - up.width) / 2, shift));
    ascent = shift + up.ascent;
  }
  if (low) {
    const shift = Math.max(
      k(c, 'lowerLimitBaselineDropMin'),
      base.descent + k(c, 'lowerLimitGapMin') + low.ascent,
    );
    items.push(...moved(low.items, (width - low.width) / 2, -shift));
    descent = shift + low.descent;
  }
  return { width, ascent, descent, italic: 0, kind: 'op', items };
}

/** Combining marks, as math fonts draw accents; then spacing forms for fonts without them. */
const ACCENT_CODES: Record<Exclude<AccentKind, 'bar'>, readonly number[]> = {
  hat: [0x302, 0x2c6, 0x5e],
  tilde: [0x303, 0x2dc, 0x7e],
  dot: [0x307, 0x2d9],
  ddot: [0x308, 0xa8],
  vec: [0x20d7, 0x2192],
};

/** A mark over a formula (adr/0158): a rule for `bar`, else the font's accent, widened when it has wider forms. */
function accent(c: Context, node: Extract<MathNode, { t: 'accent' }>): MathBox {
  const body = layoutRow({ ...c, cramped: true }, node.body);
  if (node.kind === 'bar') {
    const gap = k(c, 'overbarVerticalGap');
    const t = k(c, 'overbarRuleThickness');
    return {
      width: body.width,
      ascent: body.ascent + gap + t + k(c, 'overbarExtraAscender'),
      descent: body.descent,
      italic: body.italic,
      kind: 'ord',
      items: [
        ...body.items,
        { k: 'rule', x: 0, y: body.ascent + gap, width: body.width, height: t },
      ],
    };
  }
  const font = c.font;
  const scale = sizeOf(c) / font.unitsPerEm;
  const code = ACCENT_CODES[node.kind].find((code) => font.glyph(code) !== undefined);
  if (code === undefined) return body;
  let glyph = font.glyph(code) as number;
  // The widest form that still fits over the formula.
  for (const variant of font.horizontal(glyph)?.variants ?? []) {
    if (variant.advance * scale > body.width) break;
    glyph = variant.glyph;
  }
  const ink = font.box(glyph);
  const markAt = (font.topAccentAttachment(glyph) ?? (ink.left + ink.right) / 2) * scale;
  // Over one glyph, the font says where its accent goes; over more, the middle.
  const drawn = body.items.filter((item) => item.k !== 'mark');
  const [only] = drawn;
  let baseAt = body.width / 2;
  if (body.simple && drawn.length === 1 && only?.k === 'glyph') {
    const attach = font.topAccentAttachment(only.glyph);
    if (attach !== undefined) baseAt = only.x + (attach * only.size) / font.unitsPerEm;
  }
  const shift = Math.max(0, body.ascent - k(c, 'accentBaseHeight'));
  return {
    width: body.width,
    ascent: Math.max(body.ascent, shift + ink.ascent * scale),
    descent: body.descent,
    italic: body.italic,
    kind: 'ord',
    items: [
      ...body.items,
      {
        k: 'glyph',
        glyph,
        text: String.fromCodePoint(code),
        x: baseAt - markAt,
        y: shift,
        size: sizeOf(c),
      },
    ],
  };
}

const BRACKETS: Record<string, [string, string]> = {
  pmatrix: ['(', ')'],
  bmatrix: ['[', ']'],
  vmatrix: ['|', '|'],
  Bmatrix: ['{', '}'],
  matrix: ['', ''],
  cases: ['{', ''],
};

function matrix(c: Context, node: Extract<MathNode, { t: 'matrix' }>): MathBox {
  const aligned = node.kind === 'aligned';
  // Aligned equations keep the display style; grids are set one size smaller.
  const cellContext = {
    ...c,
    style: (c.style === 'display' && !aligned ? 'text' : c.style) as MathStyle,
  };
  const size = em(c);
  const strutUp = 0.7 * size;
  const strutDown = 0.3 * size;
  const rowGap = 0.3 * size;
  const gapAfter = (col: number) =>
    aligned ? (col % 2 === 0 ? 0 : 2 * size) : node.kind === 'cases' ? 1 * size : 0.8 * size;
  // In aligned equations a right-hand side starts after an empty atom, so `&=` spaces the = as a relation.
  const cells = node.cells.map((cell, i) =>
    layoutRow(cellContext, cell, aligned && (i % node.cols) % 2 === 1),
  );
  const widths = Array.from({ length: node.cols }, (_, col) =>
    Math.max(
      0,
      ...Array.from({ length: node.rows }, (_, r) => cells[r * node.cols + col]?.width ?? 0),
    ),
  );
  const heights = Array.from({ length: node.rows }, (_, r) => {
    const row = cells.slice(r * node.cols, (r + 1) * node.cols);
    return {
      up: Math.max(strutUp, ...row.map((cell) => cell.ascent)),
      down: Math.max(strutDown, ...row.map((cell) => cell.descent)),
    };
  });
  const items: MathItem[] = [];
  let y = 0;
  const baselines: number[] = [];
  heights.forEach((h, r) => {
    if (r > 0) y -= (heights[r - 1]?.down ?? 0) + rowGap + h.up;
    baselines.push(y);
  });
  for (let r = 0; r < node.rows; r++) {
    let x = 0;
    for (let col = 0; col < node.cols; col++) {
      const cell = cells[r * node.cols + col] as MathBox;
      const w = widths[col] ?? 0;
      const dx =
        node.kind === 'cases'
          ? 0
          : aligned
            ? col % 2 === 0
              ? w - cell.width
              : 0
            : (w - cell.width) / 2;
      items.push(...moved(cell.items, x + dx, baselines[r] ?? 0));
      x += w + gapAfter(col);
    }
  }
  let width = widths.reduce((sum, w) => sum + w, 0);
  for (let col = 0; col + 1 < node.cols; col++) width += gapAfter(col);
  const top = heights[0]?.up ?? 0;
  const bottom = -(baselines.at(-1) ?? 0) + (heights.at(-1)?.down ?? 0);
  const grid = onAxis(c, { width, ascent: top, descent: bottom, italic: 0, kind: 'ord', items });
  const [left, right] = BRACKETS[node.kind] ?? ['', ''];
  if (!left && !right) return { ...grid, kind: 'inner' };
  const open = left ? delimiter(c, left, grid.ascent, grid.descent, 'open') : empty('open');
  const close = right ? delimiter(c, right, grid.ascent, grid.descent, 'close') : empty('close');
  const pad = 0.15 * size;
  return {
    ...hpack([
      { box: open, gap: 0 },
      { box: grid, gap: pad },
      { box: close, gap: pad },
    ]),
    kind: 'inner',
  };
}

const SPACE_MU: Record<string, number> = { ',': 3, ':': 4, ';': 5, '!': -3, quad: 18, qquad: 36 };

/** The box of one node, given the next nodes for scripts. */
function nodeBox(c: Context, node: MathNode): MathBox {
  switch (node.t) {
    case 'char': {
      const atom = charAtom(node.v);
      return codeBox(c, atom.code, atom.kind);
    }
    case 'sym': {
      const atom = symbolAtom(node.name);
      return atom ? codeBox(c, atom.code, atom.kind) : codeBox(c, 0x3f, 'ord');
    }
    case 'fn':
      return { ...textBox(c, node.name, 'op'), simple: false };
    case 'text':
      return textBox(c, node.v, 'ord');
    case 'ce':
      return chemistry(c, node.text);
    case 'frac':
      return fraction(c, node);
    case 'sqrt':
      return radical(c, node.body, undefined);
    case 'accent':
      return accent(c, node);
    case 'root':
      return radical(c, node.body, node.index);
    case 'delim': {
      const body = layoutRow(c, node.body);
      const open = delimiter(c, node.left, body.ascent, body.descent, 'open');
      const close = delimiter(c, node.right, body.ascent, body.descent, 'close');
      return {
        ...hpack([
          { box: open, gap: 0 },
          { box: body, gap: 0 },
          { box: close, gap: 0 },
        ]),
        kind: 'inner',
      };
    }
    case 'matrix':
      return matrix(c, node);
    case 'bigop':
      return bigOperator(c, node);
    case 'space':
      return { ...empty('ord'), width: ((SPACE_MU[node.name] ?? 0) * em(c)) / 18 };
    case 'sup':
    case 'sub':
      // A script with no base: an empty base.
      return scripts(
        c,
        empty(),
        node.t === 'sup' ? node.body : undefined,
        node.t === 'sub' ? node.body : undefined,
      );
  }
}

/** Caret places of a row while editing: before each item, and the row's box. */
function rowMarks(
  key: string,
  box: MathBox,
  starts: readonly { first: number; count: number; x: number; gap: number; base: number }[],
  length: number,
): MathItem[] {
  const mark = (index: number, x: number, width?: number): MathItem => ({
    k: 'mark',
    row: key,
    index,
    x,
    y: 0,
    ascent: box.ascent,
    descent: box.descent,
    ...(width !== undefined && { width }),
  });
  const out = [mark(-1, 0, box.width)];
  for (const atom of starts) {
    // Between two atoms the caret stands in the middle of the space; scripts start after the base.
    out.push(mark(atom.first, atom.x - atom.gap / 2));
    for (let i = 1; i < atom.count; i++) out.push(mark(atom.first + i, atom.x + atom.base));
  }
  out.push(mark(length, box.width));
  return out;
}

/** An empty slot while editing: a box the size of a small letter, for a dashed placeholder. */
function placeholder(c: Context): MathBox {
  const size = em(c);
  return {
    width: 0.6 * size,
    ascent: 0.7 * size,
    descent: 0.1 * size,
    italic: 0,
    kind: 'ord',
    items: [],
  };
}

function layoutRow(c: Context, row: MathRow, lead = false): MathBox {
  const key = c.marks?.get(row);
  if (key !== undefined && row.items.length === 0) {
    const box = placeholder(c);
    return { ...box, items: rowMarks(key, box, [], 0) };
  }
  const atoms: MathBox[] = lead ? [empty('ord')] : [];
  const starts: { first: number; count: number; base: number }[] = [];
  const items = row.items;
  for (let i = 0; i < items.length; i++) {
    const node = items[i] as MathNode;
    if (node.t === 'sup' || node.t === 'sub') {
      const box = nodeBox(c, node);
      starts.push({ first: i, count: 1, base: 0 });
      atoms.push(box);
      continue;
    }
    // Scripts that follow attach to this atom: at most one of each.
    let sup: MathRow | undefined;
    let sub: MathRow | undefined;
    let j = i + 1;
    for (; j < items.length; j++) {
      const next = items[j] as MathNode;
      if (next.t === 'sup' && !sup) sup = next.body;
      else if (next.t === 'sub' && !sub) sub = next.body;
      else break;
    }
    let box: MathBox;
    let base: number;
    if (node.t === 'bigop') {
      box = bigOperator(c, node, sup, sub);
      base = key === undefined ? 0 : bigOperator(c, node).width;
    } else {
      box = nodeBox(c, node);
      base = box.width;
      if (sup || sub) box = { ...scripts(c, box, sup, sub), simple: false };
    }
    starts.push({ first: i, count: j - i, base });
    atoms.push(box);
    i = j - 1;
  }
  // A binary operator with nothing to join becomes ordinary (unary minus).
  const kinds = atoms.map((atom) => atom.kind);
  for (let i = 0; i < kinds.length; i++) {
    if (kinds[i] !== 'bin') continue;
    const before = kinds[i - 1];
    const after = kinds[i + 1];
    if (before === undefined || ['bin', 'op', 'rel', 'open', 'punct'].includes(before))
      kinds[i] = 'ord';
    else if (after === undefined || ['rel', 'close', 'punct'].includes(after)) kinds[i] = 'ord';
  }
  const script = isScript(c.style);
  const mu = em(c) / 18;
  const parts = atoms.map((box, i) => {
    const before = kinds[i - 1];
    const gap = before === undefined ? 0 : atomSpace(before, kinds[i] as AtomKind, script) * mu;
    return { box, gap };
  });
  const packed = hpack(parts);
  const own = lead ? atoms.slice(1) : atoms;
  const box: MathBox = {
    ...packed,
    kind: own.length === 1 ? (kinds[lead ? 1 : 0] ?? 'ord') : 'ord',
    simple: own.length === 1 && own[0]?.simple === true,
  };
  if (key === undefined) return box;
  let x = 0;
  const placed = parts.map((part) => {
    x += part.gap;
    const at = { x, gap: part.gap };
    x += part.box.width;
    return at;
  });
  const offset = lead ? 1 : 0;
  const withX = starts.map((atom, i) => ({
    ...atom,
    ...(placed[i + offset] as { x: number; gap: number }),
  }));
  return { ...box, items: [...box.items, ...rowMarks(key, box, withX, items.length)] };
}

/** Lays a formula out: a box with its glyphs and rules, in points, y up from the baseline. */
export function layoutMath(tree: MathRow, options: MathLayoutOptions): MathBox {
  return layoutRow(
    {
      font: options.font,
      base: options.size,
      style: options.style ?? 'text',
      cramped: false,
      ...(options.marks && { marks: options.marks }),
    },
    tree,
  );
}

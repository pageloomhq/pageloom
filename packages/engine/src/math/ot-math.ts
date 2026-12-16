// The OpenType MATH table, read from the font's bytes (adr/0115): harfbuzzjs does not expose the
// hb_ot_math functions. Constants, italic corrections, top accent attachments, extended shapes, and the
// size variants and glyph assemblies of stretchy glyphs. Values are in font units. A table that is
// missing or damaged gives no math data, never a throw.
import { tableOf } from '../text/shape';

/** The MathConstants record, by the names the OpenType specification gives them. */
export const MATH_CONSTANT_NAMES = [
  'mathLeading',
  'axisHeight',
  'accentBaseHeight',
  'flattenedAccentBaseHeight',
  'subscriptShiftDown',
  'subscriptTopMax',
  'subscriptBaselineDropMin',
  'superscriptShiftUp',
  'superscriptShiftUpCramped',
  'superscriptBottomMin',
  'superscriptBaselineDropMax',
  'subSuperscriptGapMin',
  'superscriptBottomMaxWithSubscript',
  'spaceAfterScript',
  'upperLimitGapMin',
  'upperLimitBaselineRiseMin',
  'lowerLimitGapMin',
  'lowerLimitBaselineDropMin',
  'stackTopShiftUp',
  'stackTopDisplayStyleShiftUp',
  'stackBottomShiftDown',
  'stackBottomDisplayStyleShiftDown',
  'stackGapMin',
  'stackDisplayStyleGapMin',
  'stretchStackTopShiftUp',
  'stretchStackBottomShiftDown',
  'stretchStackGapAboveMin',
  'stretchStackGapBelowMin',
  'fractionNumeratorShiftUp',
  'fractionNumeratorDisplayStyleShiftUp',
  'fractionDenominatorShiftDown',
  'fractionDenominatorDisplayStyleShiftDown',
  'fractionNumeratorGapMin',
  'fractionNumDisplayStyleGapMin',
  'fractionRuleThickness',
  'fractionDenominatorGapMin',
  'fractionDenomDisplayStyleGapMin',
  'skewedFractionHorizontalGap',
  'skewedFractionVerticalGap',
  'overbarVerticalGap',
  'overbarRuleThickness',
  'overbarExtraAscender',
  'underbarVerticalGap',
  'underbarRuleThickness',
  'underbarExtraDescender',
  'radicalVerticalGap',
  'radicalDisplayStyleVerticalGap',
  'radicalRuleThickness',
  'radicalExtraAscender',
  'radicalKernBeforeDegree',
  'radicalKernAfterDegree',
] as const;

export type MathConstantName = (typeof MATH_CONSTANT_NAMES)[number];

export interface MathConstants extends Record<MathConstantName, number> {
  /** Percentages. */
  scriptPercentScaleDown: number;
  scriptScriptPercentScaleDown: number;
  delimitedSubFormulaMinHeight: number;
  displayOperatorMinHeight: number;
  radicalDegreeBottomRaisePercent: number;
}

export interface GlyphVariant {
  glyph: number;
  /** The variant's height (vertical) or width (horizontal). */
  advance: number;
}

export interface GlyphPart {
  glyph: number;
  startConnector: number;
  endConnector: number;
  fullAdvance: number;
  /** May be repeated any number of times, or left out. */
  extender: boolean;
}

export interface GlyphConstruction {
  variants: GlyphVariant[];
  /** Parts bottom to top (vertical) or left to right (horizontal), if the glyph can be assembled. */
  assembly?: { italicCorrection: number; parts: GlyphPart[] };
}

export interface MathTable {
  constants: MathConstants;
  italicCorrection(glyph: number): number | undefined;
  topAccentAttachment(glyph: number): number | undefined;
  isExtendedShape(glyph: number): boolean;
  minConnectorOverlap: number;
  vertical(glyph: number): GlyphConstruction | undefined;
  horizontal(glyph: number): GlyphConstruction | undefined;
}

/** Glyph to coverage index, from a Coverage table at `at`. */
function coverage(view: DataView, at: number): Map<number, number> {
  const found = new Map<number, number>();
  if (at === 0) return found;
  const format = view.getUint16(at);
  const count = view.getUint16(at + 2);
  if (format === 1) {
    for (let i = 0; i < count; i++) found.set(view.getUint16(at + 4 + i * 2), i);
  } else if (format === 2) {
    for (let i = 0; i < count; i++) {
      const record = at + 4 + i * 6;
      const start = view.getUint16(record);
      const end = view.getUint16(record + 2);
      const index = view.getUint16(record + 4);
      // A range covers at most every glyph id once.
      for (let glyph = start; glyph <= end && glyph - start < 0x10000; glyph++) {
        found.set(glyph, index + glyph - start);
      }
    }
  }
  return found;
}

/** A table of values per covered glyph: coverage offset, count, then MathValueRecords. */
function valuesByGlyph(view: DataView, at: number): Map<number, number> {
  const found = new Map<number, number>();
  if (at === 0) return found;
  const covered = coverage(view, at + view.getUint16(at));
  const count = view.getUint16(at + 2);
  for (const [glyph, index] of covered) {
    if (index < count) found.set(glyph, view.getInt16(at + 4 + index * 4));
  }
  return found;
}

function constantsAt(view: DataView, at: number): MathConstants {
  const constants = {
    scriptPercentScaleDown: view.getInt16(at),
    scriptScriptPercentScaleDown: view.getInt16(at + 2),
    delimitedSubFormulaMinHeight: view.getUint16(at + 4),
    displayOperatorMinHeight: view.getUint16(at + 6),
  } as MathConstants;
  MATH_CONSTANT_NAMES.forEach((name, i) => {
    constants[name] = view.getInt16(at + 8 + i * 4);
  });
  constants.radicalDegreeBottomRaisePercent = view.getInt16(
    at + 8 + MATH_CONSTANT_NAMES.length * 4,
  );
  return constants;
}

function construction(view: DataView, at: number): GlyphConstruction {
  const assemblyAt = view.getUint16(at);
  const count = view.getUint16(at + 2);
  const variants: GlyphVariant[] = [];
  for (let i = 0; i < count; i++) {
    variants.push({
      glyph: view.getUint16(at + 4 + i * 4),
      advance: view.getUint16(at + 6 + i * 4),
    });
  }
  if (assemblyAt === 0) return { variants };
  const a = at + assemblyAt;
  const parts: GlyphPart[] = [];
  const partCount = view.getUint16(a + 4);
  for (let i = 0; i < partCount; i++) {
    const p = a + 6 + i * 10;
    parts.push({
      glyph: view.getUint16(p),
      startConnector: view.getUint16(p + 2),
      endConnector: view.getUint16(p + 4),
      fullAdvance: view.getUint16(p + 6),
      extender: (view.getUint16(p + 8) & 1) === 1,
    });
  }
  return { variants, assembly: { italicCorrection: view.getInt16(a), parts } };
}

function constructions(
  view: DataView,
  at: number,
  coverageAt: number,
  count: number,
  offsetsAt: number,
): Map<number, GlyphConstruction> {
  const found = new Map<number, GlyphConstruction>();
  if (coverageAt === 0) return found;
  for (const [glyph, index] of coverage(view, at + coverageAt)) {
    if (index >= count) continue;
    const offset = view.getUint16(offsetsAt + index * 2);
    if (offset !== 0) found.set(glyph, construction(view, at + offset));
  }
  return found;
}

const cache = new WeakMap<Uint8Array, MathTable | null>();

/** The MATH table of the font file, or undefined when it has none or it cannot be read. */
export function readMathTable(data: Uint8Array): MathTable | undefined {
  const known = cache.get(data);
  if (known !== undefined) return known ?? undefined;
  let table: MathTable | null = null;
  try {
    table = parse(data) ?? null;
  } catch (error) {
    // A table that points past its end is no table.
    if (!(error instanceof RangeError)) throw error;
  }
  cache.set(data, table);
  return table ?? undefined;
}

function parse(data: Uint8Array): MathTable | undefined {
  const view = tableOf(data, 'MATH', 10);
  if (!view || view.getUint16(0) !== 1) return undefined;
  const constantsAtOffset = view.getUint16(4);
  const infoAt = view.getUint16(6);
  const variantsAt = view.getUint16(8);
  if (constantsAtOffset === 0) return undefined;
  const constants = constantsAt(view, constantsAtOffset);

  const at = (offset: number) => (offset === 0 ? 0 : infoAt + offset);
  const italics = infoAt ? valuesByGlyph(view, at(view.getUint16(infoAt))) : new Map();
  const accents = infoAt ? valuesByGlyph(view, at(view.getUint16(infoAt + 2))) : new Map();
  const extended = infoAt ? coverage(view, at(view.getUint16(infoAt + 4))) : new Map();

  let vertical = new Map<number, GlyphConstruction>();
  let horizontal = new Map<number, GlyphConstruction>();
  let minConnectorOverlap = 0;
  if (variantsAt !== 0) {
    const v = variantsAt;
    minConnectorOverlap = view.getUint16(v);
    const vertCount = view.getUint16(v + 6);
    const horizCount = view.getUint16(v + 8);
    vertical = constructions(view, v, view.getUint16(v + 2), vertCount, v + 10);
    horizontal = constructions(view, v, view.getUint16(v + 4), horizCount, v + 10 + vertCount * 2);
  }
  return {
    constants,
    italicCorrection: (glyph) => italics.get(glyph),
    topAccentAttachment: (glyph) => accents.get(glyph),
    isExtendedShape: (glyph) => extended.has(glyph),
    minConnectorOverlap,
    vertical: (glyph) => vertical.get(glyph),
    horizontal: (glyph) => horizontal.get(glyph),
  };
}

// Splits a line into runs of one direction, script, font and style.
import { type Direction, embeddingLevels } from './bidi';
import { TextError } from './error';
import {
  byPreference,
  extensionsOf,
  isAttached,
  isIgnorable,
  type Script,
  scriptOf,
  symbolScripts,
} from './script';

export interface Coverage {
  id: string;
  covers(code: number): boolean;
  /**
   * The scripts a font was added to the chain for, each with its place among that script's
   * fallbacks. A font without them was asked for by the style, and comes before all fallbacks.
   */
  serves?: ReadonlyMap<Script, number>;
}

export interface TextRun {
  /** UTF-16 offsets into the line. */
  start: number;
  end: number;
  level: number;
  /** Undefined if the line has only shared characters. */
  script: Script | undefined;
  fontId: string;
  /** The `style` of its characters, if the line was given with styles. */
  style?: number;
}

/** What a character of a line is to be set in. */
export interface Styled<T extends Coverage = Coverage> {
  /** Fallback chain, most preferred first. */
  fonts: readonly T[];
  /** Characters with different numbers are never shaped together. */
  style?: number;
  /** The character stands alone: nothing attaches to it, and it attaches to nothing (adr/0047). */
  alone?: boolean;
}

/**
 * A character with the marks and invisible characters that follow it, kept in one font if one has
 * them all. Invisible characters at the start of a line join the character after them.
 */
interface Unit {
  /** A unit that nothing joins. */
  alone?: boolean;
  start: number;
  /** Offset of the first visible character, which decides the unit's direction. */
  base: number;
  codes: number[];
}

const hex = (code: number) => `U+${code.toString(16).toUpperCase().padStart(4, '0')}`;

/** Adds a character to the last unit if it belongs there, and otherwise starts a unit. */
function append(
  units: Unit[],
  code: number,
  start: number,
  attached: boolean,
  alone = false,
): void {
  const last = units.at(-1);
  const invisible = last?.codes.every(isIgnorable);
  if (last && !alone && !last.alone && (attached || invisible || isIgnorable(code))) {
    if (invisible && !isIgnorable(code)) last.base = start;
    last.codes.push(code);
  } else {
    units.push({ start, base: start, codes: [code], ...(alone && { alone }) });
  }
}

function toUnits(text: string, isAlone: (at: number) => boolean): Unit[] {
  const units: Unit[] = [];
  let start = 0;
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (code >= 0xd800 && code <= 0xdfff) throw new TextError(`lone surrogate ${hex(code)}`);
    // Line breaks and tabs belong to line breaking (1.2).
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f) || code === 0x2028 || code === 0x2029) {
      throw new TextError(`control character ${hex(code)} in a line`);
    }
    append(units, code, start, isAttached(code), isAlone(start));
    start += char.length;
  }
  return units;
}

const covers = (font: Coverage, unit: Unit) =>
  unit.codes.every((code) => isIgnorable(code) || font.covers(code));

/** Splits a unit that no single font of its style has into its visible characters. */
function separate(unit: Unit, fonts: readonly Coverage[], level: number): Unit[] {
  if (fonts.some((font) => covers(font, unit))) return [unit];
  const parts: Unit[] = [];
  let start = unit.start;
  for (const code of unit.codes) {
    append(parts, code, start, false);
    start += code > 0xffff ? 2 : 1;
  }
  // A mark in its own run is placed after its base, which is wrong from right to left.
  if (parts.length > 1 && level % 2 === 1) {
    const codes = unit.codes.map(hex).join(' ');
    throw new TextError(`no single font has ${codes}, which right-to-left text needs`);
  }
  return parts;
}

/**
 * The script each unit is shaped as. A unit with characters of one script takes it. Shared ones
 * stay with the script before them, or at the start of a line take the first that follows. Where
 * Unicode lists the scripts that use one, it takes one of those: the one before, else the one
 * after, else a preferred one.
 */
function resolveScripts(units: readonly Unit[]): (Script | undefined)[] {
  const own = units.map((unit) => unit.codes.map(scriptOf).find((script) => script));
  // The next unit's own script, for each place.
  const following: (Script | undefined)[] = new Array(units.length);
  let next: Script | undefined;
  for (let i = units.length - 1; i >= 0; i--) {
    following[i] = next;
    next = own[i] ?? next;
  }
  let script: Script | undefined;
  return units.map((unit, i) => {
    const used = unit.codes.map(extensionsOf).find((list) => list);
    const after = following[i];
    let found = own[i] ?? script ?? after;
    if (!own[i] && used && !(found && used.includes(found))) {
      found = after && used.includes(after) ? after : byPreference(used)[0];
    }
    script = found;
    return found;
  });
}

/** Emoji presentation (U+FE0F) or a keycap (U+20E3) asks for the emoji font. */
const asEmoji = (unit: Unit): boolean =>
  unit.codes.some((code) => code === 0xfe0f || code === 0x20e3);

/**
 * The first font that has the unit: among those the style asks for; then among the fallbacks for
 * its script, in their order; then, for a shared character, among those for symbols or emoji; then
 * among the rest.
 */
function choose(
  fonts: readonly Coverage[],
  unit: Unit,
  script: Script | undefined,
): Coverage | undefined {
  const shared = !unit.codes.some(scriptOf);
  const symbols = symbolScripts(unit.codes.find((code) => !isIgnorable(code)) ?? 0);
  const coloured = asEmoji(unit);
  // A tier, and the place within it.
  const rank = ({ serves }: Coverage): [number, number] => {
    // An emoji font first for what asks to be shown as emoji (adr/0124).
    const emoji = coloured ? serves?.get('Zsye') : undefined;
    if (emoji !== undefined) return [-1, emoji];
    if (!serves) return [0, 0];
    const own = script === undefined ? undefined : serves.get(script);
    if (own !== undefined) return [1, own];
    for (const [i, symbol] of (shared ? symbols : []).entries()) {
      const place = serves.get(symbol);
      if (place !== undefined) return [2 + i, place];
    }
    return [4, 0];
  };
  let best: { font: Coverage; tier: number; place: number } | undefined;
  for (const font of fonts) {
    const [tier, place] = rank(font);
    const better = !best || tier < best.tier || (tier === best.tier && place < best.place);
    if (better && covers(font, unit)) best = { font, tier, place };
  }
  return best?.font;
}

/**
 * `fonts` is the fallback chain, most preferred first, or gives the chain and style at each offset.
 * A character takes the style of its base, so that its marks are shaped with it.
 */
export function itemize(
  text: string,
  fonts: readonly Coverage[] | ((offset: number) => Styled),
  direction: Direction = 'ltr',
): TextRun[] {
  const at = typeof fonts === 'function' ? fonts : () => ({ fonts }) as Styled;
  const units = toUnits(text, (offset) => at(offset).alone === true);
  const levels = embeddingLevels(text, direction);
  const all = units.flatMap((unit) => separate(unit, at(unit.base).fonts, levels[unit.base] ?? 0));
  const scripts = resolveScripts(all);

  const runs: TextRun[] = [];
  let previous: { font: Coverage; chain: readonly Coverage[] } | undefined;
  for (const [index, unit] of all.entries()) {
    const script = scripts[index];
    const own = unit.codes.some(scriptOf);
    const { fonts: chain, style } = at(unit.base);
    // Shared characters also stay in the font before them, if it has them and the chain is the same.
    const font =
      !own && !asEmoji(unit) && previous?.chain === chain && covers(previous.font, unit)
        ? previous.font
        : choose(chain, unit, script);
    if (!font) {
      const codes = unit.codes.filter((code) => !isIgnorable(code)).map(hex);
      throw new TextError(`no font covers ${codes.join(' ')}`);
    }
    previous = { font, chain };

    const level = levels[unit.base] ?? 0;
    const end = all[index + 1]?.start ?? text.length;
    const run = runs.at(-1);
    if (
      run &&
      run.level === level &&
      run.script === script &&
      run.fontId === font.id &&
      run.style === style
    ) {
      run.end = end;
    } else {
      const styled = style === undefined ? {} : { style };
      runs.push({ start: unit.start, end, level, script, fontId: font.id, ...styled });
    }
  }
  return runs;
}

// Splits a line into runs of one direction, script and font.
import { type Direction, embeddingLevels } from './bidi';
import { TextError } from './error';
import { isAttached, type Script, scriptOf } from './script';

export interface Coverage {
  id: string;
  covers(code: number): boolean;
}

export interface TextRun {
  /** UTF-16 offsets into the line. */
  start: number;
  end: number;
  level: number;
  /** Undefined if the line has only shared characters. */
  script: Script | undefined;
  fontId: string;
}

/** A character with the marks and joiners that follow it, kept in one font if one has them all. */
interface Unit {
  start: number;
  codes: number[];
}

function units(text: string): Unit[] {
  const result: Unit[] = [];
  let start = 0;
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    const hex = () => `U+${code.toString(16).toUpperCase().padStart(4, '0')}`;
    if (code >= 0xd800 && code <= 0xdfff) throw new TextError(`lone surrogate ${hex()}`);
    // Line breaks and tabs belong to line breaking (1.2).
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f) || code === 0x2028 || code === 0x2029) {
      throw new TextError(`control character ${hex()} in a line`);
    }
    const last = result.at(-1);
    if (last && isAttached(code)) last.codes.push(code);
    else result.push({ start, codes: [code] });
    start += char.length;
  }
  return result;
}

const covers = (font: Coverage, unit: Unit) => unit.codes.every((code) => font.covers(code));

/** Splits a unit that no single font has into its characters. */
function separate(unit: Unit, fonts: readonly Coverage[]): Unit[] {
  if (fonts.some((font) => covers(font, unit))) return [unit];
  let start = unit.start;
  return unit.codes.map((code) => {
    const single = { start, codes: [code] };
    start += code > 0xffff ? 2 : 1;
    return single;
  });
}

/** `fonts` is the fallback chain, most preferred first. */
export function itemize(
  text: string,
  fonts: readonly Coverage[],
  direction: Direction = 'ltr',
): TextRun[] {
  const all = units(text).flatMap((unit) => separate(unit, fonts));
  const levels = embeddingLevels(text, direction);
  const scripts = all.map((unit) => unit.codes.map(scriptOf).find((script) => script));
  // Shared characters join the script before them; at the start of a line, the one after.
  let script = scripts.find((found) => found);

  const runs: TextRun[] = [];
  let previous: Coverage | undefined;
  for (const [index, unit] of all.entries()) {
    const own = scripts[index];
    script = own ?? script;
    // Shared characters also stay in the font before them, if it has them.
    const font =
      !own && previous && covers(previous, unit)
        ? previous
        : fonts.find((candidate) => covers(candidate, unit));
    if (!font) {
      const codes = unit.codes.map((code) => `U+${code.toString(16).toUpperCase()}`);
      throw new TextError(`no font covers ${codes.join(' ')}`);
    }
    previous = font;

    const level = levels[unit.start] ?? 0;
    const end = all[index + 1]?.start ?? text.length;
    const run = runs.at(-1);
    if (run && run.level === level && run.script === script && run.fontId === font.id) {
      run.end = end;
    } else {
      runs.push({ start: unit.start, end, level, script, fontId: font.id });
    }
  }
  return runs;
}

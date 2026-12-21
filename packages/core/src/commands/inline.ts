// Commands on the styled text of a block. Each is pure: it returns a new template and leaves its
// input as it was.
import type { Block, Format, JsonValue, Marks, Run, TemplateDocument } from '../model/types';
import type { Trail } from '../model/walk';
import { mergeTextRuns } from '../serialize/canonical';
import { checkValue } from './check';
import { CommandError } from './error';
import { findBlock, getAt, survey, updateAt } from './locate';
import { splitRuns } from './text';

/** One list of runs: a paragraph's or heading's text, a caption, or a part of a table column. */
export type TextTarget =
  | { block: string; part?: 'runs' | 'caption' }
  | { block: string; part: 'header' | 'cell' | 'footer'; column: number };

export type Text = { trail: Trail; runs: Run[] };

export function findText(template: TemplateDocument, target: TextTarget): Text {
  const { trail } = findBlock(survey(template), target.block);
  const block = getAt(template, trail) as Block;
  const invalid = () => new CommandError('command.invalid_position', { target });
  const at = (keys: Trail): Text => ({
    trail: [...trail, ...keys],
    runs: (getAt(block, keys) as Run[] | undefined) ?? [],
  });

  switch (target.part ?? 'runs') {
    case 'runs':
      if (block.t !== 'paragraph' && block.t !== 'heading') throw invalid();
      return at(['runs']);
    case 'caption':
      if (!block.caption) throw invalid();
      return at(['caption', 'runs']);
    case 'header':
    case 'cell':
    case 'footer': {
      const { part, column } = target as Extract<TextTarget, { column: number }>;
      if (block.t !== 'table') throw invalid();
      const found = (block as Extract<Block, { t: 'table' }>).columns[column];
      // Cell content replaces the path, so starting it would hide the bound data.
      if (!found || (part === 'cell' && found.path !== undefined && !found.cell)) throw invalid();
      return at(['columns', column, part]);
    }
    default:
      throw invalid();
  }
}

export const replaceRuns = (template: TemplateDocument, text: Text, runs: Run[]) =>
  updateAt(
    template,
    text.trail,
    () => mergeTextRuns(runs as unknown as JsonValue[]) as unknown as Run[],
  );

/** `null` removes a mark. */
export type MarksPatch = { [K in keyof Marks]?: Marks[K] | null };

export type SetRunMarksArgs = { target: TextTarget; from: number; to: number; marks: MarksPatch };

function patchRun(run: Run, patch: [string, unknown][]): Run {
  if (run.r !== 'text' && run.r !== 'field' && run.r !== 'ruby') return run;
  const marks: Record<string, unknown> = { ...run.marks };
  for (const [key, value] of patch) {
    if (value === null) delete marks[key];
    else marks[key] = value;
  }
  const { marks: _, ...rest } = run;
  return Object.keys(marks).length > 0 ? { ...rest, marks: marks as Marks } : rest;
}

/** Sets or removes marks on the text and fields between two offsets. */
export function setRunMarks(template: TemplateDocument, args: SetRunMarksArgs): TemplateDocument {
  const { target, from, to } = args;
  const patch = Object.entries(args.marks).filter(([, value]) => value !== undefined);
  checkValue('Marks', Object.fromEntries(patch.filter(([, value]) => value !== null)));

  const text = findText(template, target);
  if (from > to) throw new CommandError('command.invalid_range', { from, to });
  const [head, tail] = splitRuns(text.runs, to);
  const [before, middle] = splitRuns(head, from);
  if (from === to || patch.length === 0) return template;

  const changed = middle.map((run) => patchRun(run, patch));
  return replaceRuns(template, text, [...before, ...changed, ...tail]);
}

export type InsertFieldArgs = {
  target: TextTarget;
  at: number;
  path: string;
  format?: Format;
  marks?: Marks;
};

/** Inserts a data field at an offset. */
export function insertField(template: TemplateDocument, args: InsertFieldArgs): TemplateDocument {
  const { target, at, path, format, marks } = args;
  const field: Run = {
    r: 'field',
    path,
    ...(format !== undefined && { format }),
    ...(marks !== undefined && { marks }),
  };
  checkValue('Run', field);

  const text = findText(template, target);
  const [before, after] = splitRuns(text.runs, at);
  return replaceRuns(template, text, [...before, field, ...after]);
}

export type SetRubyArgs = { target: TextTarget; from: number; to: number; text: string | null };

/**
 * Ruby (adr/0226): puts `text` over the plain text between two offsets, which becomes one ruby
 * run in the first run's marks. On a range that is one ruby run, changes its text, or with `null`
 * turns it back into plain text.
 */
export function setRuby(template: TemplateDocument, args: SetRubyArgs): TemplateDocument {
  const { target, from, to, text: over } = args;
  const invalid = () => new CommandError('command.invalid_value', { from, to, text: over });
  if (from >= to || (over !== null && (typeof over !== 'string' || over === ''))) throw invalid();
  const text = findText(template, target);
  const [head, tail] = splitRuns(text.runs, to);
  const [before, middle] = splitRuns(head, from);
  const [only] = middle;
  if (middle.length === 1 && only?.r === 'ruby') {
    const { r: _, base, text: __, ...rest } = only;
    const next: Run = over === null ? { r: 'text', text: base, ...rest } : { ...only, text: over };
    return replaceRuns(template, text, [...before, next, ...tail]);
  }
  if (over === null || !middle.every((run) => run.r === 'text')) throw invalid();
  const runs = middle as Extract<Run, { r: 'text' }>[];
  const base = runs.map((run) => run.text).join('');
  const marks = runs[0]?.marks;
  const ruby: Run = { r: 'ruby', base, text: over, ...(marks && { marks }) };
  return replaceRuns(template, text, [...before, ruby, ...tail]);
}

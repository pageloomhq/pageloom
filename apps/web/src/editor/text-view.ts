// How the designer shows a paragraph's runs while editing (docs/specs/rich-text-editor.md, section 3),
// shared by the engine worker and the editor. A field shows as `{{path}}` and moves as one unit; so do
// pictures, formulas and line breaks. Offsets in the shown text ("display offsets") map to the model's
// offsets (UTF-16, a run that is not text counting as one) and back.
import type { Block, Marks, Run, TemplateDocument } from '@pageloom/core';

/** The colour behind a field, so it reads as a chip. */
export const FIELD_HIGHLIGHT = '#e0e7ff';

export const fieldLabel = (path: string) => `{{${path}}}`;

/** What a page number, page count or running title shows while its header or footer is edited. */
export function pageAtomLabel(run: Run): string | null {
  if (run.r === 'pageNumber') return '{{page}}';
  if (run.r === 'pageCount') return '{{pages}}';
  if (run.r === 'runningTitle') return '{{title}}';
  return null;
}

export interface Segment {
  /** Index of the run. */
  run: number;
  atomic: boolean;
  model: number;
  modelLength: number;
  display: number;
  displayLength: number;
}

/** What each run shows, or null if a run shows something the editor can't place yet. */
export function segments(runs: readonly Run[]): Segment[] | null {
  const out: Segment[] = [];
  let model = 0;
  let display = 0;
  for (const [index, run] of runs.entries()) {
    let length: number;
    if (run.r === 'text') length = run.text.length;
    else if (run.r === 'field') length = fieldLabel(run.path).length;
    else if (run.r === 'now') length = fieldLabel('now').length;
    else if (pageAtomLabel(run)) length = (pageAtomLabel(run) as string).length;
    else if (run.r === 'break' || run.r === 'formula' || run.r === 'image') length = 1;
    // Ruby shows as laid out, its base's characters moving as one (adr/0226).
    else if (run.r === 'ruby') length = run.base.length;
    else return null;
    const modelLength = run.r === 'text' ? run.text.length : 1;
    out.push({
      run: index,
      atomic: run.r !== 'text',
      model,
      modelLength,
      display,
      displayLength: length,
    });
    model += modelLength;
    display += length;
  }
  return out;
}

export const displayLength = (segs: readonly Segment[]) => {
  const last = segs.at(-1);
  return last ? last.display + last.displayLength : 0;
};

export const modelLength = (segs: readonly Segment[]) => {
  const last = segs.at(-1);
  return last ? last.model + last.modelLength : 0;
};

export function toDisplay(segs: readonly Segment[], offset: number): number {
  for (const seg of segs) {
    if (offset < seg.model + seg.modelLength || (offset === seg.model && seg.atomic)) {
      return seg.atomic ? seg.display : seg.display + (offset - seg.model);
    }
  }
  return displayLength(segs);
}

/** A display offset inside a field goes to its nearer edge. */
export function toModel(segs: readonly Segment[], offset: number): number {
  for (const seg of segs) {
    if (offset >= seg.display + seg.displayLength) continue;
    if (!seg.atomic) return seg.model + Math.max(0, offset - seg.display);
    const after = offset - seg.display > seg.displayLength / 2;
    return seg.model + (after ? 1 : 0);
  }
  return modelLength(segs);
}

/** The text the editor shows for the runs. */
export function shownText(runs: readonly Run[]): string {
  return runs
    .map((run) => {
      if (run.r === 'text') return run.text;
      if (run.r === 'field') return fieldLabel(run.path);
      if (run.r === 'now') return fieldLabel('now');
      const atom = pageAtomLabel(run);
      if (atom) return atom;
      if (run.r === 'break') return '\n';
      if (run.r === 'ruby') return run.base;
      return '\uFFFC';
    })
    .join('');
}

const asChip = (label: string, marks: Marks | undefined): Run => ({
  r: 'text',
  text: label,
  marks: { ...marks, highlight: marks?.highlight ?? FIELD_HIGHLIGHT },
});

/** How many spaces the text ends with: the engine sets none of them, but the caret stands after them. */
export const trailingSpaces = (text: string) => text.length - text.replace(/ +$/, '').length;

/** Block types whose text the editor edits. */
export const TEXT_TYPES = new Set(['paragraph', 'heading']);

/**
 * The template as the designer lays it out: fields in text the person edits show as chips. Text inside a
 * repeat is shown with the sample data instead, as every copy differs.
 */
export function editView(
  template: TemplateDocument,
  /** Headers and footers are being edited: page numbers and running titles show as chips. */
  running = false,
): {
  template: TemplateDocument;
  editable: Set<string>;
  /** The length of each editable block's shown text, without the spaces it ends with. */
  lengths: Map<string, number>;
  /** The spaces each editable block's text ends with, where it ends with any. */
  trailing: Map<string, number>;
} {
  const editable = new Set<string>();
  const lengths = new Map<string, number>();
  const trailing = new Map<string, number>();
  const visit = (value: unknown, inRepeat: boolean): unknown => {
    if (Array.isArray(value)) return value.map((item) => visit(item, inRepeat));
    if (!value || typeof value !== 'object') return value;
    const object = value as Record<string, unknown>;
    if (typeof object.t === 'string' && typeof object.id === 'string') {
      const block = object as Block;
      if (!inRepeat && TEXT_TYPES.has(block.t)) {
        const runs = (block as { runs: Run[] }).runs;
        const segs = segments(runs);
        // Outside header and footer editing, page numbers are shown as on each page, not edited.
        const hasAtoms = runs.some((run) => pageAtomLabel(run) !== null);
        if (segs && (running || !hasAtoms)) {
          editable.add(block.id);
          const spaces = trailingSpaces(shownText(runs));
          const length = displayLength(segs) - spaces;
          lengths.set(block.id, length);
          if (spaces > 0) trailing.set(block.id, spaces);
          // An empty paragraph, or one of spaces only, takes no room in output; here it keeps one line so the caret has a
          // place (a zero-width space, after the shown text, so offsets are unchanged).
          if (length === 0) {
            const first = runs[0];
            const marks = first?.r === 'text' ? first.marks : undefined;
            return { ...block, runs: [{ r: 'text', text: '\u200b', ...(marks && { marks }) }] };
          }
          return {
            ...block,
            runs: runs.map((run) =>
              run.r === 'field'
                ? asChip(fieldLabel(run.path), run.marks)
                : run.r === 'now'
                  ? asChip(fieldLabel('now'), undefined)
                  : pageAtomLabel(run)
                    ? asChip(pageAtomLabel(run) as string, undefined)
                    : run,
            ),
          };
        }
      }
      const repeat = inRepeat || block.t === 'repeat';
      return Object.fromEntries(Object.entries(object).map(([k, v]) => [k, visit(v, repeat)]));
    }
    return Object.fromEntries(Object.entries(object).map(([k, v]) => [k, visit(v, inRepeat)]));
  };
  return {
    template: {
      ...template,
      sections: visit(template.sections, false) as TemplateDocument['sections'],
    },
    editable,
    lengths,
    trailing,
  };
}

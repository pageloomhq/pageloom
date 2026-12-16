// Takes footnotes out of the body (adr/0128): each footnote run becomes its number, a reference to a
// note paragraph that is added after the section's body; the paginator sets those paragraphs at the
// foot of the page where their number stands.
import type { Block, FootnoteSettings, Marks, Run } from '@pageloom/core';
import { renderError } from '../render/error';
import type { HeldBy } from './expand';
import { formatNumber } from './number-format';

/** The size of a note's text where the template has no `footnote` style. */
export const NOTE_SIZE = 9;

const SYMBOLS = ['*', '†', '‡', '§'];

/** A note's number as its section asks for it, counted from 1. */
export function noteLabel(count: number, format: FootnoteSettings['format'] = '1'): string {
  if (format === '*') {
    const symbol = SYMBOLS[(count - 1) % SYMBOLS.length] as string;
    return symbol.repeat(Math.floor((count - 1) / SYMBOLS.length) + 1);
  }
  return formatNumber(count, format);
}

export interface Note {
  /** The block whose text holds the number. */
  call: string;
  /** Where the note stands among the notes of its section, and in the document, from 1. */
  inSection: number;
  inDocument: number;
  format: FootnoteSettings['format'];
  numbering: NonNullable<FootnoteSettings['numbering']>;
  /** What it shows: set from the count, and for `page` numbering from the pages (adr/0128). */
  label: string;
}

export interface Taken {
  body: Block[];
  /** The note paragraphs, in order. */
  notes: Block[];
}

const hasRuns = (block: Block): block is Block & { runs: Run[] } =>
  Array.isArray((block as { runs?: unknown }).runs);

/**
 * The body with its footnotes taken out, and their paragraphs. `found` gets each note, by its ID;
 * `counted` is how many notes the document had before this section.
 */
export function takeFootnotes(
  blocks: readonly Block[],
  heldBy: HeldBy,
  settings: FootnoteSettings | undefined,
  { found, counted, styled }: { found: Map<string, Note>; counted: number; styled: boolean },
): Taken {
  const numbering = settings?.numbering ?? 'section';
  const format = settings?.format;
  const notes: Block[] = [];
  let inSection = 0;
  const sized = (runs: readonly Run[]): Run[] =>
    styled
      ? [...runs]
      : runs.map((run) => {
          if (run.r !== 'text' && run.r !== 'field') return run;
          const marks: Marks = { ...run.marks, size: run.marks?.size ?? NOTE_SIZE };
          return { ...run, marks };
        });
  const walkRuns = (block: Block, runs: readonly Run[]): Run[] => {
    let own = 0;
    return runs.map((run): Run => {
      if (run.r !== 'footnote') return run;
      inSection += 1;
      own += 1;
      const id = `${block.id}.note${own}`;
      const inDocument = counted + notes.length + 1;
      const count = numbering === 'document' ? inDocument : inSection;
      found.set(id, {
        call: block.id,
        inSection,
        inDocument,
        format,
        numbering,
        label: noteLabel(count, format),
      });
      for (const inner of run.runs) {
        if (inner.r === 'footnote') {
          throw renderError('render.unsupported', id, 'A footnote inside another footnote.');
        }
      }
      // The marker is a reference to the note itself, so that its number changes with the call's.
      notes.push({
        id,
        t: 'paragraph',
        ...(styled && { style: 'footnote' }),
        orphans: 2,
        widows: 2,
        runs: [
          { r: 'ref', target: id, show: 'title' },
          { r: 'text', text: ' ', ...(!styled && { marks: { size: NOTE_SIZE } }) },
          ...sized(run.runs),
        ],
      } as Block);
      return { r: 'ref', target: id, show: 'number' };
    });
  };
  const walk = (list: readonly Block[]): Block[] =>
    list.map((block): Block => {
      const held = heldBy(block);
      const own = held ? (held.with(held.blocks.map((child) => walk([child]))) as Block) : block;
      if (!hasRuns(own) || !own.runs.some((run) => run.r === 'footnote')) return own;
      return { ...own, runs: walkRuns(own, own.runs) } as Block;
    });
  return { body: walk(blocks), notes };
}

/**
 * For `page` numbering, each note's number counted on its page, from where the last pass put the
 * notes. Returns whether any changed.
 */
export function numberByPage(
  notes: Map<string, Note>,
  pageOf: ReadonlyMap<string, number>,
): boolean {
  const onPage = new Map<number, number>();
  let changed = false;
  for (const [id, note] of notes) {
    if (note.numbering !== 'page') continue;
    const page = pageOf.get(id) ?? 0;
    const count = (onPage.get(page) ?? 0) + 1;
    onPage.set(page, count);
    const label = noteLabel(count, note.format);
    if (label !== note.label) {
      note.label = label;
      changed = true;
    }
  }
  return changed;
}

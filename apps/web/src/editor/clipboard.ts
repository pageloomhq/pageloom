// Rich copy and paste (docs/specs/rich-text-editor.md, section 7; milestone E4; adr/0154). Copy writes
// plain text, HTML and our own JSON. Paste takes, in order: our JSON, a picture file (through the
// assets pipeline), a grid of cells into the table at the caret, HTML through the native HTML
// converter (loaded on first use), then plain text, read as Markdown when it looks like Markdown and
// as a table when it is tab-separated. Pasted text keeps its structure and emphasis and takes the
// document's fonts, sizes and spacing.
import {
  type Block,
  insertBlock,
  insertTableRow,
  joinBlocks,
  type Marks,
  newTable,
  type Run,
  removeBlock,
  setTextStyle,
  splitBlock,
  splitRuns,
  TEXT_STYLES,
  type TemplateDocument,
  type TextStyleName,
  tableCells,
  updateBlock,
} from '@pageloom/core';
import { newId } from './catalog';
import { insertPicture } from './images';
import { askLinkPaste, pastedLink, pasteLinkText, pictureSourcesOf } from './link-paste';
import { LINK_LOOK } from './popups';
import { type Pos, useEditor } from './store';
import { cellAt, cellRange, cellTextBlocks, insertBlockAtCaret, tableOf } from './tables';
import { shownText } from './text-view';
import { blockOf, collapsed, ordered, runsOf, selectedText, textIndex, typeText } from './typing';

export const PAGELOOM_TYPE = 'application/x-pageloom+json';
/** Our JSON also rides in the HTML, for browsers that drop custom clipboard types. */
const MARKER = 'data-pageloom-fragment';

/** Blocks copied from a template. */
export interface Fragment {
  pageloom: 1;
  blocks: Block[];
}

type TextBlock = Extract<Block, { t: 'paragraph' | 'heading' }>;
const isText = (block: Block): block is TextBlock =>
  block.t === 'paragraph' || block.t === 'heading';

const runLength = (runs: readonly Run[]) =>
  runs.reduce((n, run) => n + (run.r === 'text' ? run.text.length : 1), 0);

const slice = (runs: readonly Run[], from: number, to: number) => {
  const [head] = splitRuns(runs, to);
  return splitRuns(head, from)[1];
};

/** What the selection holds, as blocks: whole blocks in it, and the selected part of those at its ends. */
export function selectionFragment(): Fragment | null {
  const { template, text } = useEditor.getState();
  if (!template || !text || collapsed(text)) return null;
  const range = cellRange(template, text);
  if (range) {
    const table = tableOf(template, range.table);
    if (!table) return null;
    // The selected cells as a table of their own.
    const rows = (table.rows ?? [])
      .slice(range.from.row, range.to.row + 1)
      .map((row) => row.slice(range.from.col, range.to.col + 1));
    const columns = table.columns.slice(range.from.col, range.to.col + 1);
    const { cells } = tableCells({ ...table, rows, columns });
    // Merges cut by the edges of the range are made to fit it.
    const fitted = rows.map((row) => [...row]);
    for (const cell of cells) {
      const own = fitted[cell.row]?.[cell.col];
      if (!own) continue;
      const rowspan = Math.min(cell.rows, rows.length - cell.row);
      const colspan = Math.min(cell.cols, columns.length - cell.col);
      const { rowspan: _r, colspan: _c, ...rest } = own;
      (fitted[cell.row] as unknown[])[cell.col] = {
        ...rest,
        ...(rowspan > 1 && { rowspan }),
        ...(colspan > 1 && { colspan }),
      };
    }
    return { pageloom: 1, blocks: [{ ...table, columns, rows: fitted, headerRows: 0 }] };
  }
  const [from, to] = ordered(text);
  const order = textIndex().blocks;
  const first = order.indexOf(from.block);
  const last = order.indexOf(to.block);
  const ids = first < 0 || last < 0 ? [from.block] : order.slice(first, last + 1);
  const blocks = ids.flatMap((id): Block[] => {
    const block = blockOf(template, id);
    if (!block || !isText(block)) return [];
    const runs = block.runs;
    const start = id === from.block ? from.offset : 0;
    const end = id === to.block ? to.offset : runLength(runs);
    return [{ ...block, runs: slice(runs, start, end) }];
  });
  return blocks.length > 0 ? { pageloom: 1, blocks } : null;
}

const escapeHtml = (value: string) =>
  value.replace(
    /[&<>"]/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c,
  );

/** Runs as HTML with their emphasis and links. */
function runsHtml(runs: readonly Run[]): string {
  return runs
    .map((run) => {
      if (run.r === 'break') return '<br>';
      if (run.r !== 'text' && run.r !== 'field') return '';
      let out = escapeHtml(run.r === 'text' ? run.text : `{{${run.path}}}`);
      const marks: Marks = run.marks ?? {};
      if (marks.bold) out = `<b>${out}</b>`;
      if (marks.italic) out = `<i>${out}</i>`;
      if (marks.underline) out = `<u>${out}</u>`;
      if (marks.strike) out = `<s>${out}</s>`;
      if (marks.script === 'super') out = `<sup>${out}</sup>`;
      if (marks.script === 'sub') out = `<sub>${out}</sub>`;
      if (marks.link) out = `<a href="${escapeHtml(marks.link)}">${out}</a>`;
      return out;
    })
    .join('');
}

/** A fragment as plain HTML for other programs, with our JSON in an attribute for our own paste. */
export function fragmentHtml(fragment: Fragment): string {
  const parts: string[] = [];
  let list: string | null = null;
  const close = () => {
    if (list) parts.push(`</${list}>`);
    list = null;
  };
  const blockHtml = (block: Block): string => {
    if (block.t === 'heading') return `<h${block.level}>${runsHtml(block.runs)}</h${block.level}>`;
    if (block.t === 'paragraph') return `<p>${runsHtml(block.runs)}</p>`;
    if (block.t === 'table') {
      const rows = (block.rows ?? []).map(
        (row) =>
          `<tr>${row
            .map((cell) => {
              if (!cell) return '';
              const span = `${cell.colspan ? ` colspan="${cell.colspan}"` : ''}${cell.rowspan ? ` rowspan="${cell.rowspan}"` : ''}`;
              return `<td${span}>${cell.blocks.map(blockHtml).join('')}</td>`;
            })
            .join('')}</tr>`,
      );
      return `<table>${rows.join('')}</table>`;
    }
    return '';
  };
  for (const block of fragment.blocks) {
    const kind = isText(block) ? block.paragraph?.list?.kind : undefined;
    const tag = kind === 'number' ? 'ol' : kind ? 'ul' : null;
    if (tag !== list) {
      close();
      if (tag) parts.push(`<${tag}>`);
      list = tag;
    }
    parts.push(tag && isText(block) ? `<li>${runsHtml(block.runs)}</li>` : blockHtml(block));
  }
  close();
  const json = btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(fragment))));
  return `<div ${MARKER}="${json}">${parts.join('')}</div>`;
}

/** Our JSON from the clipboard: its own type, or the attribute in its HTML. */
export function readFragment(data: Pick<DataTransfer, 'getData'>): Fragment | null {
  const parse = (json: string) => {
    try {
      const value = JSON.parse(json) as Fragment;
      return value?.pageloom === 1 && Array.isArray(value.blocks) ? value : null;
    } catch {
      return null;
    }
  };
  const own = data.getData(PAGELOOM_TYPE);
  if (own) return parse(own);
  const html = data.getData('text/html');
  const at = html.indexOf(`${MARKER}="`);
  if (at < 0) return null;
  const start = at + MARKER.length + 2;
  const end = html.indexOf('"', start);
  if (end < 0) return null;
  try {
    const bytes = Uint8Array.from(atob(html.slice(start, end)), (c) => c.charCodeAt(0));
    return parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
}

/** Every block in the blocks gets a new ID, `${prefix}-${n}`; links between them are not kept. */
export function renumber(blocks: readonly Block[], prefix: string): Block[] {
  let n = 0;
  const visit = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(visit);
    if (!value || typeof value !== 'object') return value;
    const object = value as Record<string, unknown>;
    const out = Object.fromEntries(Object.entries(object).map(([k, v]) => [k, visit(v)]));
    if (typeof object.t === 'string' && typeof object.id === 'string') out.id = `${prefix}-${n++}`;
    return out;
  };
  return blocks.map((block) => visit(block) as Block);
}

/** The emphasis a pasted run keeps: not its font, size or spacing, which the document decides. */
const KEPT: readonly (keyof Marks)[] = [
  'bold',
  'italic',
  'underline',
  'strike',
  'script',
  'color',
  'highlight',
  'link',
];

function keptMarks(marks: Marks | undefined): Marks | undefined {
  if (!marks) return undefined;
  const out: Record<string, unknown> = {};
  for (const key of KEPT) if (marks[key] !== undefined) out[key] = marks[key];
  // Plain black is the default; a link takes the studio's link look.
  if (typeof out.color === 'string' && /^#0{6}$/i.test(out.color)) delete out.color;
  if (out.link) Object.assign(out, LINK_LOOK);
  if (out.bold === false) delete out.bold;
  if (out.italic === false) delete out.italic;
  return Object.keys(out).length > 0 ? (out as Marks) : undefined;
}

function cleanRuns(runs: readonly Run[]): Run[] {
  return runs.flatMap((run): Run[] => {
    if (run.r === 'text') {
      const marks = keptMarks(run.marks);
      return run.text ? [{ r: 'text', text: run.text, ...(marks && { marks }) }] : [];
    }
    if (run.r === 'break') return [run];
    return [];
  });
}

/**
 * Blocks from the HTML converter as the document takes them: headings keep their level (and get the
 * matching menu style), lists their kind and level, paragraphs their alignment, tables their cells;
 * named styles, spacing, borders and fonts from the source are left out.
 */
export function cleanConverted(blocks: readonly Block[]): Block[] {
  return blocks.flatMap((block): Block[] => {
    if (isText(block)) {
      const { style: _s, paragraph, ...rest } = block;
      const kept: Record<string, unknown> = {};
      if (paragraph?.list) kept.list = { kind: paragraph.list.kind, level: paragraph.list.level };
      if (paragraph?.align) kept.align = paragraph.align;
      return [
        {
          ...rest,
          runs: cleanRuns(block.runs),
          ...(Object.keys(kept).length > 0 && { paragraph: kept }),
        } as Block,
      ];
    }
    if (block.t === 'table' && block.rows) {
      return [
        {
          id: block.id,
          t: 'table',
          columns: block.columns.map(() => ({})),
          rows: block.rows.map((row) =>
            row.map((cell) =>
              cell
                ? {
                    blocks: cleanConverted(cell.blocks),
                    ...(cell.colspan && { colspan: cell.colspan }),
                    ...(cell.rowspan && { rowspan: cell.rowspan }),
                  }
                : null,
            ),
          ),
          headerRows: Math.min(3, block.headerRows ?? 0),
        } as Block,
      ];
    }
    // Pictures and other blocks from a web page need the assets pipeline: not taken yet.
    return [];
  });
}

/** Tab-separated lines with at least two cells, as spreadsheets copy them; otherwise null. */
export function tsvGrid(text: string): string[][] | null {
  const lines = text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n');
  if (!lines.some((line) => line.includes('\t'))) return null;
  const rows = lines.map((line) => line.split('\t'));
  const width = Math.max(...rows.map((row) => row.length));
  return width >= 2 ? rows.map((row) => [...row, ...Array(width - row.length).fill('')]) : null;
}

const MARKDOWN_LINE = /^(#{1,6} |\s*[-*+] |\s*\d+[.)] |\s*- \[[ xX]\] |> )/;

/** Text whose lines start as Markdown does (headings, lists, quotes), or with Markdown emphasis. */
export function looksLikeMarkdown(text: string): boolean {
  const lines = text.split(/\r?\n/).filter((line) => line.trim());
  if (lines.length === 0) return false;
  const marked = lines.filter((line) => MARKDOWN_LINE.test(line)).length;
  return (
    marked >= Math.max(1, lines.length / 3) ||
    /\*\*[^*\n]+\*\*|\[[^\]\n]+\]\(https?:[^)\s]+\)/.test(text)
  );
}

/** Inline Markdown: bold, italic, code (kept as text) and links. */
export function markdownRuns(text: string): Run[] {
  const runs: Run[] = [];
  const pattern =
    /\*\*([^*]+)\*\*|__([^_]+)__|\*([^*]+)\*|_([^_]+)_|`([^`]+)`|\[([^\]]+)\]\((https?:[^)\s]+)\)/g;
  let at = 0;
  for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
    if (match.index > at) runs.push({ r: 'text', text: text.slice(at, match.index) });
    const [, bold1, bold2, italic1, italic2, code, label, url] = match;
    if (bold1 ?? bold2)
      runs.push({ r: 'text', text: (bold1 ?? bold2) as string, marks: { bold: true } });
    else if (italic1 ?? italic2)
      runs.push({ r: 'text', text: (italic1 ?? italic2) as string, marks: { italic: true } });
    else if (code) runs.push({ r: 'text', text: code });
    else if (label && url)
      runs.push({ r: 'text', text: label, marks: { link: url, ...LINK_LOOK } });
    at = match.index + match[0].length;
  }
  if (at < text.length) runs.push({ r: 'text', text: text.slice(at) });
  return runs;
}

/** Markdown as blocks: headings, nested lists (two spaces a level), checklists, quotes and paragraphs. */
export function markdownBlocks(text: string): Block[] {
  const blocks: Block[] = [];
  let n = 0;
  const id = () => `md-${n++}`;
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    if (!raw.trim()) continue;
    const indent = raw.length - raw.trimStart().length;
    const level = Math.min(5, Math.floor(indent / 2));
    const line = raw.trimStart();
    const heading = /^(#{1,6}) (.*)$/.exec(line);
    const check = /^[-*+] \[([ xX])\] (.*)$/.exec(line);
    const bullet = /^[-*+] (.*)$/.exec(line);
    const number = /^\d+[.)] (.*)$/.exec(line);
    const quote = /^> ?(.*)$/.exec(line);
    if (heading) {
      const depth = (heading[1] as string).length;
      blocks.push({
        id: id(),
        t: 'heading',
        level: depth as 1 | 2 | 3 | 4 | 5 | 6,
        runs: markdownRuns(heading[2] as string),
      });
    } else if (check) {
      blocks.push({
        id: id(),
        t: 'paragraph',
        runs: markdownRuns(check[2] as string),
        paragraph: { list: { kind: 'check', level } },
      });
    } else if (bullet || number) {
      blocks.push({
        id: id(),
        t: 'paragraph',
        runs: markdownRuns(((bullet ?? number) as RegExpExecArray)[1] as string),
        paragraph: { list: { kind: bullet ? 'bullet' : 'number', level } },
      });
    } else if (quote) {
      blocks.push({
        id: id(),
        t: 'paragraph',
        style: 'Quote',
        runs: markdownRuns(quote[1] as string),
      });
    } else {
      blocks.push({ id: id(), t: 'paragraph', runs: markdownRuns(line) });
    }
  }
  return blocks;
}

/**
 * Puts blocks at the caret, as one undo step. Text at the ends joins the paragraph the caret is in:
 * the first block's text goes on at the caret, and the text after the caret follows the last.
 */
export function pasteBlocks(pasted: readonly Block[]): boolean {
  const { template, text } = useEditor.getState();
  if (!template || !text || pasted.length === 0) return false;
  const prefix = newId(template);
  const blocks = renumber(pasted, prefix);
  const tailId = `${prefix}-tail`;
  let caret: Pos = text.focus;
  const styled: Record<string, string[]> = {};
  const change = (t0: TemplateDocument): TemplateDocument => {
    const at = text.focus;
    let t = splitBlock(t0, { id: at.block, at: at.offset, newId: tailId });
    const [first, ...rest] = blocks;
    let last = at.block;
    let lastLength = at.offset;
    // The first block's text runs on from the caret's text, whatever its kind; into an empty
    // paragraph, only plain text does, and a heading, list item or quote takes the paragraph's place.
    const headRuns = runsOf(t, at.block) ?? [];
    const plain = first?.t === 'paragraph' && !first.style && !first.paragraph?.list;
    const inline = first && isText(first) && (headRuns.length > 0 || plain);
    const others = inline ? rest : blocks;
    if (inline && first && isText(first)) {
      t = updateBlock(t, { id: at.block, set: { runs: [...headRuns, ...first.runs] } });
      lastLength = runLength(headRuns) + runLength(first.runs);
    }
    for (const block of others) {
      t = insertBlock(t, { block, at: { after: last } });
      last = block.id;
      lastLength = isText(block) ? runLength(block.runs) : 0;
      // Headings and menu styles (such as Quote) are set through the style menu's command, which
      // adds the style to a template that lacks it.
      const style =
        block.t === 'heading'
          ? `Heading ${block.level ?? 1}`
          : isText(block) && TEXT_STYLES.includes(block.style as never)
            ? (block.style as string)
            : undefined;
      if (style) styled[style] = [...(styled[style] ?? []), block.id];
    }
    for (const [style, ids] of Object.entries(styled)) {
      t = setTextStyle(t, { ids, style: style as TextStyleName });
    }
    const lastBlock = blockOf(t, last);
    if (lastBlock && isText(lastBlock)) {
      t = joinBlocks(t, { first: last, second: tailId });
      caret = { block: last, offset: lastLength };
    } else {
      // After a table or another block, the text after the caret stays a paragraph of its own.
      caret = { block: tailId, offset: 0 };
    }
    // An empty paragraph the blocks were pasted into goes.
    if (!inline && headRuns.length === 0 && others.length > 0) t = removeBlock(t, { id: at.block });
    return t;
  };
  if (!useEditor.getState().run(change)) return false;
  useEditor.getState().setText({ anchor: caret, focus: caret }, false, true);
  return true;
}

/**
 * A grid of texts into the table at the caret, from its cell on, adding rows as needed; outside a
 * table, a new table of the grid.
 */
export function pasteGrid(grid: readonly (readonly string[])[]): boolean {
  const { template, text } = useEditor.getState();
  if (!template || !text || grid.length === 0) return false;
  const place = cellAt(template, text.focus.block);
  if (!place) {
    // A new table of the grid, as one undo step, with the caret after it.
    const cols = Math.max(...grid.map((row) => row.length));
    const filled = (id: string): Block => {
      const table = newTable(id, grid.length, cols);
      const rows = (table.rows ?? []).map((row, r) =>
        row.map((cell, c) => {
          const value = grid[r]?.[c];
          if (!cell || !value) return cell;
          const [first, ...others] = cell.blocks;
          return first
            ? { ...cell, blocks: [{ ...first, runs: [{ r: 'text', text: value }] }, ...others] }
            : cell;
        }),
      );
      return { ...table, rows } as Block;
    };
    return insertBlockAtCaret(filled, afterBlock) !== null;
  }
  return fillCells(place.table, place.row, place.col, grid);
}

/** The caret at the start of the block after a top-level block. */
function afterBlock(id: string): Pos | null {
  const template = useEditor.getState().template;
  for (const section of template?.sections ?? []) {
    const at = section.body.findIndex((block) => block.id === id);
    const next = at >= 0 ? section.body[at + 1] : undefined;
    if (next && isText(next)) return { block: next.id, offset: 0 };
  }
  return null;
}

function fillCells(
  id: string,
  row: number,
  col: number,
  grid: readonly (readonly string[])[],
): boolean {
  const state = useEditor.getState();
  const template = state.template;
  const table = template && tableOf(template, id);
  if (!template || !table) return false;
  const prefix = newId(template);
  const change = (t0: TemplateDocument): TemplateDocument => {
    let t = t0;
    const have = tableOf(t, id)?.rows?.length ?? 0;
    // Rows are added at the end for what does not fit; columns are not added.
    for (let r = have; r < row + grid.length; r++) {
      t = insertTableRow(t, { table: id, at: r, idPrefix: `${prefix}-r${r}` });
    }
    const now = tableOf(t, id);
    if (!now) return t;
    grid.forEach((cells, r) => {
      cells.forEach((value, c) => {
        if (col + c >= now.columns.length) return;
        const [block] = cellTextBlocks(now, row + r, col + c);
        if (!block) return;
        t = updateBlock(t, { id: block, set: { runs: value ? [{ r: 'text', text: value }] : [] } });
      });
    });
    return t;
  };
  return state.run(change);
}

/** The plain text of a copy: the cells of a cell selection tab-separated, else the selected text. */
export function copiedText(): string {
  const { template, text } = useEditor.getState();
  const range = template && cellRange(template, text);
  if (!range || !template) return selectedText();
  const table = tableOf(template, range.table);
  if (!table) return '';
  const lines: string[] = [];
  for (let r = range.from.row; r <= range.to.row; r++) {
    const cells: string[] = [];
    for (let c = range.from.col; c <= range.to.col; c++) {
      cells.push(
        cellTextBlocks(table, r, c)
          .map((block) => shownText(runsOf(template, block) ?? []).replaceAll('\uFFFC', ''))
          .join(' '),
      );
    }
    lines.push(cells.join('\t'));
  }
  return lines.join('\n');
}

/** Copy: plain text, HTML and our JSON. False if there is nothing to copy. */
export function writeClipboard(data: DataTransfer): boolean {
  const fragment = selectionFragment();
  const plain = copiedText();
  if (!fragment && !plain) return false;
  data.setData('text/plain', plain);
  if (fragment) {
    data.setData('text/html', fragmentHtml(fragment));
    data.setData(PAGELOOM_TYPE, JSON.stringify(fragment));
  }
  return true;
}

/** The next paste is plain text (Ctrl+Shift+V). */
let plainNext = false;
export const pastePlainNext = () => {
  plainNext = true;
};

/** Where pictures are uploaded: set by the editor for its workspace. */
let workspace: string | null = null;
export const setPasteWorkspace = (id: string | null) => {
  workspace = id;
};

/** Paste, in the order of section 7. */
export async function readClipboard(data: DataTransfer): Promise<void> {
  const plain = plainNext;
  plainNext = false;
  const textData = data.getData('text/plain');
  if (plain) {
    if (textData) typeText(textData.replace(/\r?\n$/, ''));
    return;
  }
  const fragment = readFragment(data);
  if (fragment) {
    pasteBlocks(fragment.blocks);
    return;
  }
  const file = [...data.files].find((found) => found.type.startsWith('image/'));
  if (file && workspace) {
    await insertPicture(workspace, file);
    return;
  }
  const html = data.getData('text/html');
  const link = pastedLink(textData, pictureSourcesOf(html));
  if (link?.kind === 'picture' && workspace) {
    askLinkPaste(link.url);
    return;
  }
  if (link?.kind === 'page' && !html && pasteLinkText(link.url)) return;
  const grid = tsvGrid(textData);
  const { template, text } = useEditor.getState();
  const inTable = template && text && cellAt(template, text.focus.block);
  if (grid && inTable) {
    pasteGrid(grid);
    return;
  }
  if (html) {
    const { htmlToTemplate } = await import('./html-paste');
    try {
      const converted = htmlToTemplate(html).template.sections[0]?.body ?? [];
      const blocks = cleanConverted(converted);
      const only = blocks.length === 1 ? blocks[0] : undefined;
      if (only?.t === 'table' && inTable) {
        pasteGrid(gridOf(only));
        return;
      }
      if (blocks.length > 0 && pasteBlocks(blocks)) return;
    } catch {
      // HTML the converter refuses is pasted as its plain text.
    }
  }
  if (grid) {
    pasteGrid(grid);
    return;
  }
  if (textData && looksLikeMarkdown(textData)) {
    pasteBlocks(markdownBlocks(textData));
    return;
  }
  if (textData) typeText(textData.replace(/\r?\n$/, ''));
}

/** The texts of a table's cells, row by row. */
function gridOf(table: Block): string[][] {
  if (table.t !== 'table') return [];
  return (table.rows ?? []).map((row) =>
    row.map((cell) =>
      (cell?.blocks ?? []).map((block) => (isText(block) ? shownText(block.runs) : '')).join(' '),
    ),
  );
}

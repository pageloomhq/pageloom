// Turns resolved blocks into WordprocessingML (adr/0217). The engine has already expanded `repeat`,
// `if` and components, numbered lists and captions, and filled runs from the data; tables bound to
// data are read here with the table plugin's own rules, so Word shows the same rows as the PDF.
import {
  type Block,
  DEFAULT_STYLES,
  type Marks,
  type PageloomError,
  type ParagraphFormat,
  type Run,
  type Style,
  type TableCell,
  type TemplateDocument,
} from '@pageloom/core';
import type { ValueReader } from '@pageloom/engine';
import {
  bodyRows,
  cellRuns,
  hasFooter,
  hasHeader,
  keyValueItems,
  withColumns,
} from '@pageloom/plugins';
import { emu, esc, halfPoints, hex, twips } from './xml';

type TableBlock = Parameters<typeof bodyRows>[0];
type KeyValueBlock = Parameters<typeof keyValueItems>[0];

export interface Picture {
  data: Uint8Array;
  /** In points, as the PDF draws it. */
  width: number;
  height: number;
}

export interface Relationship {
  id: string;
  type: 'hyperlink' | 'image' | 'header' | 'footer';
  target: string;
  external?: boolean;
}

/** What blocks write into: relationships, pictures and warnings shared by one part. */
export class Writer {
  readonly rels: Relationship[] = [];
  readonly media: { name: string; data: Uint8Array }[] = [];
  readonly warnings: PageloomError[] = [];
  private drawings = 0;
  private bookmarks = 0;

  constructor(
    readonly template: TemplateDocument,
    readonly valuesOf: (blockId: string) => ValueReader,
    readonly pictureOf: (blockId: string) => Picture | undefined,
    /** Shared by all parts, so pictures are stored once and named in order. */
    readonly shared: { media: Map<Uint8Array, string>; mediaCount: number },
    /** The width text can take, in points, for tables: the section's. */
    public contentWidth: number,
  ) {}

  rel(type: Relationship['type'], target: string, external = false): string {
    const found = this.rels.find((r) => r.type === type && r.target === target);
    if (found) return found.id;
    const id = `rId${this.rels.length + 1}`;
    this.rels.push({ id, type, target, ...(external && { external }) });
    return id;
  }

  warn(path: string, message: string): void {
    if (this.warnings.some((w) => w.path === path)) return;
    this.warnings.push({
      code: 'render.word_export',
      message,
      path,
      stage: 'render',
    });
  }

  /** A picture stored once in `word/media`, as PNG or JPEG. */
  mediaName(data: Uint8Array): string | undefined {
    const known = this.shared.media.get(data);
    const kind = isPng(data) ? 'png' : isJpeg(data) ? 'jpeg' : undefined;
    if (!kind) return undefined;
    const name = known ?? `image${++this.shared.mediaCount}.${kind}`;
    if (!known) this.shared.media.set(data, name);
    if (!this.media.some((m) => m.name === name)) this.media.push({ name, data });
    return name;
  }

  nextDrawing(): number {
    this.drawings += 1;
    return this.drawings;
  }

  nextBookmark(): number {
    this.bookmarks += 1;
    return this.bookmarks;
  }
}

const isPng = (d: Uint8Array) => d[0] === 0x89 && d[1] === 0x50 && d[2] === 0x4e && d[3] === 0x47;
const isJpeg = (d: Uint8Array) => d[0] === 0xff && d[1] === 0xd8;

/** The Word style ID of a template style name: letters and digits only. */
export function styleId(name: string): string {
  const id = name.replace(/[^A-Za-z0-9]/g, '');
  return id.length > 0 ? id : 'Style';
}

/** A bookmark name for a block, which Word limits to 40 characters starting with a letter. */
export function bookmarkName(blockId: string): string {
  return `pl_${blockId.replace(/[^A-Za-z0-9_]/g, '_')}`.slice(0, 40);
}

/** Font families by the template's font IDs. */
const familyOf = (template: TemplateDocument, id: string | undefined) =>
  id === undefined ? undefined : (template.fonts?.find((f) => f.id === id)?.family ?? id);

/** Run properties from marks or a style. */
export function runProps(template: TemplateDocument, m: Marks | Style | undefined): string {
  if (!m) return '';
  const family = familyOf(template, m.font);
  const color = hex(m.color);
  const shade = hex(m.highlight);
  const parts = [
    family &&
      `<w:rFonts w:ascii="${esc(family)}" w:hAnsi="${esc(family)}" w:cs="${esc(family)}" w:eastAsia="${esc(family)}"/>`,
    m.bold && '<w:b/><w:bCs/>',
    m.italic && '<w:i/><w:iCs/>',
    m.strike && '<w:strike/>',
    color && `<w:color w:val="${color}"/>`,
    m.letterSpacing !== undefined && `<w:spacing w:val="${twips(m.letterSpacing)}"/>`,
    m.size !== undefined &&
      `<w:sz w:val="${halfPoints(m.size)}"/><w:szCs w:val="${halfPoints(m.size)}"/>`,
    m.underline && '<w:u w:val="single"/>',
    shade && `<w:shd w:val="clear" w:color="auto" w:fill="${shade}"/>`,
    m.script && `<w:vertAlign w:val="${m.script === 'super' ? 'superscript' : 'subscript'}"/>`,
    m.lang !== undefined && `<w:lang w:val="${esc(m.lang)}"/>`,
  ];
  return parts.filter(Boolean).join('');
}

/** Paragraph properties from a paragraph format and flow options. */
export function paragraphProps(p: (ParagraphFormat & Style) | undefined): string {
  if (!p) return '';
  const parts: string[] = [];
  if (p.keepWithNext) parts.push('<w:keepNext/>');
  if (p.keepTogether) parts.push('<w:keepLines/>');
  if (p.breakBefore === 'page' || p.breakBefore === 'oddPage' || p.breakBefore === 'evenPage') {
    parts.push('<w:pageBreakBefore/>');
  }
  if (p.tabStops?.length) {
    const tabs = p.tabStops.map((tab) => {
      const val = tab.kind === 'left' ? 'left' : tab.kind === 'center' ? 'center' : tab.kind;
      const leader =
        tab.leader === 'dot'
          ? 'dot'
          : tab.leader === 'dash'
            ? 'hyphen'
            : tab.leader === 'line'
              ? 'underscore'
              : undefined;
      return `<w:tab w:val="${val}"${leader ? ` w:leader="${leader}"` : ''} w:pos="${twips(tab.position)}"/>`;
    });
    parts.push(`<w:tabs>${tabs.join('')}</w:tabs>`);
  }
  if (p.direction === 'rtl') parts.push('<w:bidi/>');
  const spacing = [
    p.spaceBefore !== undefined && `w:before="${twips(p.spaceBefore)}"`,
    p.spaceAfter !== undefined && `w:after="${twips(p.spaceAfter)}"`,
    p.lineHeight !== undefined && `w:line="${Math.round(p.lineHeight * 240)}" w:lineRule="auto"`,
  ].filter(Boolean);
  if (spacing.length > 0) parts.push(`<w:spacing ${spacing.join(' ')}/>`);
  const i = p.indent;
  if (i) {
    const ind = [
      i.start !== undefined && `w:left="${twips(i.start)}"`,
      i.end !== undefined && `w:right="${twips(i.end)}"`,
      i.firstLine !== undefined && `w:firstLine="${twips(i.firstLine)}"`,
      i.hanging !== undefined && `w:hanging="${twips(i.hanging)}"`,
    ].filter(Boolean);
    if (ind.length > 0) parts.push(`<w:ind ${ind.join(' ')}/>`);
  }
  if (p.align) {
    const jc = { start: 'start', center: 'center', end: 'end', justify: 'both' }[p.align];
    parts.push(`<w:jc w:val="${jc}"/>`);
  }
  return parts.join('');
}

/** Text with tabs and line breaks as Word's own elements. */
function textXml(text: string, props: string): string {
  const pieces: string[] = [];
  for (const [i, line] of text.split('\n').entries()) {
    if (i > 0) pieces.push('<w:br/>');
    for (const [j, part] of line.split('\t').entries()) {
      if (j > 0) pieces.push('<w:tab/>');
      if (part !== '') pieces.push(`<w:t xml:space="preserve">${esc(part)}</w:t>`);
    }
  }
  if (pieces.length === 0) return '';
  return `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}${pieces.join('')}</w:r>`;
}

/** A field such as PAGE, with its current text. */
function fieldXml(instruction: string, shown: string, props: string): string {
  const rPr = props ? `<w:rPr>${props}</w:rPr>` : '';
  return (
    `<w:r>${rPr}<w:fldChar w:fldCharType="begin"/></w:r>` +
    `<w:r>${rPr}<w:instrText xml:space="preserve"> ${esc(instruction)} </w:instrText></w:r>` +
    `<w:r>${rPr}<w:fldChar w:fldCharType="separate"/></w:r>` +
    `<w:r>${rPr}<w:t>${esc(shown)}</w:t></w:r>` +
    `<w:r>${rPr}<w:fldChar w:fldCharType="end"/></w:r>`
  );
}

const NUMBER_SWITCH: Record<string, string> = {
  i: ' \\* roman',
  I: ' \\* ROMAN',
  a: ' \\* alphabetic',
  A: ' \\* ALPHABETIC',
};

/** A size in run properties, which ruby text replaces with its own. */
const SIZE = /<w:sz w:val="\d+"\/><w:szCs w:val="\d+"\/>/;

/** The runs of a paragraph, after the engine filled them. */
export function runsXml(w: Writer, runs: readonly Run[], path: string): string {
  return runs
    .map((run) => {
      if (run.r === 'text') {
        const { marks } = run;
        // Redacted text never leaves the engine as text (adr/0216).
        if (marks?.redact !== undefined) {
          return `<w:r><w:rPr><w:shd w:val="clear" w:color="auto" w:fill="000000"/></w:rPr><w:t xml:space="preserve">${'\u2007'.repeat(Math.max(3, Math.min(run.text.length, 40)))}</w:t></w:r>`;
        }
        const props = runProps(w.template, marks);
        const body = textXml(run.text, props);
        const link = marks?.link;
        if (!link || body === '') return body;
        if (link.startsWith('#')) {
          return `<w:hyperlink w:anchor="${esc(bookmarkName(link.slice(1)))}">${body}</w:hyperlink>`;
        }
        const lower = link.toLowerCase();
        const web = ['http:', 'https:', 'mailto:'].some((scheme) => lower.startsWith(scheme));
        if (!web) return body;
        return `<w:hyperlink r:id="${w.rel('hyperlink', link, true)}">${body}</w:hyperlink>`;
      }
      if (run.r === 'pageNumber') {
        return fieldXml(`PAGE${NUMBER_SWITCH[run.format ?? '1'] ?? ''}`, '1', '');
      }
      if (run.r === 'pageCount') {
        const name = run.scope === 'section' ? 'SECTIONPAGES' : 'NUMPAGES';
        return fieldXml(`${name}${NUMBER_SWITCH[run.format ?? '1'] ?? ''}`, '1', '');
      }
      if (run.r === 'runningTitle') {
        return fieldXml(`STYLEREF "heading ${run.level}"`, '', '');
      }
      if (run.r === 'ruby') {
        // Word's own ruby (adr/0226); sizes are half-points, the annotation at half the base.
        const props = runProps(w.template, run.marks);
        const base = halfPoints(run.marks?.size ?? 11);
        const small = Math.max(2, Math.round(base / 2));
        const lang = run.marks?.lang ?? 'ja-JP';
        return (
          `<w:r><w:ruby><w:rubyPr><w:rubyAlign w:val="center"/><w:hps w:val="${small}"/>` +
          `<w:hpsRaise w:val="${base}"/><w:hpsBaseText w:val="${base}"/>` +
          `<w:lid w:val="${esc(lang)}"/></w:rubyPr>` +
          `<w:rt>${textXml(run.text, `${props.replace(SIZE, '')}<w:sz w:val="${small}"/>`)}</w:rt>` +
          `<w:rubyBase>${textXml(run.base, props)}</w:rubyBase></w:ruby></w:r>`
        );
      }
      if (run.r === 'formula') {
        w.warn(path, 'A formula is written as its LaTeX.');
        return textXml(run.latex, '');
      }
      if (run.r === 'image') {
        w.warn(path, 'Pictures in a line are left out.');
        return '';
      }
      return '';
    })
    .join('');
}

type TextBlock = Block & {
  t: 'paragraph' | 'heading';
  level?: number;
  runs: Run[];
  paragraph?: ParagraphFormat;
};

/** The Word style a text block takes: its named style, or its heading level. */
function pStyle(w: Writer, block: Block): string | undefined {
  if (block.style !== undefined) return styleId(block.style);
  if (block.t === 'heading') return styleId(`Heading ${(block as TextBlock).level ?? 1}`);
  return undefined;
}

function paragraphXml(w: Writer, block: TextBlock, extra = ''): string {
  if (block.paragraph?.dropCap) w.warn(block.id, 'A drop cap is written as ordinary text.');
  const style = pStyle(w, block);
  const props = [
    style && `<w:pStyle w:val="${style}"/>`,
    paragraphProps({ ...pick(block), ...block.paragraph }),
    extra,
  ].join('');
  const mark = w.nextBookmark();
  const name = bookmarkName(block.id);
  return (
    `<w:p>${props ? `<w:pPr>${props}</w:pPr>` : ''}` +
    `<w:bookmarkStart w:id="${mark}" w:name="${esc(name)}"/>` +
    runsXml(w, block.runs, block.id) +
    `<w:bookmarkEnd w:id="${mark}"/></w:p>`
  );
}

/** A block's own flow options. */
const pick = (block: Block): Style => {
  const { keepTogether, keepWithNext, breakBefore } = block;
  return {
    ...(keepTogether !== undefined && { keepTogether }),
    ...(keepWithNext !== undefined && { keepWithNext }),
    ...(breakBefore !== undefined && { breakBefore }),
  };
};

const plainParagraph = (text: string, props = '', runProps = '') =>
  `<w:p>${props ? `<w:pPr>${props}</w:pPr>` : ''}${textXml(text, runProps)}</w:p>`;

const EMPTY = '<w:p/>';

function captionXml(w: Writer, block: Block): string {
  const caption = block.caption;
  if (!caption) return '';
  return paragraphXml(w, {
    id: `${block.id}-caption`,
    t: 'paragraph',
    style: 'caption',
    runs: caption.runs,
  } as TextBlock).replace('<w:pStyle w:val="caption"/>', '<w:pStyle w:val="Caption"/>');
}

/** The blocks of a part: the body, a header or a footer, or a table cell. */
export function blocksXml(w: Writer, blocks: readonly Block[]): string {
  return blocks.map((block) => blockXml(w, block)).join('');
}

function blockXml(w: Writer, block: Block): string {
  const caption = captionXml(w, block);
  const above = block.caption?.position === 'above';
  const body = ownXml(w, block);
  return above ? caption + body : body + caption;
}

function ownXml(w: Writer, block: Block): string {
  switch (block.t) {
    case 'paragraph':
    case 'heading':
      return paragraphXml(w, block as TextBlock);
    case 'pageBreak':
      return '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
    case 'horizontalRule':
      return '<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="auto"/></w:pBdr></w:pPr></w:p>';
    case 'stack':
    case 'columns':
      return blocksXml(w, (block as Block & { children: Block[] }).children);
    case 'row':
    case 'grid':
      return layoutTableXml(w, block as Block & { children: Block[]; columns?: number });
    case 'canvas': {
      w.warn(block.id, 'A canvas is written as its blocks in order, not where they stand.');
      const items = (block as unknown as { children: { block: Block }[] }).children;
      return blocksXml(
        w,
        items.map((item) => item.block),
      );
    }
    case 'table':
      return tableXml(w, block as TableBlock & Block);
    case 'keyValue':
      return keyValueXml(w, block as KeyValueBlock & Block);
    case 'image':
      return imageXml(w, block);
    case 'code':
      return codeXml(w, block as Block & { code?: string; binding?: string });
    case 'formula': {
      w.warn(block.id, 'A formula is written as its LaTeX.');
      const { latex } = block as Block & { latex: string };
      return plainParagraph(latex, '<w:jc w:val="center"/>');
    }
    case 'toc':
      return tocXml(block as Block & { levels: number[] });
    case 'formField':
    case 'signature': {
      w.warn(block.id, 'A form field is written as a line to fill in.');
      const { label, field } = block as Block & { label?: string; field: string };
      return plainParagraph(`${label ?? field}: ______________________________`);
    }
    default:
      w.warn(block.id, `A "${block.t}" block has no Word form yet and is left out.`);
      return '';
  }
}

/** A row or grid as a table without borders, its children side by side. */
function layoutTableXml(w: Writer, block: Block & { children: Block[]; columns?: number }): string {
  const children: Block[] = block.children;
  const count = Math.max(1, block.t === 'grid' ? (block.columns ?? 2) : children.length);
  const width = Math.floor(twips(w.contentWidth) / count);
  const rows: Block[][] = [];
  for (let i = 0; i < children.length; i += count) rows.push(children.slice(i, i + count));
  const grid = Array.from({ length: count }, () => `<w:gridCol w:w="${width}"/>`).join('');
  const body = rows
    .map(
      (row) =>
        `<w:tr>${Array.from({ length: count }, (_, i) => {
          const child = row[i];
          const inner = child ? blockXml(w, child) : '';
          return `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/></w:tcPr>${endsWithParagraph(inner)}</w:tc>`;
        }).join('')}</w:tr>`,
    )
    .join('');
  return (
    `<w:tbl><w:tblPr><w:tblW w:w="${width * count}" w:type="dxa"/>${NO_BORDERS}` +
    `<w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>${grid}</w:tblGrid>${body}</w:tbl>${SEPARATOR}`
  );
}

const NO_BORDERS =
  '<w:tblBorders><w:top w:val="none" w:sz="0" w:space="0" w:color="auto"/><w:left w:val="none" w:sz="0" w:space="0" w:color="auto"/><w:bottom w:val="none" w:sz="0" w:space="0" w:color="auto"/><w:right w:val="none" w:sz="0" w:space="0" w:color="auto"/><w:insideH w:val="none" w:sz="0" w:space="0" w:color="auto"/><w:insideV w:val="none" w:sz="0" w:space="0" w:color="auto"/></w:tblBorders>';

/**
 * After a table: Word joins two tables that touch, so a paragraph too small to see stands between.
 */
const SEPARATOR =
  '<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/><w:rPr><w:sz w:val="2"/></w:rPr></w:pPr></w:p>';

/** A table cell must end with a paragraph. */
const endsWithParagraph = (inner: string) =>
  inner === '' || inner.endsWith('</w:tbl>') ? `${inner}${EMPTY}` : inner;

const BORDERS =
  '<w:tblBorders><w:top w:val="single" w:sz="4" w:color="BFBFBF"/><w:left w:val="single" w:sz="4" w:color="BFBFBF"/>' +
  '<w:bottom w:val="single" w:sz="4" w:color="BFBFBF"/><w:right w:val="single" w:sz="4" w:color="BFBFBF"/>' +
  '<w:insideH w:val="single" w:sz="4" w:color="BFBFBF"/><w:insideV w:val="single" w:sz="4" w:color="BFBFBF"/></w:tblBorders>';

/** Column widths in twips: fixed ones as given, the rest share what is left. */
function columnWidths(w: Writer, columns: TableBlock['columns']): number[] {
  const total = twips(w.contentWidth);
  const fixed = columns.map((c) =>
    typeof c.width === 'number'
      ? twips(c.width)
      : typeof c.width === 'string' && c.width.endsWith('%')
        ? Math.round((total * Number.parseFloat(c.width)) / 100)
        : undefined,
  );
  const taken = fixed.reduce<number>((sum, value) => sum + (value ?? 0), 0);
  const open = fixed.filter((value) => value === undefined).length;
  const each = open > 0 ? Math.max(360, Math.floor((total - taken) / open)) : 0;
  return fixed.map((value) => value ?? each);
}

function cellXml(width: number, inner: string, extra = ''): string {
  return `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/>${extra}</w:tcPr>${endsWithParagraph(inner)}</w:tc>`;
}

const ALIGN: Record<string, string> = { start: 'start', center: 'center', end: 'end' };

function runsCell(
  w: Writer,
  runs: readonly Run[],
  path: string,
  props = '',
  align?: string,
): string {
  const jc = align && ALIGN[align] ? `<w:jc w:val="${ALIGN[align]}"/>` : '';
  const pPr = props || jc ? `<w:pPr>${props}${jc}</w:pPr>` : '';
  return `<w:p>${pPr}${runsXml(w, runs, path)}</w:p>`;
}

function tableXml(w: Writer, input: TableBlock & Block): string {
  const values = w.valuesOf(input.id);
  const block = input.rows ? input : (withColumns(input, values) as TableBlock & Block);
  const widths = columnWidths(w, block.columns);
  const grid = widths.map((width) => `<w:gridCol w:w="${width}"/>`).join('');
  const repeat = block.repeatHeaderRows !== false;
  const rows: string[] = [];
  const headerRow = (cells: string) =>
    `<w:tr><w:trPr>${repeat ? '<w:tblHeader/>' : ''}<w:cantSplit/></w:trPr>${cells}</w:tr>`;
  const shade = '<w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/>';
  if (block.rows) {
    // Static rows (adr/0072): merges as spans; a covered cell is null.
    const headers = block.headerRows ?? 1;
    const covered = new Set<string>();
    for (const [r, row] of block.rows.entries()) {
      const cells: string[] = [];
      for (const [c, cell] of row.entries()) {
        if (cell === null) {
          if (covered.has(`${r},${c}`)) {
            // Under a cell that spans rows: Word continues the merge here.
            const above = findSpanAbove(block.rows, r, c);
            const span = above?.colspan ?? 1;
            const width = widths.slice(c, c + span).reduce((a, b) => a + b, 0);
            cells.push(
              cellXml(width, '', `${span > 1 ? `<w:gridSpan w:val="${span}"/>` : ''}<w:vMerge/>`),
            );
          }
          continue;
        }
        const span = cell.colspan ?? 1;
        const down = cell.rowspan ?? 1;
        for (let i = 1; i < down; i++) covered.add(`${r + i},${c}`);
        const width = widths.slice(c, c + span).reduce((a, b) => a + b, 0);
        const fill = hex(cellFill(cell)) ?? (r < headers ? 'F2F2F2' : undefined);
        const extra = [
          span > 1 && `<w:gridSpan w:val="${span}"/>`,
          down > 1 && '<w:vMerge w:val="restart"/>',
          fill && `<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>`,
          cell.valign && `<w:vAlign w:val="${cell.valign === 'middle' ? 'center' : cell.valign}"/>`,
        ]
          .filter(Boolean)
          .join('');
        cells.push(cellXml(width, blocksXml(w, cell.blocks), extra));
      }
      const xml = cells.join('');
      rows.push(r < headers ? headerRow(xml) : `<w:tr>${xml}</w:tr>`);
    }
  } else {
    if (hasHeader(block)) {
      rows.push(
        headerRow(
          block.columns
            .map((column, c) =>
              cellXml(
                widths[c] as number,
                runsCell(
                  w,
                  column.header ?? [],
                  `${block.id}.columns[${c}].header`,
                  '',
                  column.align,
                ),
                shade,
              ),
            )
            .join(''),
        ),
      );
    }
    for (const row of bodyRows(block, values)) {
      const props = row.style ? `<w:rPr>${runProps(w.template, row.style)}</w:rPr>` : '';
      if (row.group === 'header') {
        const total = widths.reduce((a, b) => a + b, 0);
        rows.push(
          `<w:tr>${cellXml(total, runsCell(w, row.cells[0] ?? [], block.id, props), `<w:gridSpan w:val="${widths.length}"/>${shade}`)}</w:tr>`,
        );
        continue;
      }
      const cells = row.cells.map((runs, c) =>
        cellXml(
          widths[c] as number,
          runsCell(w, runs, block.id, props, block.columns[c]?.align),
          row.group === 'subtotal' ? shade : '',
        ),
      );
      rows.push(`<w:tr>${cells.join('')}</w:tr>`);
    }
    if (hasFooter(block)) {
      const cells = block.columns.map((column, c) =>
        cellXml(
          widths[c] as number,
          runsCell(
            w,
            cellRuns(column.footer ?? [], values, `${block.id}.columns[${c}].footer`),
            block.id,
            '',
            column.align,
          ),
          shade,
        ),
      );
      rows.push(`<w:tr>${cells.join('')}</w:tr>`);
    }
  }
  if (rows.length === 0) return '';
  const total = widths.reduce((a, b) => a + b, 0);
  return (
    `<w:tbl><w:tblPr><w:tblW w:w="${total}" w:type="dxa"/>${BORDERS}<w:tblLayout w:type="fixed"/>` +
    `<w:tblCellMar><w:left w:w="80" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr>` +
    `<w:tblGrid>${grid}</w:tblGrid>${rows.join('')}</w:tbl>${SEPARATOR}`
  );
}

function cellFill(cell: TableCell): string | undefined {
  const paint = cell.background as { kind?: string; color?: string } | undefined;
  return paint?.kind === 'solid' ? paint.color : undefined;
}

function findSpanAbove(rows: (TableCell | null)[][], r: number, c: number): TableCell | undefined {
  for (let up = r - 1; up >= 0; up--) {
    const cell = rows[up]?.[c];
    if (cell) return cell;
  }
  return undefined;
}

function keyValueXml(w: Writer, block: KeyValueBlock & Block): string {
  const items = keyValueItems(block, w.valuesOf(block.id));
  if (items.length === 0) return '';
  const label = twips(block.labelWidth ?? Math.min(160, w.contentWidth / 3));
  const value = Math.max(720, twips(w.contentWidth) - label);
  const rows = items.map(
    (item) =>
      `<w:tr>${cellXml(label, runsCell(w, item.label, block.id, '', undefined).replace('<w:p>', '<w:p><w:pPr><w:rPr><w:b/></w:rPr></w:pPr>'))}${cellXml(value, runsCell(w, item.value, block.id))}</w:tr>`,
  );
  return (
    `<w:tbl><w:tblPr><w:tblW w:w="${label + value}" w:type="dxa"/>${NO_BORDERS}<w:tblLayout w:type="fixed"/></w:tblPr>` +
    `<w:tblGrid><w:gridCol w:w="${label}"/><w:gridCol w:w="${value}"/></w:tblGrid>${rows.join('')}</w:tbl>${SEPARATOR}`
  );
}

function codeXml(w: Writer, block: Block & { code?: string; binding?: string }): string {
  const code =
    block.binding !== undefined ? w.valuesOf(block.id).text(block.binding) : (block.code ?? '');
  const mono =
    '<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New" w:cs="Courier New"/><w:sz w:val="18"/>';
  const props =
    '<w:shd w:val="clear" w:color="auto" w:fill="F5F5F5"/><w:spacing w:before="0" w:after="0"/>';
  return code
    .split('\n')
    .map((line) => plainParagraph(line, props, mono))
    .join('');
}

function tocXml(block: Block & { levels: number[] }): string {
  const deepest = Math.max(1, ...block.levels);
  return `<w:p>${fieldXml(`TOC \\o "1-${Math.min(6, deepest)}" \\h \\z \\u`, 'Update this field to show the table of contents.', '')}</w:p>`;
}

function imageXml(w: Writer, block: Block): string {
  if (block.t === 'image' && block.wrap) {
    w.warn(block.id, 'Text wrapped beside a picture is written under it.');
  }
  const picture = w.pictureOf(block.id);
  const name = picture && w.mediaName(picture.data);
  if (!picture || !name) {
    w.warn(block.id, 'A picture that is not PNG or JPEG is left out.');
    return '';
  }
  const id = w.rel('image', `media/${name}`);
  const n = w.nextDrawing();
  const cx = emu(picture.width);
  const cy = emu(picture.height);
  const alt = esc((block as Block & { alt?: string }).alt ?? '');
  const align = (block as Block & { align?: { x?: string } }).align?.x;
  const jc =
    align === 'center' ? '<w:jc w:val="center"/>' : align === 'end' ? '<w:jc w:val="end"/>' : '';
  return (
    `<w:p>${jc ? `<w:pPr>${jc}</w:pPr>` : ''}<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">` +
    `<wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${n}" name="Picture ${n}" descr="${alt}"/>` +
    '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
    `<pic:pic><pic:nvPicPr><pic:cNvPr id="${n}" name="Picture ${n}"/><pic:cNvPicPr/></pic:nvPicPr>` +
    `<pic:blipFill><a:blip r:embed="${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
    `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>` +
    '</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>'
  );
}

/** The styles part: document defaults from the first font, and each named style. */
export function stylesXml(template: TemplateDocument, header: string): string {
  const family = template.fonts?.[0]?.family ?? 'Calibri';
  const named: Record<string, Style> = { ...DEFAULT_STYLES, ...template.styles };
  const builtIn = new Set(['Title', 'Subtitle', 'Quote']);
  const styles = Object.entries(named).map(([name, style]) => {
    const id = styleId(name);
    const heading = /^Heading [1-6]$/.exec(name);
    // Word knows its own headings by these lowercase names, for its navigation pane and contents.
    const wordName = heading ? name.toLowerCase() : name;
    const outline = heading ? `<w:outlineLvl w:val="${Number(name.slice(-1)) - 1}"/>` : '';
    const keep = heading ? '<w:keepNext/>' : '';
    return (
      `<w:style w:type="paragraph" w:styleId="${esc(id)}"${builtIn.has(name) || heading ? '' : ' w:customStyle="1"'}>` +
      `<w:name w:val="${esc(wordName)}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/>` +
      `<w:pPr>${keep}${paragraphProps(style as ParagraphFormat & Style)}${outline}</w:pPr>` +
      `<w:rPr>${runProps(template, style)}</w:rPr></w:style>`
    );
  });
  return (
    `${header}<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">` +
    `<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${esc(family)}" w:hAnsi="${esc(family)}" w:cs="${esc(family)}" w:eastAsia="${esc(family)}"/>` +
    '<w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:rPrDefault>' +
    '<w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>' +
    '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' +
    '<w:style w:type="paragraph" w:styleId="Caption"><w:name w:val="caption"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:before="60" w:after="120"/></w:pPr><w:rPr><w:i/><w:sz w:val="18"/></w:rPr></w:style>' +
    `${styles.join('')}</w:styles>`
  );
}

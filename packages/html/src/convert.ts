// HTML to template model v2: block elements become blocks, inline content becomes runs.
import type {
  Block,
  Border,
  Frame,
  HeaderFooterSet,
  ListStyle,
  Marks,
  NumberStyle,
  PageItem,
  PagePreset,
  PageSetup,
  Paint,
  ParagraphFormat,
  Run,
  Style,
  TableCell,
  TemplateDocument,
  Width,
} from '@pageloom/core';
import { formulaProblem, presetSize } from '@pageloom/engine';
import { Cascade, type ComputedStyle, type Edge, rootStyle } from './cascade';
import type { MarginBox } from './css';
import { type ElementNode, type Node, parseDocument } from './dom';
import { mayHoldLatex, splitLatex } from './latex';
import { mathmlToLatex } from './mathml';
import { Report } from './report';
import { boxSides, collapseSpaces, length, ROOT_SIZE, words } from './values';

export interface HtmlResult {
  template: TemplateDocument;
  /** Skipped elements, properties, values and selectors, sorted, each once. */
  unsupported: string[];
}

/** The template style every paragraph uses; runs carry what differs from it. */
const BASE = 'html';
/**
 * The engine's line height is a multiple of the font's own line (ascent + descent + gap), CSS's a
 * multiple of the font size. Noto Sans, the only built-in face used so far, has a line of 1.362 em.
 */
const NATURAL_LINE = 1.362;
const lineHeightOf = (css: number) => Math.round((css / NATURAL_LINE) * 1000) / 1000;
const BASE_STYLE = { size: ROOT_SIZE, lineHeight: lineHeightOf(1.2) };

/** 2 cm, when no `@page` rule sets the margins. */
const DEFAULT_MARGIN = 56.69;

const PAGE_SIZES: Record<string, { width: number; height: number }> = {
  a3: { width: 841.89, height: 1190.55 },
  a4: { width: 595.28, height: 841.89 },
  a5: { width: 419.53, height: 595.28 },
  letter: { width: 612, height: 792 },
  legal: { width: 612, height: 1008 },
};

const HEADINGS: Record<string, 1 | 2 | 3 | 4 | 5 | 6> = {
  h1: 1,
  h2: 2,
  h3: 3,
  h4: 4,
  h5: 5,
  h6: 6,
};
const LIST_LEVELS = 6;
/** The space a table cell keeps inside its border (plugins/src/table/static.ts). */
const CELL_PADDING = 4;
const TABLE_DISPLAYS = new Set([
  'table-row',
  'table-cell',
  'table-header-group',
  'table-row-group',
  'table-footer-group',
]);

/** A block and the CSS margins around it, which become spacing once its neighbours are known. */
interface Item {
  block: Block;
  margin: [number, number, number, number];
}

const isValidId = (id: string) =>
  id.length >= 1 &&
  id.length <= 64 &&
  Array.from(id).every(
    (c) =>
      (c >= 'a' && c <= 'z') ||
      (c >= 'A' && c <= 'Z') ||
      (c >= '0' && c <= '9') ||
      c === '_' ||
      c === '-',
  );

/** A CSS border edge as a stroke: dashes three widths long, dots as round caps two widths apart. */
const solid = (edge: Edge) => ({
  width: edge.width,
  paint: { kind: 'solid', color: edge.color },
  ...(edge.style === 'dashed' && { dash: [round(edge.width * 3), round(edge.width * 3)] }),
  ...(edge.style === 'dotted' && { dash: [0, round(edge.width * 2)], cap: 'round' as const }),
});

function borderOf(style: ComputedStyle): Border | undefined {
  const [top, right, bottom, left] = style.border;
  const border: Border = {
    ...(top && { top: solid(top) }),
    ...(right && { right: solid(right) }),
    ...(bottom && { bottom: solid(bottom) }),
    ...(left && { left: solid(left) }),
  } as Border;
  return Object.keys(border).length > 0 ? border : undefined;
}

const hasBox = (style: ComputedStyle) =>
  style.padding.some((n) => n !== 0) ||
  style.background !== undefined ||
  style.gradient !== undefined ||
  style.opacity < 1 ||
  borderOf(style);

/** An opacity below 1, as a block takes it. */
const fadeOf = (style: ComputedStyle) => (style.opacity < 1 ? { opacity: style.opacity } : {});

/** A box's fill: its gradient, which covers the colour under it, or its colour. */
const fillOf = (style: ComputedStyle): Paint | undefined =>
  style.gradient
    ? { kind: 'linear', angle: style.gradient.angle, stops: style.gradient.stops }
    : style.background
      ? { kind: 'solid', color: style.background }
      : undefined;

const box = ([top, right, bottom, left]: number[]) => ({
  top: top ?? 0,
  right: right ?? 0,
  bottom: bottom ?? 0,
  left: left ?? 0,
});

/** Page settings that win over the document's `@page` rules, as print options do. */
export interface PageOverrides {
  size?: PagePreset | { width: number; height: number };
  orientation?: 'portrait' | 'landscape';
  margins?: { top?: number; right?: number; bottom?: number; left?: number };
  /** Swaps the left and right margins on even (left) pages, for binding. */
  mirrored?: boolean;
  /** Room printed past each edge, in points, and lines where the sheet is cut (adr/0129). */
  bleed?: number;
  cropMarks?: boolean;
}

/** What a header or footer field shows: text, inserted as text and never as HTML, or a page number. */
export type FieldValue =
  | { kind: 'text'; text: string }
  | { kind: 'page' | 'pages'; format?: NumberStyle }
  | { kind: 'runningTitle'; level: 1 | 2 | 3 };

/**
 * Fields of header and footer templates: an element with one of `classes` shows the field the class
 * names in place of its content (`<span class="pageNumber"></span>`), and `{{name}}` in text shows
 * the field `name`. A name `value` does not know stays as written and is reported.
 */
export interface Fields {
  classes: Readonly<Record<string, string>>;
  value(name: string): FieldValue | undefined;
}

export interface HtmlOptions {
  fields?: Fields;
  /** Families the caller has fonts for, which `font-family` may choose; Noto Sans is always there. */
  fonts?: readonly string[];
  /** Style sheets after the document's own, so they win where specificity is equal. */
  css?: readonly string[];
  page?: PageOverrides;
  /**
   * The asset ID of an image source other than `asset:<id>`, which names one directly. Sources it
   * returns nothing for are reported and left out.
   */
  images?: (src: string) => string | undefined;
  /** Heading levels (1 to 6) that become PDF bookmarks; none by default. Empty headings never do. */
  bookmarks?: readonly number[];
  /**
   * A table of contents of the headings of `levels`, with page numbers: at the start of the body, or
   * in place of each `<div data-toc>` (`marker`). `title`, if given, is a paragraph above it.
   */
  toc?: { levels: readonly number[]; title?: string; position: 'start' | 'marker' };
  /**
   * Formulas (adr/0118): elements with `data-latex` always; with `latexDelimiters` (default on), also
   * `$…$`, `\(…\)`, `$$…$$` and `\[…\]` in text outside `white-space: pre`.
   */
  math?: { latexDelimiters?: boolean };
}

const ASSET_PREFIX = 'asset:';
/** Elements that become QR code and barcode blocks (adr/0107). */
const CODE_TAGS = new Set(['pageloom-qr', 'pageloom-barcode']);
const isAssetId = (id: string) =>
  id.length >= 1 &&
  id.length <= 256 &&
  Array.from(id).every(
    (c) =>
      (c >= 'a' && c <= 'z') ||
      (c >= 'A' && c <= 'Z') ||
      (c >= '0' && c <= '9') ||
      c === '.' ||
      c === '_' ||
      c === '-',
  );

class Converter {
  readonly report = new Report();
  constructor(private readonly options: HtmlOptions = {}) {}
  private readonly styles = new Map<ElementNode, ComputedStyle>();
  private readonly ids = new Set<string>();
  private counter = 0;
  pageBackground: string | undefined;
  /** Whether the runs being made are inside a footnote, which holds no other. */
  inFootnote = false;
  /** Named strings (`string-set`) by name: the heading level whose title they hold (adr/0121). */
  private readonly strings = new Map<string, 1 | 2 | 3>();
  /** The leader the runs being gathered asked for, which their paragraph's tab stop draws. */
  private pendingLeader: 'dot' | 'dash' | 'line' | 'none' | undefined;
  /** Formula runs written on their own line (`$$…$$`, `\[…\]`), which alone make a formula block. */
  private readonly displayRuns = new WeakSet<Run>();
  /** Running elements by name, the first of each name, converted. */
  readonly running = new Map<string, Block[]>();
  /** Boxes out of the flow, in document order. */
  readonly positioned: { style: ComputedStyle; block: Block; empty: boolean }[] = [];
  /** Named styles for paragraphs, by size, colour and weight, in order of first use. */
  readonly namedStyles = new Map<string, { name: string; style: Style }>();

  styleName(base: { size: number; color: string; bold: boolean }): string {
    if (base.size === ROOT_SIZE && base.color === '#000000' && !base.bold) return BASE;
    const key = `${base.size} ${base.color} ${base.bold}`;
    const found = this.namedStyles.get(key);
    if (found) return found.name;
    const name = `${BASE}-${this.namedStyles.size + 1}`;
    const style: Style = {
      ...BASE_STYLE,
      size: base.size,
      ...(base.color !== '#000000' && { color: base.color }),
      ...(base.bold && { bold: true }),
    };
    this.namedStyles.set(key, { name, style });
    return name;
  }
  cascade!: Cascade;
  /** The template's fonts beside the body's Noto Sans, by family, in order of first use. */
  readonly fonts = new Map<string, string>();

  fontId(family: string): string {
    const found = this.fonts.get(family);
    if (found) return found;
    const id = `font-${this.fonts.size + 1}`;
    this.fonts.set(family, id);
    return id;
  }

  id(prefix: string, element?: ElementNode): string {
    const own = element?.id;
    if (own && isValidId(own) && !this.ids.has(own)) {
      this.ids.add(own);
      return own;
    }
    let id: string;
    do {
      this.counter += 1;
      id = `${prefix}${this.counter}`;
    } while (this.ids.has(id));
    this.ids.add(id);
    return id;
  }

  style(element: ElementNode): ComputedStyle {
    const found = this.styles.get(element);
    if (found) return found;
    const parent = element.parent ? this.style(element.parent) : rootStyle();
    const style = this.cascade.compute(element, parent);
    this.styles.set(element, style);
    if (style.position === 'relative' && style.inset.some((n) => n !== undefined && n !== 0)) {
      this.report.add('value position: relative (offsets ignored)');
    }
    return style;
  }

  isBlockLevel(node: Node): boolean {
    if (node.kind === 'text') return false;
    const { display } = this.style(node);
    return display !== 'inline' && display !== 'inline-block' && display !== 'none';
  }

  // Inline content -------------------------------------------------------------------------

  /** Runs for inline nodes, with marks relative to the base style. */
  runs(nodes: Node[], parent: ComputedStyle, link?: string, highlight?: string): Run[] {
    const out: Run[] = [];
    for (const node of nodes) {
      if (node.kind === 'text') {
        out.push(...this.textRuns(node.text, parent, link, highlight));
        continue;
      }
      const style = this.style(node);
      if (style.display === 'none') continue;
      if (style.display === 'inline-block') {
        this.report.add('value display: inline-block (in a line of text)');
      }
      if (node.tag === 'br') {
        out.push({ r: 'break' });
        continue;
      }
      const field = this.classField(node);
      if (field) {
        out.push(...this.fieldRuns(field, style, link, highlight));
        continue;
      }
      if (node.tag === 'math') {
        out.push(...this.mathml(node, style, link, highlight));
        continue;
      }
      const latex = node.attrs.get('data-latex');
      if (latex !== undefined) {
        // The element's own content is what a browser shows without math; the LaTeX replaces it.
        out.push(...this.formulaRuns(latex, false, style, link, highlight));
        continue;
      }
      if (node.tag === 'svg') {
        this.report.add('element svg');
        continue;
      }
      if (node.tag === 'ruby') {
        out.push(...this.rubyRuns(node, style, link, highlight));
        continue;
      }
      if (node.tag === 'img') {
        const run = this.imageRun(node);
        if (run) out.push(run);
        continue;
      }
      if (style.footnote) {
        // Its content is the note; its number stands here (adr/0128).
        if (this.inFootnote) {
          this.report.add('float: footnote inside a footnote');
          out.push(...this.runs(node.children, style, link, highlight));
        } else {
          this.inFootnote = true;
          const runs = this.runs(node.children, style);
          this.inFootnote = false;
          out.push({ r: 'footnote', runs });
        }
        continue;
      }
      if (CODE_TAGS.has(node.tag)) {
        // A code stands on its own line, never inside text.
        this.report.add(`${node.tag} inside a line of text`);
        continue;
      }
      let target = link;
      if (node.tag === 'a') {
        const href = (node.attrs.get('href') ?? '').trim();
        const safe =
          href.startsWith('https://') ||
          href.startsWith('http://') ||
          href.startsWith('mailto:') ||
          (href.startsWith('#') && isValidId(href.slice(1)));
        if (safe) target = href;
        else if (href) this.report.add('link scheme');
      }
      if (this.isBlockLevel(node)) {
        // A block inside inline content: keep its text in the line.
        this.report.add(`block in inline ${node.tag}`);
      }
      // An inline box's background is drawn behind its text.
      if (style.gradient) this.report.add('gradient behind inline text');
      const shade = style.background ?? highlight;
      out.push(
        ...this.generated(node, 'before', style, target),
        ...this.runs(node.children, style, target, shade),
        ...this.generated(node, 'after', style, target),
      );
    }
    return out;
  }

  /**
   * `<ruby>`: each `<rt>` puts its text over the base before it (adr/0226); `<rp>` is what a
   * browser without ruby shows, and is left out. A base with no annotation stays plain text.
   */
  rubyRuns(node: ElementNode, style: ComputedStyle, link?: string, highlight?: string): Run[] {
    const out: Run[] = [];
    let base = '';
    for (const child of node.children) {
      if (child.kind === 'element' && child.tag === 'rp') continue;
      if (child.kind === 'element' && child.tag === 'rt') {
        const text = collapseSpaces(textOf(child)).trim();
        const under = collapseSpaces(base).trim();
        base = '';
        if (!under) continue;
        if (!text) {
          out.push(...this.plainRuns(under, style, link, highlight));
          continue;
        }
        const marks = (this.plainRuns(under, style, link, highlight)[0] as { marks?: Marks })
          ?.marks;
        out.push({ r: 'ruby', base: under, text, ...(marks && { marks }) });
        continue;
      }
      base += textOf(child);
    }
    const rest = collapseSpaces(base).trim();
    if (rest) out.push(...this.plainRuns(rest, style, link, highlight));
    return out;
  }

  /** The field an element stands for by its class, when fields are given. */
  classField(element: ElementNode): FieldValue | undefined {
    const fields = this.options.fields;
    if (!fields) return undefined;
    for (const name of words(element.attrs.get('class') ?? '')) {
      const field = fields.classes[name];
      if (field === undefined) continue;
      const value = fields.value(field);
      if (value) return value;
      this.report.add(`field ${field}`);
    }
    return undefined;
  }

  fieldRuns(field: FieldValue, style: ComputedStyle, link?: string, highlight?: string): Run[] {
    if (field.kind === 'text') return this.textPart(field.text, style, link, highlight);
    if (field.kind === 'runningTitle') return [{ r: 'runningTitle', level: field.level }];
    const r = field.kind === 'page' ? 'pageNumber' : 'pageCount';
    return [
      { r, ...(field.format !== undefined && field.format !== '1' && { format: field.format }) },
    ];
  }

  /** Text with `{{name}}` fields in it, when fields are given. */
  textRuns(raw: string, style: ComputedStyle, link?: string, highlight?: string): Run[] {
    const fields = this.options.fields;
    if (!fields || !raw.includes('{{')) return this.plainRuns(raw, style, link, highlight);
    const out: Run[] = [];
    let rest = raw;
    for (;;) {
      const open = rest.indexOf('{{');
      const close = open < 0 ? -1 : rest.indexOf('}}', open + 2);
      if (close < 0) break;
      const name = rest.slice(open + 2, close).trim();
      const value = fields.value(name);
      if (!value) this.report.add(`field ${name}`);
      out.push(...this.plainRuns(rest.slice(0, value ? open : close + 2), style, link, highlight));
      if (value) out.push(...this.fieldRuns(value, style, link, highlight));
      rest = rest.slice(close + 2);
    }
    out.push(...this.plainRuns(rest, style, link, highlight));
    return out;
  }

  /** `string(name)` in a margin box: the running title of the heading level that sets it. */
  stringRuns(name: string): Run[] {
    const level = this.strings.get(name);
    if (level === undefined) {
      this.report.add(`string(${name}) (no h1 to h3 sets it with string-set)`);
      return [];
    }
    return [{ r: 'runningTitle', level }];
  }

  /** Notes the strings a heading sets: `string-set: name content()` on h1 to h3 only. */
  stringSet(element: ElementNode, level: number) {
    const value = this.cascade.declared(element, 'string-set');
    if (!value || value.trim() === 'none') return;
    for (const one of value.split(',')) {
      const [name, ...rest] = words(one.trim());
      const content = rest.join(' ').toLowerCase();
      const plain = content === '' || content === 'content()' || content === 'content(text)';
      if (!name || !plain || level > 3) {
        this.report.add(`string-set: ${one.trim()}${level > 3 ? ' (on h4 to h6)' : ''}`);
        continue;
      }
      const known = this.strings.get(name);
      if (known !== undefined && known !== level) {
        this.report.add(`string-set: ${name} on two heading levels`);
        continue;
      }
      this.strings.set(name, level as 1 | 2 | 3);
    }
  }

  /** The runs of an element's `::before` or `::after` content (adr/0121). */
  generated(
    element: ElementNode,
    which: 'before' | 'after',
    style: ComputedStyle,
    link?: string,
  ): Run[] {
    const raw = this.cascade.pseudoContent(element, which);
    if (raw === undefined) return [];
    const parts = generatedParts(raw);
    if (!parts) {
      this.report.add(`value content: ${raw}`);
      return [];
    }
    const href = element.attrs.get('href')?.trim() ?? '';
    return parts.flatMap((part): Run[] => {
      switch (part.kind) {
        case 'text':
          return this.textPart(part.text, style, link);
        case 'attr':
          return this.textPart(element.attrs.get(part.name) ?? '', style, link);
        case 'leader':
          this.pendingLeader = part.leader;
          return [{ r: 'text', text: '\t' }];
      }
      if (!href.startsWith('#') || !isValidId(href.slice(1))) {
        this.report.add(
          `${part.show === 'page' ? 'target-counter' : 'target-text'} without a link to an ID`,
        );
        return [];
      }
      return [{ r: 'ref', target: href.slice(1), show: part.show }];
    });
  }

  /** A MathML formula as a run, or its text where it is outside the subset, which is reported. */
  mathml(math: ElementNode, style: ComputedStyle, link?: string, highlight?: string): Run[] {
    const read = mathmlToLatex(math);
    if (!read.ok) {
      this.report.add(`MathML: ${read.problem}`);
      return this.textPart(read.text, style, link, highlight);
    }
    return this.formulaRuns(read.latex, read.display, style, link, highlight);
  }

  /** A formula as a run, or its text where it cannot be read, which is reported. */
  formulaRuns(
    latex: string,
    display: boolean,
    style: ComputedStyle,
    link?: string,
    highlight?: string,
  ): Run[] {
    const problem = formulaProblem(latex, 'math');
    if (problem) {
      this.report.add(`formula that cannot be read (${problem.message})`);
      return this.textPart(latex, style, link, highlight);
    }
    if (link) this.report.add('link on a formula');
    const run: Run = { r: 'formula', mode: 'math', latex };
    if (display) this.displayRuns.add(run);
    return [run];
  }

  plainRuns(raw: string, style: ComputedStyle, link?: string, highlight?: string): Run[] {
    const delimiters = this.options.math?.latexDelimiters ?? true;
    if (!delimiters || style.whiteSpace === 'pre' || !mayHoldLatex(raw)) {
      return this.textPart(raw, style, link, highlight);
    }
    return splitLatex(raw).flatMap((piece) =>
      piece.kind === 'text'
        ? this.textPart(piece.text, style, link, highlight)
        : this.formulaRuns(piece.latex, piece.display, style, link, highlight),
    );
  }

  textPart(raw: string, style: ComputedStyle, link?: string, highlight?: string): Run[] {
    let text = style.whiteSpace === 'pre' ? preserveSpaces(raw) : collapseSpaces(raw);
    if (style.textTransform === 'uppercase') text = text.toUpperCase();
    else if (style.textTransform === 'lowercase') text = text.toLowerCase();
    else if (style.textTransform === 'capitalize') {
      let start = true;
      text = Array.from(text)
        .map((char) => {
          const out = start ? char.toUpperCase() : char;
          start = char === ' ' || char === '\n';
          return out;
        })
        .join('');
    }
    if (text === '') return [];
    const marks: Marks = {
      size: round(style.fontSize),
      bold: style.bold,
      ...(style.italic && { italic: true }),
      ...(style.underline && { underline: true }),
      ...(style.strike && { strike: true }),
      ...(style.script && { script: style.script }),
      color: style.color,
      ...(style.fontFamily !== undefined && { font: this.fontId(style.fontFamily) }),
      ...(style.letterSpacing !== 0 && { letterSpacing: style.letterSpacing }),
      ...(link && { link }),
      ...(highlight && { highlight }),
    };
    if (style.whiteSpace !== 'pre') return [{ r: 'text', text, marks }];
    const out: Run[] = [];
    text.split('\n').forEach((line, i) => {
      if (i > 0) out.push({ r: 'break' });
      if (line) out.push({ r: 'text', text: line, marks });
    });
    return out;
  }

  /** Drops spaces at the start and end of a paragraph and doubled spaces between runs. */
  trim(runs: Run[]): Run[] {
    const out: Run[] = [];
    let spaceBefore = true;
    for (const run of runs) {
      if (run.r === 'break') {
        const last = out.at(-1);
        if (last?.r === 'text' && last.text.endsWith(' ')) last.text = last.text.slice(0, -1);
        out.push(run);
        spaceBefore = true;
        continue;
      }
      if (run.r !== 'text') {
        out.push(run);
        spaceBefore = false;
        continue;
      }
      let text = run.text;
      if (spaceBefore && text.startsWith(' ')) text = text.slice(1);
      if (text === '') continue;
      out.push({ ...run, text });
      spaceBefore = text.endsWith(' ');
    }
    const last = out.at(-1);
    if (last?.r === 'text' && last.text.endsWith(' ')) {
      last.text = last.text.slice(0, -1);
      if (last.text === '') out.pop();
    }
    while (out.at(-1)?.r === 'break' && out.length > 0) out.pop();
    return out.filter((run) => run.r !== 'text' || run.text !== '');
  }

  paragraphFormat(style: ComputedStyle): ParagraphFormat {
    return {
      ...(style.textAlign !== 'start' && { align: style.textAlign }),
      ...(lineHeightOf(style.lineHeight) !== BASE_STYLE.lineHeight && {
        lineHeight: lineHeightOf(style.lineHeight),
      }),
      ...(style.direction === 'rtl' && { direction: 'rtl' }),
    };
  }

  /** Set once a `data-toc` marker has taken the table of contents. */
  tocPlaced = false;

  /** The table of contents' blocks: its title, if any, then the list. */
  tocItems(style: ComputedStyle): Block[] {
    const toc = this.options.toc;
    if (!toc) return [];
    // The title is set larger and bold, the lines in the text's own size, with a line's gap after.
    const size = style.fontSize;
    const heading = toc.title?.trim()
      ? this.paragraph([{ r: 'text', text: toc.title.trim() }], {
          ...style,
          fontSize: round(size * 1.4),
          bold: true,
        })
      : undefined;
    const title =
      heading &&
      ({
        ...heading,
        paragraph: {
          ...(heading as { paragraph?: object }).paragraph,
          spaceAfter: round(size * 0.6),
        },
      } as Block);
    // The engine sets the entries in a style named `toc`, when there is one: the text's size and colour.
    // Entries get at least 1.5 lines of room, so that a contents list reads as a list.
    this.namedStyles.set('toc', {
      name: 'toc',
      style: {
        ...BASE_STYLE,
        size: round(size),
        lineHeight: lineHeightOf(Math.max(style.lineHeight, 1.5)),
        ...(style.color !== '#000000' && { color: style.color }),
      },
    });
    const list = { id: this.id('toc'), t: 'toc', levels: [...toc.levels] } as Block;
    // A contents list must stand in the body itself, so the gap after it is an empty box.
    const gap = {
      id: this.id('s'),
      t: 'stack',
      children: [],
      padding: box([round(size * 1.5), 0, 0, 0]),
    } as Block;
    return title ? [title, list, gap] : [list, gap];
  }

  /** Whether a heading of `level` with these runs gets a bookmark: the level is asked for, and it has text. */
  bookmarked(level: number, runs: readonly Run[]): boolean {
    if (!this.options.bookmarks?.includes(level)) return false;
    return runs.some((run) => run.r === 'text' && run.text.trim() !== '');
  }

  paragraph(
    runs: Run[],
    style: ComputedStyle,
    element?: ElementNode,
    level?: 1 | 2 | 3 | 4 | 5 | 6,
    list?: ListStyle,
  ): Block | undefined {
    const trimmed = this.trim(runs);
    if (trimmed.length === 0 && !list) return undefined;
    const leader = this.pendingLeader;
    this.pendingLeader = undefined;
    const tabbed =
      leader !== undefined && trimmed.some((run) => run.r === 'text' && run.text.includes('\t'));
    const paragraph = {
      ...this.paragraphFormat(style),
      ...(list && { list }),
      // A leader runs to the end of the line, where what follows it stands (adr/0121).
      ...(tabbed && { tabStops: [{ position: LEADER_STOP, kind: 'right' as const, leader }] }),
    };
    // The paragraph's own size, colour and weight go in a named style, so that list markers follow
    // them; runs keep only what differs.
    const base = { size: round(style.fontSize), color: style.color, bold: style.bold };
    const relative = trimmed.map((run) => {
      if (run.r !== 'text' || !run.marks) return run;
      const marks: Marks = { ...run.marks };
      if (marks.size === base.size) delete marks.size;
      if (marks.color === base.color) delete marks.color;
      if (marks.bold === base.bold) delete marks.bold;
      else if (marks.bold === false) marks.bold = false;
      const { marks: _, ...rest } = run;
      return Object.keys(marks).length > 0 ? { ...rest, marks } : rest;
    });
    return {
      id: this.id(level ? 'h' : 'p', element),
      t: level ? 'heading' : 'paragraph',
      ...(level && { level }),
      ...(level && this.bookmarked(level, trimmed) && { bookmark: true }),
      style: this.styleName(base),
      runs: relative,
      ...(Object.keys(paragraph).length > 0 && { paragraph }),
      // CSS and the engine both keep two lines by default.
      ...(style.orphans !== 2 && { orphans: style.orphans }),
      ...(style.widows !== 2 && { widows: style.widows }),
    } as Block;
  }

  /** A formula block from one formula run; anything else (text it fell back to) is a paragraph. */
  formulaBlock(runs: Run[], style: ComputedStyle, element: ElementNode): Block | undefined {
    const [run] = runs;
    if (runs.length !== 1 || run?.r !== 'formula') return this.paragraph(runs, style, element);
    const base = { size: round(style.fontSize), color: style.color, bold: false };
    return {
      id: this.id('f', element),
      t: 'formula',
      style: this.styleName(base),
      mode: run.mode,
      latex: run.latex,
      display: 'block',
    } as Block;
  }

  // Images ---------------------------------------------------------------------------------

  /** The asset an image element shows, or undefined after reporting why there is none. */
  imageSource(img: ElementNode): { kind: 'asset'; assetId: string } | undefined {
    const src = (img.attrs.get('src') ?? '').trim();
    const id = src.startsWith(ASSET_PREFIX)
      ? src.slice(ASSET_PREFIX.length)
      : src
        ? this.options.images?.(src)
        : undefined;
    if (id !== undefined && isAssetId(id)) return { kind: 'asset', assetId: id };
    const colon = src.indexOf(':');
    this.report.add(
      src === ''
        ? 'image without a source'
        : `image source ${colon > 0 ? src.slice(0, colon + 1) : 'path'}`,
    );
    return undefined;
  }

  /** A length from a width or height attribute (pixels) or the matching CSS value. */
  /**
   * `<pageloom-qr value>` and `<pageloom-barcode value symbology>`: a QR code or barcode block
   * (adr/0107), standing on its own line like an image.
   */
  codeBlock(node: ElementNode, alt: string | undefined): Block | undefined {
    const value = node.attrs.get('value') ?? '';
    if (value === '') {
      this.report.add(`${node.tag} without a value`);
      return undefined;
    }
    const symbology = node.attrs.get('symbology');
    const qr = node.tag === 'pageloom-qr';
    return {
      id: this.id(qr ? 'q' : 'b', node),
      t: qr ? 'qr' : 'barcode',
      value,
      ...(!qr && symbology !== undefined && { symbology }),
      ...(alt && { alt }),
    } as Block;
  }

  imageSize(img: ElementNode, name: 'width' | 'height'): number | undefined {
    const css = this.style(img)[name];
    if (typeof css === 'number') return round(css);
    const attr = Number(img.attrs.get(name));
    return Number.isFinite(attr) && attr > 0 ? round(attr * 0.75) : undefined;
  }

  imageRun(img: ElementNode): Run | undefined {
    const source = this.imageSource(img);
    if (!source) return undefined;
    const height = this.imageSize(img, 'height');
    if (height === undefined) {
      this.report.add('inline image without a height');
      return undefined;
    }
    return { r: 'image', source, height };
  }

  onlyImages(nodes: Node[]): boolean {
    let images = 0;
    for (const node of nodes) {
      if (node.kind === 'text') {
        if (collapseSpaces(node.text).trim() !== '') return false;
      } else if (
        (node.tag === 'img' || CODE_TAGS.has(node.tag)) &&
        this.style(node).display !== 'none'
      )
        images += 1;
      else if (this.style(node).display !== 'none') return false;
    }
    return images > 0;
  }

  /** Images alone on their lines become image blocks, placed by the text alignment around them. */
  imageBlocks(nodes: Node[], style: ComputedStyle): Item[] {
    const items: Item[] = [];
    for (const node of nodes) {
      if (node.kind !== 'element') continue;
      const alt = node.attrs.get('alt');
      const x = style.textAlign === 'justify' ? 'start' : style.textAlign;
      const own = this.style(node);
      let image: Block;
      if (CODE_TAGS.has(node.tag)) {
        const code = this.codeBlock(node, alt);
        if (!code) continue;
        image = code;
      } else {
        if (node.tag !== 'img') continue;
        const source = this.imageSource(node);
        if (!source) continue;
        image = {
          id: this.id('i', node),
          t: 'image',
          source,
          align: { x, y: 'start' },
          ...(alt && { alt }),
          ...this.corner(own),
          ...fadeOf(own),
        } as Block;
      }
      // A width makes the picture that wide (it is never set larger than its pixels).
      const width = this.imageSize(node, 'width') ?? percentWidth(this.style(node));
      // In a row of that width, with empty growing stacks beside it to centre it or set it at the end.
      const spacer = () => ({ id: this.id('g'), t: 'stack', children: [] }) as unknown as Block;
      const before = x === 'center' || x === 'end';
      const after = x === 'center';
      const block =
        width === undefined
          ? image
          : ({
              id: this.id('r'),
              t: 'row',
              children: [...(before ? [spacer()] : []), image, ...(after ? [spacer()] : [])],
              widths: [...(before ? ['fill'] : []), width, ...(after ? ['fill'] : [])],
            } as unknown as Block);
      items.push({ block, margin: this.style(node).margin });
    }
    return items;
  }

  // Block content --------------------------------------------------------------------------

  /** The blocks for the children of an element, with inline runs gathered into paragraphs. */
  flow(element: ElementNode, style: ComputedStyle, listLevel = 0): Item[] {
    const items: Item[] = [];
    let inline: Node[] = [];
    const flush = () => {
      const row = this.inlineBlocks(inline, style);
      if (row) items.push(row);
      else if (this.onlyImages(inline)) items.push(...this.imageBlocks(inline, style));
      else {
        const block = this.paragraph(this.runs(inline, style), style);
        if (block) items.push({ block, margin: [0, 0, 0, 0] });
      }
      inline = [];
    };
    for (const child of element.children) {
      if (!this.isBlockLevel(child)) {
        inline.push(child);
        continue;
      }
      if (this.outOfFlow(child as ElementNode) || this.takeRunning(child as ElementNode)) continue;
      flush();
      // `break-before: avoid` keeps the block before with this one.
      const previous = items.at(-1);
      if (previous && this.style(child as ElementNode).breakBefore === 'avoid') {
        previous.block = { ...previous.block, keepWithNext: true } as Block;
      }
      items.push(...this.block(child as ElementNode, listLevel));
    }
    flush();
    return items;
  }

  /** The items for one block-level element. */
  block(element: ElementNode, listLevel: number, sized = false): Item[] {
    const style = this.style(element);
    const margin = style.margin;
    const flowOptions = {
      ...(style.breakBefore && style.breakBefore !== 'avoid' && { breakBefore: style.breakBefore }),
      ...(style.breakAfter && style.breakAfter !== 'avoid' && { breakAfter: style.breakAfter }),
      ...(style.breakAfter === 'avoid' && { keepWithNext: true }),
      ...(style.breakInside && { keepTogether: true }),
    };
    const one = (block: Block | undefined): Item[] =>
      block ? [{ block: { ...block, ...flowOptions } as Block, margin }] : [];

    if (!sized && style.width !== undefined && style.display !== 'table') {
      this.report.add('property width (outside a row or table)');
    }
    if (!sized && style.height !== undefined) {
      this.report.add('property height (outside an image or a positioned box)');
    }
    if (TABLE_DISPLAYS.has(style.display)) {
      this.report.add(`value display: ${style.display} (outside a table)`);
      return this.flow(element, style, listLevel);
    }
    if (this.options.toc?.position === 'marker' && element.attrs.has('data-toc')) {
      this.tocPlaced = true;
      return this.tocItems(style).map((block) => ({ block, margin }));
    }
    if (element.tag === 'hr') {
      return this.faded(one({ id: this.id('hr', element), t: 'horizontalRule' } as Block), style);
    }
    if (style.display === 'table') return this.faded(one(this.table(element)), style);
    if (element.tag === 'ul' || element.tag === 'ol') {
      return this.faded(this.list(element, style, listLevel), style);
    }
    if (style.display === 'flex') return one(this.flex(element, style));

    const level = HEADINGS[element.tag];
    const allInline = element.children.every((child) => !this.isBlockLevel(child));
    if (allInline && this.onlyImages(element.children) && !hasBox(style)) {
      const images = this.imageBlocks(element.children, style);
      return images.map((item, i) => ({
        block: i === 0 ? ({ ...item.block, ...flowOptions } as Block) : item.block,
        margin: [
          i === 0 ? margin[0] : 0,
          margin[1],
          i === images.length - 1 ? margin[2] : 0,
          margin[3],
        ],
      }));
    }
    const row = allInline ? this.inlineBlocks(element.children, style) : undefined;
    if (row) {
      if (!hasBox(style)) return one(row.block);
      return one(this.container('stack', element, style, [row.block]));
    }
    if (element.tag === 'math') {
      return one(this.formulaBlock(this.mathml(element, style), style, element));
    }
    const latex = element.attrs.get('data-latex');
    if (latex !== undefined && !level) {
      // A block-level element with LaTeX is a formula on its own line.
      return one(this.formulaBlock(this.formulaRuns(latex, true, style), style, element));
    }
    if (level) this.stringSet(element, level);
    if (allInline) {
      const runs = [
        ...this.generated(element, 'before', style),
        ...this.runs(element.children, style),
        ...this.generated(element, 'after', style),
      ];
      const alone = this.trim([...runs]);
      if (!level && alone.length === 1 && alone[0] && this.displayRuns.has(alone[0])) {
        return one(this.formulaBlock(alone, style, element));
      }
      const paragraph = this.paragraph(runs, style, element, level);
      if (!hasBox(style)) return one(paragraph);
      return one(this.container('stack', element, style, paragraph ? [paragraph] : []));
    }
    if (level) this.report.add(`block content in ${element.tag}`);
    const children = this.assemble(this.flow(element, style, listLevel));
    if (!hasBox(style)) {
      // No box of its own: its children stand in the parent's flow, with its margins outside them.
      if (children.length === 0) return [];
      return children.map((block, i) => ({
        block: i === 0 ? ({ ...block, ...flowOptions } as Block) : block,
        margin: [
          i === 0 ? margin[0] : 0,
          margin[1],
          i === children.length - 1 ? margin[2] : 0,
          margin[3],
        ],
      }));
    }
    return one(this.container('stack', element, style, children));
  }

  /** Blocks that cannot take an opacity themselves, in a stack that does. */
  faded(items: Item[], style: ComputedStyle): Item[] {
    if (style.opacity >= 1 || items.length === 0) return items;
    const blocks = items.map((item) => item.block);
    const stack = { id: this.id('s'), t: 'stack', children: blocks, ...fadeOf(style) } as Block;
    return [{ block: stack, margin: style.margin }];
  }

  container(
    t: 'stack' | 'row',
    element: ElementNode,
    style: ComputedStyle,
    children: Block[],
    extra: { widths?: Width[]; gap?: number } = {},
  ): Block | undefined {
    if (children.length === 0 && !hasBox(style)) return undefined;
    const border = borderOf(style);
    // A box's border sits inside its padding in our model, as in CSS with border-box.
    return {
      id: this.id(t === 'row' ? 'r' : 's', element),
      t,
      children:
        children.length > 0
          ? children
          : [{ id: this.id('p'), t: 'paragraph', style: BASE, runs: [] } as Block],
      ...(style.padding.some((n) => n !== 0) && { padding: box(style.padding) }),
      ...(fillOf(style) && { background: fillOf(style) }),
      ...(border && { border }),
      ...this.corner(style),
      ...fadeOf(style),
      ...extra,
    } as Block;
  }

  /**
   * A box's corner radius, where the model can draw it: one radius for every corner, and the same
   * border on every side (adr/0090). A percentage needs the box's size, known in a frame only.
   */
  corner(style: ComputedStyle, frame?: { w: number; h: number }): { cornerRadius?: number } {
    if (style.radius.every((c) => c === 0)) return {};
    if (frame && frame.w !== frame.h && style.radius.some((c) => typeof c === 'string')) {
      this.report.add('elliptical corners (as round ones)');
    }
    const radii = style.radius.map((c) =>
      typeof c === 'number'
        ? c
        : frame && (Number(c.slice(0, -1)) / 100) * Math.min(frame.w, frame.h),
    );
    if (radii.some((r) => r === undefined)) {
      this.report.add('percentage corner radius on a box in the flow');
      return {};
    }
    const largest = Math.max(...(radii as number[]));
    if (radii.some((r) => r !== largest))
      this.report.add('corners with different radii (as the largest)');
    const sides = style.border.map((edge) => JSON.stringify(edge ?? null));
    if (sides.some((side) => side !== sides[0])) {
      this.report.add('rounded corners with border sides that differ (as square corners)');
      return {};
    }
    return largest > 0 ? { cornerRadius: round(largest) } : {};
  }

  flex(element: ElementNode, style: ComputedStyle): Block | undefined {
    if (style.flexDirection === 'column') {
      const children = this.assemble(this.flow(element, style));
      return this.container('stack', element, style, children);
    }
    const children: Block[] = [];
    const widths: Width[] = [];
    for (const child of element.children) {
      if (child.kind === 'text') {
        if (collapseSpaces(child.text).trim() !== '') this.report.add('text in a flex container');
        continue;
      }
      const childStyle = this.style(child);
      if (childStyle.display === 'none' || this.outOfFlow(child) || this.takeRunning(child))
        continue;
      // A flex item is a block of its own, inline or not, with its own text-align and box.
      const items = this.onlyImages([child])
        ? this.imageBlocks([child], style)
        : this.classField(child)
          ? [
              {
                block: this.paragraph(this.runs([child], style), childStyle),
                margin: childStyle.margin,
              },
            ]
          : this.block(child, 0, true);
      const blocks = this.assemble(items.filter((i): i is Item => i.block !== undefined));
      const block =
        blocks.length === 1
          ? blocks[0]
          : blocks.length > 1
            ? ({ id: this.id('s'), t: 'stack', children: blocks } as Block)
            : undefined;
      if (!block) continue;
      children.push(block);
      // Items take their content's width unless they grow; growing items share the rest equally.
      if (childStyle.flexGrow > 0 && childStyle.flexGrow !== 1) {
        this.report.add('value flex-grow (other than 0 or 1)');
      }
      widths.push(widthOf(childStyle) ?? (childStyle.flexGrow > 0 ? 'fill' : 'auto'));
    }
    // space-between, space-around and the end and center packings: empty growing items take the room.
    const justify = style.justifyContent;
    const spacer = (): Block =>
      ({ id: this.id('g'), t: 'stack', children: [] }) as unknown as Block;
    const grows = widths.some((w) => w === 'fill');
    if (!grows && children.length > 0 && justify !== 'normal' && !justify.includes('start')) {
      const at: number[] =
        justify === 'space-between'
          ? children.slice(1).map((_, i) => i + 1)
          : justify === 'center' || justify.startsWith('space-')
            ? [0, children.length]
            : justify === 'flex-end' || justify === 'end'
              ? [0]
              : [];
      for (const index of [...at].reverse()) {
        children.splice(index, 0, spacer());
        widths.splice(index, 0, 'fill');
      }
    }
    return this.container('row', element, style, children, {
      ...(widths.some((w) => w !== 'fill') && { widths }),
      ...(style.gap > 0 && { gap: style.gap }),
    });
  }

  /**
   * Inline-block boxes with nothing but white space between them: a row of boxes as wide as their
   * content or their `width`, packed by the parent's `text-align`.
   */
  inlineBlocks(nodes: Node[], style: ComputedStyle): Item | undefined {
    const boxes = nodes.filter(
      (n): n is ElementNode => n.kind === 'element' && this.style(n).display !== 'none',
    );
    if (boxes.length === 0) return undefined;
    if (boxes.some((n) => this.style(n).display !== 'inline-block')) return undefined;
    if (nodes.some((n) => n.kind === 'text' && collapseSpaces(n.text).trim() !== ''))
      return undefined;
    const children: Block[] = [];
    const widths: Width[] = [];
    for (const element of boxes) {
      const boxStyle = this.style(element);
      const blocks = this.assemble(this.block(element, 0, true));
      if (blocks.length === 0) continue;
      children.push(
        blocks.length === 1
          ? (blocks[0] as Block)
          : ({ id: this.id('s'), t: 'stack', children: blocks } as Block),
      );
      widths.push(widthOf(boxStyle) ?? 'auto');
      if (boxes.length > 1 && boxStyle.verticalAlign !== 'top') {
        this.report.add(`value vertical-align: ${boxStyle.verticalAlign} (inline-block, as top)`);
      }
    }
    if (children.length === 0) return undefined;
    // The white space between boxes is drawn as one space of the parent's font.
    const first = nodes.indexOf(boxes[0] as Node);
    const last = nodes.indexOf(boxes.at(-1) as Node);
    const spaced = nodes.slice(first, last).some((n) => n.kind === 'text' && n.text !== '');
    const gap = spaced ? round(SPACE_ADVANCE * style.fontSize) : 0;
    if (style.textAlign === 'center' || style.textAlign === 'end') {
      const spacer = (): Block =>
        ({ id: this.id('g'), t: 'stack', children: [] }) as unknown as Block;
      children.unshift(spacer());
      widths.unshift('fill');
      if (style.textAlign === 'center') {
        children.push(spacer());
        widths.push('fill');
      }
    } else {
      // Room left over stays at the end of the line.
      children.push({ id: this.id('g'), t: 'stack', children: [] } as unknown as Block);
      widths.push('fill');
    }
    const row = {
      id: this.id('r'),
      t: 'row',
      children,
      widths,
      ...(gap > 0 && { gap }),
    } as Block;
    return { block: row, margin: [0, 0, 0, 0] };
  }

  /** The nearest positioned ancestor below the body, which holds an absolutely positioned box. */
  positionedAncestor(element: ElementNode): boolean {
    for (let at = element.parent; at; at = at.parent) {
      if (at.tag === 'body' || at.tag === 'html') return false;
      if (this.style(at).position !== 'static') return true;
    }
    return false;
  }

  /**
   * Takes an absolutely positioned or fixed box out of the flow, to stand on the page once its size
   * is known. Boxes that cannot be placed from what the converter knows stay in the flow.
   */
  outOfFlow(element: ElementNode): boolean {
    const style = this.style(element);
    if (style.position !== 'absolute' && style.position !== 'fixed') return false;
    const [top, , bottom] = style.inset;
    if (style.position === 'absolute' && this.positionedAncestor(element)) {
      this.report.add('position: absolute inside a positioned box (kept in the flow)');
      return false;
    }
    if (top === undefined && (bottom === undefined || style.height === undefined)) {
      this.report.add(
        `position: ${style.position} without top, or bottom and height (kept in the flow)`,
      );
      return false;
    }
    const items = this.block(element, 0, true).map((item) => ({
      ...item,
      margin: [0, 0, 0, 0] as Item['margin'],
    }));
    const blocks = this.assemble(items);
    if (blocks.length === 0) return true;
    const block =
      blocks.length === 1
        ? (blocks[0] as Block)
        : ({ id: this.id('s'), t: 'stack', children: blocks } as Block);
    const placed = hoistFlow(block, this.report) as Block & Record<string, unknown>;
    for (const key of FLOW_KEYS) {
      if (placed[key] === undefined) continue;
      this.report.add(`page break rule on a positioned box (${key})`);
      delete placed[key];
    }
    const empty =
      textOf(element).trim() === '' && !element.children.some((n) => n.kind === 'element');
    this.positioned.push({ style, block: placed, empty });
    return true;
  }

  /**
   * The positioned boxes as underlay (negative z-index) and overlay items. Their containing block is
   * the page area: of the first page for `absolute`, of every page for `fixed`.
   */
  layers(
    pageArea: Frame,
    firstArea: Frame,
    body: ComputedStyle,
  ): { underlay: PageItem[]; overlay: PageItem[] } {
    const underlay: PageItem[] = [];
    const overlay: PageItem[] = [];
    const sorted = [...this.positioned].sort((a, b) => a.style.zIndex - b.style.zIndex);
    for (const { style, block, empty } of sorted) {
      const area = style.position === 'fixed' ? pageArea : firstArea;
      const [top, right, bottom, left] = style.inset.map((inset, i) =>
        inset === undefined
          ? undefined
          : typeof inset === 'number'
            ? inset
            : (Number.parseFloat(inset) / 100) * (i % 2 === 0 ? area.h : area.w),
      );
      const [mt, mr, mb, ml] = style.margin;
      const given = style.width;
      const width =
        given === undefined
          ? undefined
          : outerWidth(
              style,
              typeof given === 'number' ? given : (Number.parseFloat(given) / 100) * area.w,
            );
      const height = style.height === undefined ? undefined : outerHeight(style, style.height);
      // Without left or right the box keeps its place in the flow across: the body's content edge.
      const inside = (i: number) => (body.margin[i] ?? 0) + (body.padding[i] ?? 0);
      const start = left ?? (right === undefined ? inside(3) : undefined);
      const end = right ?? (left === undefined ? inside(1) : undefined);
      const room = Math.max(0, area.w - (start ?? 0) - (end ?? 0) - ml - mr);
      const w = width ?? room;
      const x = start !== undefined ? area.x + start + ml : area.x + area.w - (end ?? 0) - mr - w;
      const y =
        top !== undefined
          ? area.y + top + mt
          : area.y + area.h - (bottom ?? 0) - mb - (height ?? 0);
      const h = height ?? Math.max(1, area.y + area.h - y);
      // A box without a width is as wide as its content (shrink to fit), against the side it names.
      const stretched = width !== undefined || (start !== undefined && end !== undefined);
      const spacer = () => ({ id: this.id('g'), t: 'stack', children: [] }) as unknown as Block;
      const frame = { x: round(x), y: round(y), w: round(w), h: round(h) };
      if (empty && stretched && height !== undefined) {
        // An empty box of a set size, such as a frame around the page: a rectangle as big as the box.
        const pages = style.position === 'fixed' ? 'all' : 'first';
        const item = { ...this.rectangle(block.id, style, frame), pages } as PageItem;
        (style.zIndex < 0 ? underlay : overlay).push(item);
        continue;
      }
      const placed: Block = stretched
        ? block
        : ({
            id: this.id('r'),
            t: 'row',
            children: start !== undefined ? [block, spacer()] : [spacer(), block],
            widths: start !== undefined ? ['auto', 'fill'] : ['fill', 'auto'],
          } as Block);
      const item: PageItem = {
        frame,
        block: placed,
        pages: style.position === 'fixed' ? 'all' : 'first',
      };
      (style.zIndex < 0 ? underlay : overlay).push(item);
    }
    return { underlay, overlay };
  }

  /** Takes an element with `position: running(name)` out of the flow, for margin boxes to show. */
  takeRunning(element: ElementNode): boolean {
    const name = this.style(element).running;
    if (name === undefined) return false;
    if (!this.running.has(name)) {
      const items = this.block(element, 0, true).map((item) => ({
        ...item,
        margin: [0, 0, 0, 0] as Item['margin'],
      }));
      const blocks = this.assemble(items).map((block) => {
        const placed = hoistFlow(block, this.report) as Block & Record<string, unknown>;
        for (const key of FLOW_KEYS) delete placed[key];
        return placed;
      });
      this.running.set(name, blocks);
    }
    return true;
  }

  /**
   * The blocks of an edge's margin boxes on some pages: `right` for odd pages, `left` for even ones and
   * `first` for the first, which is a right page. More specific rules win: :first, then a side.
   */
  marginBlocks(
    edge: 'top' | 'bottom',
    pages: 'right' | 'left' | 'first',
    root: ComputedStyle,
  ): { blocks: Block[]; height: number } | undefined {
    const side = pages === 'left' ? 'left' : 'right';
    const applies = (box: MarginBox) =>
      (!box.first || pages === 'first') && (box.side === undefined || box.side === side);
    const rank = (box: MarginBox) => (box.first ? 2 : box.side ? 1 : 0);
    const sides = ['left', 'center', 'right'] as const;
    const aligns = { left: 'start', center: 'center', right: 'end' } as const;
    let height = 0;
    const cells = sides.map((side) => {
      const name = `${edge}-${side}`;
      const declarations = this.cascade.marginBoxes
        .filter((box) => box.name === name && applies(box))
        .sort((a, b) => rank(a) - rank(b))
        .flatMap((box) => box.declarations);
      const content = [
        ...declarations.filter((d) => d.property === 'content' && !d.important),
        ...declarations.filter((d) => d.property === 'content' && d.important),
      ].at(-1);
      if (!content) return undefined;
      const parts = contentParts(content.value);
      if (!parts) {
        this.report.add(`value content: ${content.value}`);
        return undefined;
      }
      if (parts.length === 0) return undefined;
      const style = this.cascade.marginStyle(declarations, root, aligns[side]);
      height = Math.max(height, style.fontSize * style.lineHeight);
      const element = parts.find((part) => part.kind === 'element');
      if (element) {
        if (parts.length > 1) this.report.add('element() with other content in a margin box');
        const blocks = this.running.get(element.name);
        if (!blocks) {
          this.report.add(`running element ${element.name} (none in the document)`);
          return undefined;
        }
        const copies = blocks.map((block) => this.renamed(block));
        return copies.length === 1
          ? (copies[0] as Block)
          : ({ id: this.id('s'), t: 'stack', children: copies } as Block);
      }
      const runs = parts.flatMap((part): Run[] =>
        part.kind === 'text'
          ? this.textRuns(part.text, style)
          : part.kind === 'string'
            ? this.stringRuns(part.name)
            : part.kind === 'element'
              ? []
              : [
                  {
                    r: part.kind === 'page' ? 'pageNumber' : 'pageCount',
                    ...(part.format !== '1' && { format: part.format }),
                  },
                ],
      );
      return this.paragraph(runs, style);
    });
    const shown = cells.filter((cell): cell is Block => cell !== undefined);
    if (shown.length === 0) return undefined;
    if (shown.length === 1) return { blocks: shown, height };
    // Each box has a third of the width, as the boxes of an edge do when all three are given.
    const spacer = () => ({ id: this.id('g'), t: 'stack', children: [] }) as unknown as Block;
    const row = {
      id: this.id('r'),
      t: 'row',
      children: cells.map((cell) => cell ?? spacer()),
    } as Block;
    return { blocks: [row], height };
  }

  /** A copy of a block with new IDs, so that it can stand in several headers or footers. */
  renamed(block: Block): Block {
    const visit = (value: unknown): unknown => {
      if (Array.isArray(value)) return value.map(visit);
      if (value === null || typeof value !== 'object') return value;
      const out = Object.fromEntries(Object.entries(value).map(([k, v]) => [k, visit(v)]));
      if (typeof out.id === 'string' && typeof out.t === 'string') {
        out.id = this.id('c');
      }
      return out;
    };
    return visit(block) as Block;
  }

  /** A rectangle filling a frame, its border drawn inside the frame as CSS draws it. */
  rectangle(id: string, style: ComputedStyle, frame: Frame): { frame: Frame; block: Block } {
    const edges = style.border.filter((edge): edge is Edge => edge !== undefined);
    const same =
      edges.length === 4 &&
      edges.every((e) => e.width === edges[0]?.width && e.color === edges[0]?.color);
    if (edges.length > 0 && !same)
      this.report.add('border sides that differ on an empty positioned box');
    const edge = same ? edges[0] : undefined;
    const half = (edge?.width ?? 0) / 2;
    // The outline runs through the middle of the border, so its corners are half a line smaller.
    const { cornerRadius } = edges.length === 0 || same ? this.corner(style, frame) : {};
    const inner = cornerRadius === undefined ? 0 : round(Math.max(0, cornerRadius - half));
    return {
      frame: {
        x: round(frame.x + half),
        y: round(frame.y + half),
        w: round(frame.w - 2 * half),
        h: round(frame.h - 2 * half),
      },
      block: {
        id,
        t: 'shape',
        kind: 'rect',
        ...(fillOf(style) && { fill: fillOf(style) }),
        ...(edge && { stroke: solid(edge) }),
        ...(inner > 0 && { cornerRadius: inner }),
        ...fadeOf(style),
      } as Block,
    };
  }

  list(element: ElementNode, style: ComputedStyle, level: number): Item[] {
    const ordered = element.tag === 'ol';
    if (level >= LIST_LEVELS) this.report.add('lists nested deeper than 6');
    const startAttr = Number(element.attrs.get('start'));
    const items: Item[] = [];
    let first = true;
    for (const child of element.children) {
      if (child.kind === 'text') continue;
      const childStyle = this.style(child);
      if (childStyle.display === 'none') continue;
      if (child.tag !== 'li') {
        items.push(...this.block(child, level));
        continue;
      }
      const type = childStyle.listStyleType;
      const kind = type === 'decimal' ? 'number' : 'bullet';
      if (type === 'none' || type === 'circle' || type === 'square') {
        this.report.add(`value list-style-type: ${type}`);
      }
      const list: ListStyle = {
        kind: ordered && type !== 'disc' ? 'number' : kind,
        level: Math.min(level, LIST_LEVELS - 1),
        ...(first &&
          ordered &&
          Number.isInteger(startAttr) &&
          startAttr >= 0 && { start: startAttr }),
      };
      first = false;
      // The item's own text is the list paragraph; nested lists and blocks follow it.
      const inline = child.children.filter((n) => !this.isBlockLevel(n));
      const blocks = child.children.filter((n) => this.isBlockLevel(n)) as ElementNode[];
      const block = this.paragraph(
        this.runs(inline, childStyle),
        childStyle,
        child,
        undefined,
        list,
      );
      if (block) items.push({ block, margin: [0, 0, 0, 0] });
      for (const nested of blocks) {
        const nestedLevel = nested.tag === 'ul' || nested.tag === 'ol' ? level + 1 : level;
        const nestedItems = this.block(nested, nestedLevel);
        // Nested lists sit tight under their item.
        if (nestedLevel > level) for (const item of nestedItems) item.margin = [0, 0, 0, 0];
        items.push(...nestedItems);
      }
    }
    if (items.length === 0) return [];
    const [top, right, bottom, left] = style.margin;
    const firstItem = items[0] as Item;
    const lastItem = items.at(-1) as Item;
    firstItem.margin = [Math.max(firstItem.margin[0], top), right, firstItem.margin[2], left];
    lastItem.margin = [lastItem.margin[0], right, Math.max(lastItem.margin[2], bottom), left];
    return items;
  }

  table(element: ElementNode): Block | undefined {
    const groups: { rows: ElementNode[]; header: boolean; footer: boolean }[] = [];
    for (const child of element.children) {
      if (child.kind === 'text') continue;
      const display = this.style(child).display;
      if (display === 'table-row') groups.push({ rows: [child], header: false, footer: false });
      else if (display.endsWith('-group')) {
        groups.push({
          rows: child.children.filter(
            (n): n is ElementNode => n.kind === 'element' && this.style(n).display === 'table-row',
          ),
          header: display === 'table-header-group',
          footer: display === 'table-footer-group',
        });
      } else if (child.tag === 'caption') this.report.add('element caption');
      else if (display !== 'none') this.report.add(`element ${child.tag} in a table`);
    }
    // Header groups first and footer groups last, as browsers place them.
    const ordered = [
      ...groups.filter((g) => g.header),
      ...groups.filter((g) => !g.header && !g.footer),
      ...groups.filter((g) => g.footer),
    ];
    const headerRows = ordered.filter((g) => g.header).reduce((n, g) => n + g.rows.length, 0);
    const rowElements = ordered.flatMap((g) => g.rows);
    if (rowElements.length === 0) return undefined;

    const grid: (TableCell | null | undefined)[][] = rowElements.map(() => []);
    const widths: (Width | undefined)[] = [];
    const chars: number[] = [];
    rowElements.forEach((tr, r) => {
      let c = 0;
      for (const td of tr.children) {
        if (td.kind === 'text') continue;
        const cellStyle = this.style(td);
        if (cellStyle.display !== 'table-cell') continue;
        const row = grid[r] as (TableCell | null | undefined)[];
        while (row[c] !== undefined) c += 1;
        const span = (name: string, most: number) => {
          const n = Number(td.attrs.get(name) ?? '1');
          return Number.isInteger(n) && n >= 1 ? Math.min(n, most) : 1;
        };
        const colspan = span('colspan', 1000);
        const rowspan = span('rowspan', rowElements.length - r);
        const cell = this.cell(td, cellStyle, r < headerRows);
        if (colspan > 1) cell.colspan = colspan;
        if (rowspan > 1) cell.rowspan = rowspan;
        for (let dr = 0; dr < rowspan; dr += 1)
          for (let dc = 0; dc < colspan; dc += 1)
            (grid[r + dr] as (TableCell | null | undefined)[])[c + dc] = null;
        row[c] = cell;
        if (colspan === 1) {
          chars[c] = Math.max(chars[c] ?? 0, collapseSpaces(textOf(td)).trim().length);
        }
        if (colspan === 1 && widths[c] === undefined && cellStyle.width !== undefined) {
          const w = cellStyle.width;
          widths[c] = typeof w === 'number' ? Math.round(w * 100) / 100 : w;
        }
        c += colspan;
      }
    });
    const count = Math.max(...grid.map((row) => row.length));
    const rows = grid.map((row) =>
      Array.from({ length: count }, (_, i) => {
        const cell = row[i];
        return cell === undefined ? { blocks: [] } : cell;
      }),
    );
    if (headerRows > 3) this.report.add('more than 3 header rows');
    // Browsers repeat a table's footer on every page; ours stands once, at the end.
    if (groups.some((g) => g.footer && g.rows.length > 0)) {
      this.report.add('table footer on every page (shown once, at the end)');
    }
    const keepRows = rowElements.some((tr) => this.style(tr).breakInside === 'avoid');
    return {
      id: this.id('t', element),
      t: 'table',
      columns: this.columnWidths(element, widths, chars, count).map((width) => ({ width })),
      rows,
      headerRows: Math.min(headerRows, 3),
      ...(keepRows && { allowRowSplit: false }),
    } as Block;
  }

  /**
   * Columns without a width take their content's width, as in a browser's automatic table layout. A
   * table with a width of its own stretches: the room left goes to the column with the most text, as
   * the nearest our columns come to a browser sharing it out by content width.
   */
  columnWidths(table: ElementNode, widths: (Width | undefined)[], chars: number[], count: number) {
    const out: Width[] = Array.from({ length: count }, (_, i) => widths[i] ?? 'auto');
    if (this.style(table).width === undefined) return out;
    let widest = -1;
    for (let i = 0; i < count; i += 1) {
      if (out[i] !== 'auto') continue;
      if (widest < 0 || (chars[i] ?? 0) > (chars[widest] ?? 0)) widest = i;
    }
    if (widest >= 0) out[widest] = 'fill';
    return out;
  }

  cell(td: ElementNode, style: ComputedStyle, header: boolean): TableCell {
    let blocks = this.assemble(this.flow(td, style));
    // Table cells keep 4 pt of their own inside the border; CSS padding adds what is left.
    if (style.padding.some((n) => n < CELL_PADDING)) this.report.add('cell padding under 4pt');
    const extra = style.padding.map((n) => round(Math.max(0, n - CELL_PADDING)));
    if (extra.some((n) => n > 0) && blocks.length > 0) {
      blocks = [{ id: this.id('s'), t: 'stack', children: blocks, padding: box(extra) } as Block];
    }
    // Table cells have a thin border and header cells a shade unless told otherwise; HTML has neither.
    const edges = style.border.map((edge) => solid(edge ?? { width: 0, color: '#000000' }));
    const [top, right, bottom, left] = edges;
    const background =
      style.background ?? (header ? (this.pageBackground ?? '#ffffff') : undefined);
    if (style.gradient) this.report.add('gradient in a table cell');
    return {
      blocks,
      ...((style.verticalAlign === 'middle' || style.verticalAlign === 'bottom') && {
        valign: style.verticalAlign,
      }),
      ...(background && { background: { kind: 'solid', color: background } }),
      borders: { top, right, bottom, left } as Border,
    };
  }

  /** Turns margins into spacing: vertical margins between neighbours collapse to the larger. */
  assemble(items: Item[]): Block[] {
    return items.map((given, i) => {
      const previous = items[i - 1];
      // A display formula stays on the page of the text that leads into it (adr/0120).
      const leadsIn = items[i + 1]?.block.t === 'formula' && given.block.t === 'paragraph';
      const item = leadsIn
        ? { ...given, block: { ...given.block, keepWithNext: true } as Block }
        : given;
      const top = previous ? Math.max(0, item.margin[0] - previous.margin[2]) : item.margin[0];
      const bottom = item.margin[2];
      const [, right, , left] = item.margin;
      const block = item.block as Block & { paragraph?: ParagraphFormat };
      if (block.t === 'paragraph' || block.t === 'heading') {
        const paragraph: ParagraphFormat = {
          ...block.paragraph,
          ...(top > 0 && { spaceBefore: round(top) }),
          ...(bottom > 0 && { spaceAfter: round(bottom) }),
        };
        if (left > 0 || right > 0) {
          paragraph.indent = {
            ...paragraph.indent,
            ...(left > 0 && { start: round(left) }),
            ...(right > 0 && { end: round(right) }),
          };
        }
        return (Object.keys(paragraph).length > 0 ? { ...block, paragraph } : block) as Block;
      }
      if (top <= 0 && bottom <= 0 && left <= 0 && right <= 0) return block;
      return {
        id: this.id('m'),
        t: 'stack',
        children: [block],
        padding: box([top, right, bottom, left].map(round)),
      } as Block;
    });
  }

  page(): PageSetup {
    let size: PageSetup['size'] = 'A4';
    let landscape = false;
    const margins = [DEFAULT_MARGIN, DEFAULT_MARGIN, DEFAULT_MARGIN, DEFAULT_MARGIN];
    let bleed: number | 'auto' = 'auto';
    let crop = false;
    for (const d of this.cascade.page) {
      const value = d.value.toLowerCase();
      if (d.property === 'bleed') {
        const given = value === 'auto' ? 'auto' : length(value, { fontSize: ROOT_SIZE });
        if (given === 'auto' || (given !== undefined && given >= 0 && given <= MAX_BLEED)) {
          bleed = given;
        } else this.report.add(`value @page bleed: ${value}`);
      } else if (d.property === 'marks') {
        const parts = words(value);
        crop = parts.includes('crop');
        // Cross (registration) marks are not drawn.
        if (parts.some((p) => p !== 'crop' && p !== 'none')) {
          this.report.add(`value @page marks: ${value}`);
        }
      } else if (d.property === 'size') {
        const parts = words(value);
        const named = parts.find((p) => PAGE_SIZES[p]);
        const lengths = parts
          .map((p) => length(p, { fontSize: ROOT_SIZE }))
          .filter((n): n is number => n !== undefined && n > 0);
        landscape = parts.includes('landscape');
        if (named) size = PAGE_SIZES[named] as { width: number; height: number };
        else if (lengths.length === 2) size = { width: lengths[0], height: lengths[1] } as never;
        else if (lengths.length === 1) size = { width: lengths[0], height: lengths[0] } as never;
        else if (!parts.every((p) => p === 'landscape' || p === 'portrait' || p === 'auto'))
          this.report.add(`value @page size: ${value}`);
      } else if (!this.pageMargin(d, margins)) this.report.add(`property @page ${d.property}`);
    }
    // The first page may have other margins above and below; the engine keeps its width.
    const first = [...margins];
    for (const d of this.cascade.firstPage) {
      if (!this.pageMargin(d, first)) this.report.add(`property @page :first ${d.property}`);
    }
    if (first[1] !== margins[1] || first[3] !== margins[3]) {
      this.report.add('@page :first margin left or right');
    }
    const forced = this.options.page ?? {};
    if (forced.size !== undefined) {
      size = typeof forced.size === 'object' ? forced.size : (presetSize(forced.size) ?? size);
    }
    if (forced.orientation !== undefined) landscape = forced.orientation === 'landscape';
    ['top', 'right', 'bottom', 'left'].forEach((side, i) => {
      const given = forced.margins?.[side as 'top'];
      if (given !== undefined) {
        // The first page's margins follow, unless `@page :first` set its own.
        if (first[i] === margins[i]) first[i] = given;
        margins[i] = given;
      }
    });
    if (typeof size === 'object' && landscape && size.width < size.height) {
      size = { width: size.height, height: size.width };
    }
    if (typeof size === 'object' && forced.orientation === 'portrait' && size.width > size.height) {
      size = { width: size.height, height: size.width };
    }
    const firstPageMargins = {
      ...(first[0] !== margins[0] && { top: round(first[0] ?? 0) }),
      ...(first[2] !== margins[2] && { bottom: round(first[2] ?? 0) }),
    };
    return {
      size:
        typeof size === 'object' ? { width: round(size.width), height: round(size.height) } : size,
      margins: box(margins.map(round)),
      ...(Object.keys(firstPageMargins).length > 0 && { firstPageMargins }),
      ...(forced.mirrored === true && { mirrored: true }),
      ...this.printMarks(bleed, crop),
    };
  }

  /** `bleed: auto` is 6 pt with crop marks and none without, as CSS Paged Media says. */
  printMarks(bleed: number | 'auto', crop: boolean): { bleed?: number; cropMarks?: true } {
    const forced = this.options.page ?? {};
    const marks = forced.cropMarks ?? crop;
    const room = forced.bleed ?? (bleed === 'auto' ? (marks ? 6 : 0) : bleed);
    return { ...(room > 0 && { bleed: round(room) }), ...(marks && { cropMarks: true }) };
  }

  /** Applies an `@page` margin declaration to `margins`; false for another property. */
  pageMargin(d: { property: string; value: string }, margins: number[]): boolean {
    const value = d.value.toLowerCase();
    const side = ['margin-top', 'margin-right', 'margin-bottom', 'margin-left'].indexOf(d.property);
    if (d.property !== 'margin' && side < 0) return false;
    const parts = words(value).map((p) => length(p, { fontSize: ROOT_SIZE }));
    const sides = side < 0 ? boxSides(parts) : parts.length === 1 ? parts : undefined;
    if (!sides?.every((n) => n !== undefined && n >= 0)) {
      this.report.add(`value @page ${d.property}: ${value}`);
      return true;
    }
    if (side < 0) margins.splice(0, 4, ...(sides as number[]));
    else margins[side] = sides[0] as number;
    return true;
  }
}

const round = (n: number) => Math.round(n * 100) / 100;

/** The most bleed the engine takes: an inch (adr/0129). */
const MAX_BLEED = 72;

/** The advance of a space in Noto Sans, in em. */
const SPACE_ADVANCE = 0.26;

/** A CSS width or height with the padding and borders that `content-box` leaves out of it. */
function outerWidth(style: ComputedStyle, width: number): number {
  if (style.borderBox) return width;
  const [, pr, , pl] = style.padding;
  const [, br, , bl] = style.border;
  return width + pl + pr + (bl?.width ?? 0) + (br?.width ?? 0);
}

function outerHeight(style: ComputedStyle, height: number): number {
  if (style.borderBox) return height;
  const [pt, , pb] = style.padding;
  const [bt, , bb] = style.border;
  return height + pt + pb + (bt?.width ?? 0) + (bb?.width ?? 0);
}

/** The width of a box in a row: points with its padding and borders, or a percentage. */
function widthOf(style: ComputedStyle): Width | undefined {
  const w = style.width;
  if (w === undefined) return undefined;
  return typeof w === 'number' ? round(outerWidth(style, w)) : w;
}

const percentWidth = (style: ComputedStyle): Width | undefined =>
  typeof style.width === 'string' ? style.width : undefined;

/** The text inside an element, as written. */
function textOf(node: Node): string {
  return node.kind === 'text' ? node.text : node.children.map(textOf).join('');
}

type ContentPart =
  | { kind: 'text'; text: string }
  | { kind: 'string'; name: string }
  | { kind: 'page' | 'pages'; format: NumberStyle }
  | { kind: 'element'; name: string };

const COUNTER_STYLES: Record<string, NumberStyle> = {
  decimal: '1',
  'lower-roman': 'i',
  'upper-roman': 'I',
  'lower-alpha': 'a',
  'lower-latin': 'a',
  'upper-alpha': 'A',
  'upper-latin': 'A',
};
const MOST_CONTENT_PARTS = 64;

/**
 * The parts of a margin box's `content`: strings, `counter(page)`, `counter(pages)` with an optional
 * style, and `element(name)`. Empty for `none` and `normal`; undefined for anything else.
 */
function contentParts(raw: string): ContentPart[] | undefined {
  const value = raw.trim();
  if (value === 'none' || value === 'normal') return [];
  const parts: ContentPart[] = [];
  let i = 0;
  while (i < value.length) {
    const char = value[i] as string;
    if (char === ' ' || char === '\t' || char === '\n') {
      i += 1;
      continue;
    }
    if (parts.length >= MOST_CONTENT_PARTS) return undefined;
    if (char === '"' || char === "'") {
      let text = '';
      i += 1;
      while (i < value.length && value[i] !== char) {
        if (value[i] === '\\' && i + 1 < value.length) i += 1;
        text += value[i];
        i += 1;
      }
      if (i >= value.length) return undefined;
      i += 1;
      parts.push({ kind: 'text', text });
      continue;
    }
    const open = value.indexOf('(', i);
    const close = value.indexOf(')', open);
    if (open < 0 || close < 0) return undefined;
    const name = value.slice(i, open).trim().toLowerCase();
    const args = value
      .slice(open + 1, close)
      .split(',')
      .map((arg) => arg.trim().toLowerCase());
    i = close + 1;
    if (name === 'element' && args.length === 1 && args[0]) {
      parts.push({ kind: 'element', name: args[0] });
    } else if (name === 'string' && args[0] && (args.length === 1 || args[1] === 'first')) {
      parts.push({ kind: 'string', name: args[0] });
    } else if (
      name === 'counter' &&
      (args[0] === 'page' || args[0] === 'pages') &&
      args.length <= 2
    ) {
      const format = args[1] === undefined ? '1' : COUNTER_STYLES[args[1]];
      if (!format) return undefined;
      parts.push({ kind: args[0], format });
    } else return undefined;
  }
  return parts;
}

/** A right tab stop past any line, which the engine sets at the line's end. */
const LEADER_STOP = 14_400;

type GeneratedPart =
  | { kind: 'text'; text: string }
  | { kind: 'attr'; name: string }
  | { kind: 'leader'; leader: 'dot' | 'dash' | 'line' | 'none' }
  | { kind: 'target'; show: 'page' | 'title' };

const LEADERS: Record<string, 'dot' | 'dash' | 'line' | 'none'> = {
  '.': 'dot',
  dotted: 'dot',
  '-': 'dash',
  _: 'line',
  solid: 'line',
  ' ': 'none',
  space: 'none',
};

/** Unquotes a CSS string argument. */
const unquoted = (arg: string) =>
  (arg.startsWith('"') && arg.endsWith('"')) || (arg.startsWith("'") && arg.endsWith("'"))
    ? arg.slice(1, -1)
    : arg;

/**
 * The parts of a `::before` or `::after` `content`: strings, `attr()`, `leader()`,
 * `target-counter(attr(href), page)` and `target-text(attr(href))`; undefined for anything else.
 */
function generatedParts(raw: string): GeneratedPart[] | undefined {
  const value = raw.trim();
  if (value === 'none' || value === 'normal') return [];
  const parts: GeneratedPart[] = [];
  let i = 0;
  while (i < value.length) {
    const char = value[i] as string;
    if (char === ' ' || char === '\t' || char === '\n') {
      i += 1;
      continue;
    }
    if (parts.length >= MOST_CONTENT_PARTS) return undefined;
    if (char === '"' || char === "'") {
      let text = '';
      i += 1;
      while (i < value.length && value[i] !== char) {
        if (value[i] === '\\' && i + 1 < value.length) i += 1;
        text += value[i];
        i += 1;
      }
      if (i >= value.length) return undefined;
      i += 1;
      parts.push({ kind: 'text', text });
      continue;
    }
    const open = value.indexOf('(', i);
    if (open < 0) return undefined;
    // The matching bracket: arguments may hold `attr(href)`.
    let depth = 0;
    let close = -1;
    for (let j = open; j < value.length; j++) {
      if (value[j] === '(') depth++;
      else if (value[j] === ')' && --depth === 0) {
        close = j;
        break;
      }
    }
    if (close < 0) return undefined;
    const name = value.slice(i, open).trim().toLowerCase();
    const args = value
      .slice(open + 1, close)
      .split(',')
      .map((arg) => arg.trim());
    i = close + 1;
    const first = words(args[0] ?? '')
      .join('')
      .toLowerCase();
    if (name === 'attr' && args.length === 1 && args[0]) {
      parts.push({ kind: 'attr', name: args[0].toLowerCase() });
    } else if (name === 'leader' && args.length === 1) {
      const leader = LEADERS[unquoted(args[0] ?? '')] ?? LEADERS[(args[0] ?? '').toLowerCase()];
      if (!leader) return undefined;
      parts.push({ kind: 'leader', leader });
    } else if (
      name === 'target-counter' &&
      first === 'attr(href)' &&
      args[1]?.toLowerCase() === 'page' &&
      (args.length === 2 || args[2]?.toLowerCase() === 'decimal')
    ) {
      parts.push({ kind: 'target', show: 'page' });
    } else if (
      name === 'target-text' &&
      first === 'attr(href)' &&
      (args.length === 1 || ['content', 'content()'].includes(args[1]?.toLowerCase() ?? ''))
    ) {
      parts.push({ kind: 'target', show: 'title' });
    } else return undefined;
  }
  return parts;
}

const NO_BREAK_SPACE = '\u00a0';
const TAB_SIZE = 8;

/** Preformatted text: spaces become no-break spaces, which are not collapsed, and tabs reach the next stop. */
function preserveSpaces(text: string): string {
  let out = '';
  let column = 0;
  for (const char of text) {
    if (char === '\n') {
      out += char;
      column = 0;
    } else if (char === '\t') {
      const width = TAB_SIZE - (column % TAB_SIZE);
      out += NO_BREAK_SPACE.repeat(width);
      column += width;
    } else if (char === '\r') {
      // Dropped: line ends are newlines.
    } else {
      out += char === ' ' ? NO_BREAK_SPACE : char;
      column += 1;
    }
  }
  return out;
}

const FLOW_KEYS = [
  'breakBefore',
  'breakAfter',
  'keepTogether',
  'keepWithNext',
  'orphans',
  'widows',
] as const;

/** The blocks directly inside a block, in order. */
function inner(block: Block): Block[] {
  if (block.t === 'stack' || block.t === 'row' || block.t === 'grid') return block.children;
  if (block.t === 'table') return (block.rows ?? []).flat().flatMap((cell) => cell?.blocks ?? []);
  return [];
}

/**
 * Page break rules apply only to the blocks of the body. A rule on a block inside one moves to the
 * outer block when it stands on its first edge (before) or last edge (after); other rules are reported.
 */
function hoistFlow(top: Block, report: Report): Block {
  const out = top as Block & Record<string, unknown>;
  const visit = (block: Block, first: boolean, last: boolean) => {
    for (const [i, child] of inner(block).entries()) {
      const record = child as Block & Record<string, unknown>;
      const children = inner(block);
      const isFirst = first && i === 0 && block.t !== 'row';
      const isLast = last && i === children.length - 1 && block.t !== 'row';
      for (const key of FLOW_KEYS) {
        if (record[key] === undefined) continue;
        if (key === 'breakBefore' && isFirst) out.breakBefore = record[key];
        else if (key === 'breakAfter' && isLast) out.breakAfter = record[key];
        else if (key === 'keepWithNext' && isLast) out.keepWithNext = record[key];
        else if (key === 'orphans' || key === 'widows')
          report.add('orphans and widows inside a box');
        else report.add(`page break rule inside a box (${key})`);
        delete record[key];
      }
      visit(child, isFirst, isLast);
    }
  };
  visit(top, true, true);
  return out;
}

/** Converts an HTML document to a template, listing what was skipped. */
export function htmlToTemplate(html: string, options: HtmlOptions = {}): HtmlResult {
  const converter = new Converter(options);
  const { root, styles } = parseDocument(html, converter.report);
  converter.cascade = new Cascade(
    [...styles, ...(options.css ?? [])],
    converter.report,
    options.fonts ?? [],
  );
  const body =
    root.children.find((n): n is ElementNode => n.kind === 'element' && n.tag === 'body') ?? root;
  const bodyStyle = converter.style(body);
  const background = bodyStyle.background ?? converter.style(root).background;
  if (bodyStyle.gradient || converter.style(root).gradient) {
    converter.report.add('gradient behind the page');
  }
  converter.pageBackground = background;
  const blocks = converter
    .assemble(converter.flow(body, bodyStyle))
    .map((block) => hoistFlow(block, converter.report));
  const toc = options.toc;
  if (toc?.position === 'start') blocks.unshift(...converter.tocItems(bodyStyle));
  if (toc?.position === 'marker' && !converter.tocPlaced) {
    converter.report.add('table of contents marker <div data-toc> (none in the document)');
  }
  const page = converter.page();
  const paper =
    typeof page.size === 'object' ? page.size : (presetSize(page.size) ?? PAGE_SIZES.a4);
  const margins = page.margins as { top: number; right: number; bottom: number; left: number };
  const areaOf = (m: typeof margins): Frame => ({
    x: m.left,
    y: m.top,
    w: (paper?.width ?? 0) - m.left - m.right,
    h: (paper?.height ?? 0) - m.top - m.bottom,
  });
  // Margin boxes: the header and footer, set in the middle of the page margin as CSS sets them.
  const rootLook = converter.style(root);
  const header = converter.marginBlocks('top', 'right', rootLook);
  const footer = converter.marginBlocks('bottom', 'right', rootLook);
  const has = (edge: string, which: (box: MarginBox) => boolean) =>
    converter.cascade.marginBoxes.some((box) => which(box) && box.name.startsWith(edge));
  const running = (edge: 'top' | 'bottom'): HeaderFooterSet | undefined => {
    const main = edge === 'top' ? header : footer;
    const first = has(edge, (box) => box.first)
      ? converter.marginBlocks(edge, 'first', rootLook)
      : undefined;
    const even = has(edge, (box) => box.side !== undefined)
      ? converter.marginBlocks(edge, 'left', rootLook)
      : undefined;
    const set: HeaderFooterSet = {
      ...(main && { default: main.blocks }),
      ...(has(edge, (box) => box.first) && { first: first ? first.blocks : null }),
      ...(has(edge, (box) => box.side !== undefined) && { even: even ? even.blocks : null }),
    };
    return Object.keys(set).length > 0 ? set : undefined;
  };
  const firstHeader = converter.marginBlocks('top', 'first', rootLook);
  const firstFooter = converter.marginBlocks('bottom', 'first', rootLook);
  const evenHeader = converter.marginBlocks('top', 'left', rootLook);
  const evenFooter = converter.marginBlocks('bottom', 'left', rootLook);
  const distance = (marginSize: number, found: typeof header) =>
    found ? round(Math.max(0, (marginSize - found.height) / 2)) : undefined;
  const headerSet = running('top');
  const footerSet = running('bottom');
  const headerDistance = distance(margins.top, header ?? firstHeader ?? evenHeader);
  const footerDistance = distance(margins.bottom, footer ?? firstFooter ?? evenFooter);
  if (headerSet && headerDistance !== undefined) page.headerDistance = headerDistance;
  if (footerSet && footerDistance !== undefined) page.footerDistance = footerDistance;
  const { underlay, overlay } = converter.layers(
    areaOf(margins),
    areaOf({ ...margins, ...page.firstPageMargins }),
    bodyStyle,
  );
  // The body's margins (8 px by default, as in browsers) and padding add to the page margins.
  const [mt, mr, mb, ml] = bodyStyle.margin.map((n, i) => n + (bodyStyle.padding[i] ?? 0)) as [
    number,
    number,
    number,
    number,
  ];
  page.margins = {
    top: round(page.margins.top + mt),
    right: round(page.margins.right + mr),
    bottom: round(page.margins.bottom + mb),
    left: round(page.margins.left + ml),
  };
  if (page.firstPageMargins) {
    const { top, bottom } = page.firstPageMargins;
    page.firstPageMargins = {
      ...(top !== undefined && { top: round(top + mt) }),
      ...(bottom !== undefined && { bottom: round(bottom + mb) }),
    };
  }
  // The `lang` attribute is not passed on yet: a language on a named style is not requested from
  // the fonts (engine/src/resolve/fonts.ts:245).
  if (root.attrs.has('lang')) converter.report.add('attribute lang');
  const sets = [headerSet, footerSet].filter((set) => set !== undefined);
  checkReferences(blocks, [...sets, underlay, overlay], converter.report);
  return {
    template: {
      formatVersion: 2,
      fonts: [
        { id: 'body', family: 'Noto Sans', source: 'builtin' },
        ...[...converter.fonts].map(([family, id]) => ({ id, family, source: 'builtin' as const })),
      ],
      styles: {
        [BASE]: BASE_STYLE,
        ...Object.fromEntries([...converter.namedStyles.values()].map((n) => [n.name, n.style])),
      },
      sections: [
        {
          id: 'main',
          page: { ...page, ...(background && { background: { color: background } }) },
          ...(headerSet && { header: headerSet }),
          ...(footerSet && { footer: footerSet }),
          ...(underlay.length > 0 && { underlay }),
          ...(overlay.length > 0 && { overlay }),
          body: blocks,
        },
      ],
    },
    unsupported: converter.report.list(),
  };
}

/**
 * Drops page and title references whose target the engine cannot show, which are reported: the
 * target must be a block of the body, and a heading for its title (adr/0121).
 */
function checkReferences(body: Block[], others: unknown[], report: Report) {
  const kinds = new Map<string, string>();
  const collect = (value: unknown) => {
    if (Array.isArray(value)) for (const item of value) collect(item);
    else if (value && typeof value === 'object') {
      const record = value as Record<string, unknown>;
      if (typeof record.id === 'string' && typeof record.t === 'string') {
        kinds.set(record.id, record.t);
      }
      for (const child of Object.values(record)) collect(child);
    }
  };
  collect(body);
  const fix = (value: unknown) => {
    if (Array.isArray(value)) for (const item of value) fix(item);
    else if (value && typeof value === 'object') {
      const record = value as Record<string, unknown>;
      if (Array.isArray(record.runs)) {
        record.runs = (record.runs as Run[]).filter((run) => {
          if (run.r !== 'ref' || run.show === 'number') return true;
          const kind = kinds.get(run.target);
          if (kind === undefined) {
            report.add(`link to #${run.target} in generated content (not a block)`);
            return false;
          }
          if (run.show === 'title' && kind !== 'heading') {
            report.add(`target-text to #${run.target} (not a heading)`);
            return false;
          }
          return true;
        });
      }
      for (const [key, child] of Object.entries(record)) if (key !== 'runs') fix(child);
    }
  };
  fix(body);
  fix(others);
}

/** An element's computed style, for checks against a browser. */
export interface ElementStyle {
  tag: string;
  /** The element's place among the elements of the body, in document order, from 0. */
  index: number;
  style: ComputedStyle;
}

/** The computed style of every element in the body, in document order. */
export function computedStyles(html: string): ElementStyle[] {
  const converter = new Converter();
  const { root, styles } = parseDocument(html, converter.report);
  converter.cascade = new Cascade(styles, converter.report);
  const body =
    root.children.find((n): n is ElementNode => n.kind === 'element' && n.tag === 'body') ?? root;
  const out: ElementStyle[] = [];
  const walk = (element: ElementNode) => {
    for (const child of element.children) {
      if (child.kind !== 'element') continue;
      out.push({ tag: child.tag, index: out.length, style: converter.style(child) });
      walk(child);
    }
  };
  walk(body);
  return out;
}

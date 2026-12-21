// The cascade: which declarations apply to an element, and the computed values we read from them.
import {
  type Declaration,
  type MarginBox,
  parseStyleAttribute,
  parseStyleSheets,
  type StyleSheet,
} from './css';
import type { ElementNode } from './dom';
import { LIMITS, type Report } from './report';
import { type Budget, compare, matches } from './selectors';
import { boxSides, color, type Gradient, length, linearGradient, ROOT_SIZE, words } from './values';

/** The default style sheet: what a browser shows for unstyled HTML, kept to what we support. */
const DEFAULT_CSS = `
html, body, div, section, article, main, header, footer, nav, aside, address, figure, figcaption,
p, h1, h2, h3, h4, h5, h6, ul, ol, li, table, blockquote, pre, hr, dl, dt, dd { display: block }
head, script, style, title, meta, link { display: none }
body { margin: 8px }
li { display: list-item }
table { display: table; box-sizing: border-box }
thead { display: table-header-group; break-inside: avoid }
tbody { display: table-row-group }
tfoot { display: table-footer-group; break-inside: avoid }
tr { display: table-row }
td, th { display: table-cell; padding: 1px; vertical-align: middle }
th { font-weight: bold; text-align: center }
p, ul, ol, blockquote, figure, dl, pre { margin-top: 1em; margin-bottom: 1em }
blockquote, figure { margin-left: 40px; margin-right: 40px }
dd { margin-left: 40px }
ul, ol { padding-left: 40px }
ol { list-style-type: decimal }
ul { list-style-type: disc }
h1 { font-size: 2em; margin-top: 0.67em; margin-bottom: 0.67em; font-weight: bold }
h2 { font-size: 1.5em; margin-top: 0.83em; margin-bottom: 0.83em; font-weight: bold }
h3 { font-size: 1.17em; margin-top: 1em; margin-bottom: 1em; font-weight: bold }
h4 { margin-top: 1.33em; margin-bottom: 1.33em; font-weight: bold }
h5 { font-size: 0.83em; margin-top: 1.67em; margin-bottom: 1.67em; font-weight: bold }
h6 { font-size: 0.67em; margin-top: 2.33em; margin-bottom: 2.33em; font-weight: bold }
b, strong, dt { font-weight: bold }
i, em, cite, var, dfn, address { font-style: italic }
u, ins { text-decoration: underline }
s, strike, del { text-decoration: line-through }
a { color: #0000ee; text-decoration: underline }
mark { background-color: #ffff00; color: #000000 }
sup { vertical-align: super }
sub { vertical-align: sub }
small { font-size: smaller }
big { font-size: larger }
pre { white-space: pre; font-family: monospace }
code, kbd, samp, tt { font-family: monospace }
center { display: block; text-align: center }
hr { border-top: 1px solid #808080; margin-top: 0.5em; margin-bottom: 0.5em }
`;

export interface Edge {
  width: number;
  color: string;
  /** Solid when left out. */
  style?: 'dashed' | 'dotted';
}

export interface ComputedStyle {
  display: string;
  // Inherited.
  color: string;
  fontSize: number;
  bold: boolean;
  italic: boolean;
  /** Inherited: a family the caller has fonts for; left out, the built-in Noto Sans. */
  fontFamily?: string;
  textAlign: 'start' | 'center' | 'end' | 'justify';
  /** A multiple of the font size. */
  lineHeight: number;
  letterSpacing: number;
  textTransform: 'none' | 'uppercase' | 'lowercase' | 'capitalize';
  whiteSpace: 'normal' | 'pre' | 'nowrap';
  direction: 'ltr' | 'rtl';
  listStyleType: string;
  // Not inherited, except the decorations, which reach the text inside.
  underline: boolean;
  strike: boolean;
  script?: 'super' | 'sub';
  margin: [number, number, number, number];
  padding: [number, number, number, number];
  border: [Edge | undefined, Edge | undefined, Edge | undefined, Edge | undefined];
  background?: string;
  /** A linear gradient over the background colour. */
  gradient?: Gradient;
  /** `border-radius` from the top-left corner clockwise: points or a percentage of the box. */
  radius: [Corner, Corner, Corner, Corner];
  /** Not inherited: a child is drawn inside its parent's opacity. */
  opacity: number;
  /** Points, or a percentage of the containing block. */
  width?: number | `${number}%`;
  /** Points; read for images only. */
  height?: number;
  gap: number;
  flexDirection: 'row' | 'column';
  /** Above 0, the item takes a share of the room left in its row. */
  flexGrow: number;
  justifyContent: string;
  verticalAlign: 'baseline' | 'top' | 'middle' | 'bottom';
  /** `box-sizing: border-box`: width and height include padding and borders. */
  borderBox: boolean;
  breakBefore?: 'page' | 'oddPage' | 'evenPage' | 'avoid';
  breakAfter?: 'page' | 'oddPage' | 'evenPage' | 'avoid';
  breakInside?: 'avoid';
  /** `float: footnote`: the element's content is a note at the foot of the page (adr/0128). */
  footnote?: boolean;
  /** Inherited: the fewest lines of a paragraph left at the foot and carried to the head of a page. */
  orphans: number;
  widows: number;
  position: 'static' | 'relative' | 'absolute' | 'fixed';
  /** `top`, `right`, `bottom` and `left`: points, a percentage of the containing block, or auto. */
  inset: [Inset, Inset, Inset, Inset];
  zIndex: number;
  /** `position: running(name)`: the element leaves the flow to stand in page margin boxes. */
  running?: string;
  /** Custom properties, inherited. */
  vars: Map<string, string>;
}

const SIDES = ['top', 'right', 'bottom', 'left'] as const;

export type Inset = number | `${number}%` | undefined;
export type Corner = number | `${number}%`;

export function rootStyle(): ComputedStyle {
  return {
    display: 'block',
    color: '#000000',
    fontSize: ROOT_SIZE,
    bold: false,
    italic: false,
    textAlign: 'start',
    lineHeight: 1.2,
    letterSpacing: 0,
    textTransform: 'none',
    whiteSpace: 'normal',
    direction: 'ltr',
    listStyleType: 'disc',
    underline: false,
    strike: false,
    margin: [0, 0, 0, 0],
    padding: [0, 0, 0, 0],
    border: [undefined, undefined, undefined, undefined],
    gap: 0,
    flexDirection: 'row',
    flexGrow: 0,
    justifyContent: 'normal',
    verticalAlign: 'baseline',
    borderBox: false,
    position: 'static',
    inset: [undefined, undefined, undefined, undefined],
    zIndex: 0,
    radius: [0, 0, 0, 0],
    opacity: 1,
    orphans: 2,
    widows: 2,
    vars: new Map(),
  };
}

/** Values a child takes from its parent before its own declarations apply. */
function inherit(parent: ComputedStyle): ComputedStyle {
  return {
    ...rootStyle(),
    color: parent.color,
    fontSize: parent.fontSize,
    bold: parent.bold,
    italic: parent.italic,
    ...(parent.fontFamily !== undefined && { fontFamily: parent.fontFamily }),
    textAlign: parent.textAlign,
    lineHeight: parent.lineHeight,
    letterSpacing: parent.letterSpacing,
    textTransform: parent.textTransform,
    whiteSpace: parent.whiteSpace,
    direction: parent.direction,
    listStyleType: parent.listStyleType,
    underline: parent.underline,
    strike: parent.strike,
    orphans: parent.orphans,
    widows: parent.widows,
    display: 'inline',
  };
}

/** Break values, for left-to-right pages: the right page is the odd (recto) one. */
const BREAKS: Record<string, ComputedStyle['breakBefore']> = {
  always: 'page',
  page: 'page',
  right: 'oddPage',
  recto: 'oddPage',
  left: 'evenPage',
  verso: 'evenPage',
  avoid: 'avoid',
  'avoid-page': 'avoid',
};

/** Properties read without a value check, or read by the converter (string-set, adr/0121). */
const ACCEPTED = new Set(['border-collapse', 'string-set']);

/** The corners' own radius properties, in the order of the shorthand's values. */
const CORNERS = [
  'border-top-left-radius',
  'border-top-right-radius',
  'border-bottom-right-radius',
  'border-bottom-left-radius',
];

/** Custom properties kept per element. */
const MAX_VARIABLES = 256;
/** var() replacements in one value, so that variables cannot grow a value without end. */
const MAX_SUBSTITUTIONS = 32;
const MAX_VALUE = 10_000;

/** Replaces var(--name) and var(--name, fallback); undefined when a variable is missing. */
export function substitute(value: string, vars: Map<string, string>): string | undefined {
  let out = value;
  for (let i = 0; i < MAX_SUBSTITUTIONS; i += 1) {
    const start = out.lastIndexOf('var(');
    if (start < 0) return out;
    let depth = 0;
    let end = -1;
    for (let j = start + 3; j < out.length; j += 1) {
      if (out[j] === '(') depth += 1;
      else if (out[j] === ')') {
        depth -= 1;
        if (depth === 0) {
          end = j;
          break;
        }
      }
    }
    if (end < 0) return undefined;
    const inner = out.slice(start + 4, end);
    const comma = inner.indexOf(',');
    const name = (comma < 0 ? inner : inner.slice(0, comma)).trim();
    const fallback = comma < 0 ? undefined : inner.slice(comma + 1).trim();
    const replacement = vars.get(name) ?? fallback;
    if (replacement === undefined) return undefined;
    out = out.slice(0, start) + replacement + out.slice(end + 1);
    if (out.length > MAX_VALUE) return undefined;
  }
  return out.includes('var(') ? undefined : out;
}

const FONT_STYLES = new Set(['italic', 'oblique', 'normal']);
const FONT_WEIGHTS = new Set(['bold', 'bolder', 'lighter', 'normal']);

/** Expands the shorthands that set properties read elsewhere: `font`. */
function expand(d: Declaration, report: Report): Declaration[] {
  if (d.property !== 'font') return [d];
  const parts = words(d.value);
  const longhand = (property: string, value: string) => ({ ...d, property, value });
  const out: Declaration[] = [];
  let i = 0;
  for (; i < parts.length; i += 1) {
    const word = (parts[i] as string).toLowerCase();
    const n = Number(word);
    if (FONT_STYLES.has(word) && word !== 'normal') out.push(longhand('font-style', word));
    else if (FONT_WEIGHTS.has(word) || (word !== '' && Number.isInteger(n) && n >= 1 && n <= 1000))
      out.push(longhand('font-weight', word));
    else if (word === 'normal' || word === 'small-caps') {
      if (word === 'small-caps') report.add('value font-variant: small-caps');
    } else break;
  }
  const size = parts[i];
  if (size === undefined) {
    report.add(`value font: ${d.value}`);
    return [];
  }
  const [fontSize = '', lineHeight] = size.split('/');
  out.push(longhand('font-size', fontSize));
  let rest = parts.slice(i + 1);
  if (lineHeight !== undefined && lineHeight !== '') out.push(longhand('line-height', lineHeight));
  else if (rest[0] === '/' && rest[1]) {
    out.push(longhand('line-height', rest[1]));
    rest = rest.slice(2);
  } else if (rest[0]?.startsWith('/')) {
    out.push(longhand('line-height', rest[0].slice(1)));
    rest = rest.slice(1);
  }
  if (rest.length > 0) out.push(longhand('font-family', rest.join(' ')));
  return out;
}

/** The fields each property sets, for `inherit`, `initial` and `unset`. */
const FIELDS: Record<string, string[]> = {
  color: ['color'],
  'font-size': ['fontSize'],
  'font-weight': ['bold'],
  'font-style': ['italic'],
  'font-family': ['fontFamily'],
  'text-align': ['textAlign'],
  'line-height': ['lineHeight'],
  'letter-spacing': ['letterSpacing'],
  'text-transform': ['textTransform'],
  'white-space': ['whiteSpace'],
  direction: ['direction'],
  'list-style-type': ['listStyleType'],
  'text-decoration': ['underline', 'strike'],
  'text-decoration-line': ['underline', 'strike'],
  'vertical-align': ['verticalAlign'],
  'background-color': ['background'],
  background: ['background', 'gradient'],
  'background-image': ['gradient'],
  width: ['width'],
  gap: ['gap'],
  'column-gap': ['gap'],
  display: ['display'],
  'flex-grow': ['flexGrow'],
  flex: ['flexGrow'],
  position: ['position'],
  orphans: ['orphans'],
  widows: ['widows'],
  'break-before': ['breakBefore'],
  'page-break-before': ['breakBefore'],
  'break-after': ['breakAfter'],
  'page-break-after': ['breakAfter'],
  'box-sizing': ['borderBox'],
  'z-index': ['zIndex'],
  opacity: ['opacity'],
  'border-radius': ['radius'],
  'border-top-left-radius': ['radius'],
  'border-top-right-radius': ['radius'],
  'border-bottom-right-radius': ['radius'],
  'border-bottom-left-radius': ['radius'],
  top: ['inset'],
  right: ['inset'],
  bottom: ['inset'],
  left: ['inset'],
  ...Object.fromEntries(
    ['margin', 'padding', 'border'].flatMap((box) => [
      [box, [box]],
      ...['top', 'right', 'bottom', 'left'].map((side) => [`${box}-${side}`, [box]]),
    ]),
  ),
};

const INHERITED = new Set<keyof ComputedStyle>([
  'orphans',
  'widows',
  'color',
  'fontSize',
  'bold',
  'italic',
  'fontFamily',
  'textAlign',
  'lineHeight',
  'letterSpacing',
  'textTransform',
  'whiteSpace',
  'direction',
  'listStyleType',
]);

const BORDER_STYLES = new Set(['solid', 'none', 'hidden', 'dashed', 'dotted', 'double']);
const LINE_WIDTHS: Record<string, number> = { thin: 0.75, medium: 2.25, thick: 3.75 };

export class Cascade {
  private readonly author: StyleSheet;
  private readonly defaults: StyleSheet;
  private readonly budget: Budget = { left: LIMITS.matchSteps };

  /** The families fonts are given for, by their name in lower case. */
  private readonly families: Map<string, string>;

  constructor(
    styleTexts: string[],
    private readonly report: Report,
    families: readonly string[] = [],
  ) {
    this.families = new Map(families.map((family) => [family.toLowerCase(), family]));
    this.author = parseStyleSheets(styleTexts, report);
    this.defaults = parseStyleSheets([DEFAULT_CSS], report);
  }

  /** `@page` declarations, in order. */
  get page(): Declaration[] {
    return this.author.page;
  }

  /** `@page :first` declarations, in order. */
  get firstPage(): Declaration[] {
    return this.author.firstPage;
  }

  get marginBoxes(): MarginBox[] {
    return this.author.marginBoxes;
  }

  /**
   * The style of a margin box, which inherits from the root element. `content` is read by the caller;
   * later declarations win, and important ones win over the rest.
   */
  marginStyle(declarations: Declaration[], root: ComputedStyle, align: ComputedStyle['textAlign']) {
    const style = inherit(root);
    style.display = 'block';
    style.textAlign = align;
    const ordered = [
      ...declarations.filter((d) => !d.important),
      ...declarations.filter((d) => d.important),
    ].flatMap((d) => {
      if (d.property === 'content') return [];
      const value = d.value.includes('var(') ? substitute(d.value, root.vars) : d.value;
      return value === undefined ? [] : expand({ ...d, value }, this.report);
    });
    for (const d of ordered) {
      if (d.property === 'font-size' && !this.keyword(style, root, d))
        this.fontSize(style, root, d);
    }
    for (const d of ordered) {
      if (d.property === 'font-size' || this.keyword(style, root, d)) continue;
      this.apply(style, d);
    }
    return style;
  }

  /** The `content` of an element's `::before` or `::after`, if any rule gives one. */
  pseudoContent(element: ElementNode, which: 'before' | 'after'): string | undefined {
    // Generated content takes the look of its element: its own properties are not used.
    for (const d of this.declarations(element, which)) {
      if (d.property !== 'content') this.report.add(`::${which} property ${d.property}`);
    }
    return this.declared(element, 'content', which);
  }

  /** The winning value of a property the converter reads itself, such as `string-set`. */
  declared(
    element: ElementNode,
    property: string,
    pseudo?: 'before' | 'after',
  ): string | undefined {
    const found = this.declarations(element, pseudo).filter((d) => d.property === property);
    return (found.filter((d) => d.important).at(-1) ?? found.at(-1))?.value;
  }

  /** The declarations that apply to an element (or one of its pseudo-elements), lowest priority first. */
  private declarations(element: ElementNode, pseudo?: 'before' | 'after'): Declaration[] {
    const matched = (sheet: StyleSheet, origin: number) =>
      sheet.rules
        .filter((rule) => rule.pseudo === pseudo && matches(element, rule.selector, this.budget))
        .map((rule) => ({ rule, origin }));
    const ranked = [...matched(this.defaults, 0), ...matched(this.author, 1)].sort((a, b) => {
      if (a.origin !== b.origin) return a.origin - b.origin;
      return compare(a.rule.specificity, b.rule.specificity) || a.rule.order - b.rule.order;
    });
    const normal: Declaration[] = [];
    const important: Declaration[] = [];
    const push = (d: Declaration, author: boolean) =>
      (d.important && author ? important : normal).push(d);
    for (const { rule, origin } of ranked) for (const d of rule.declarations) push(d, origin === 1);
    const inline = pseudo ? undefined : element.attrs.get('style');
    if (inline) for (const d of parseStyleAttribute(inline, this.report)) push(d, true);
    return [...normal, ...important];
  }

  compute(element: ElementNode, parent: ComputedStyle): ComputedStyle {
    const style = inherit(parent);
    const declared = this.declarations(element);
    // Custom properties first: they inherit, and other values read them through var().
    style.vars = new Map(parent.vars);
    for (const d of declared) {
      if (d.property.startsWith('--')) {
        if (style.vars.size < MAX_VARIABLES) style.vars.set(d.property, d.value);
      }
    }
    const declarations = declared
      .filter((d) => !d.property.startsWith('--'))
      .flatMap((d) => {
        const value = d.value.includes('var(') ? substitute(d.value, style.vars) : d.value;
        if (value === undefined) {
          this.report.add(`value ${d.property}: ${d.value}`);
          return [];
        }
        return expand({ ...d, value }, this.report);
      });
    // Font size first: lengths in `em` depend on it.
    for (const d of declarations) {
      if (d.property !== 'font-size') continue;
      if (!this.keyword(style, parent, d)) this.fontSize(style, parent, d);
    }
    for (const d of declarations) {
      if (d.property === 'font-size' || this.keyword(style, parent, d)) continue;
      this.apply(style, d);
    }
    if (element.attrs.has('align') && element.tag !== 'img') {
      this.apply(style, {
        property: 'text-align',
        value: element.attrs.get('align') ?? '',
        important: false,
      });
    }
    // Boxes out of the flow are blocks (CSS 2.1, 9.7).
    if (
      (style.position === 'absolute' || style.position === 'fixed' || style.running) &&
      (style.display === 'inline' || style.display === 'inline-block')
    ) {
      style.display = 'block';
    }
    return style;
  }

  /** `inherit`, `initial` and `unset`: true when the value was one of them. */
  private keyword(style: ComputedStyle, parent: ComputedStyle, d: Declaration): boolean {
    const value = d.value.toLowerCase();
    if (value !== 'inherit' && value !== 'initial' && value !== 'unset') return false;
    const fields = FIELDS[d.property];
    if (!fields) {
      this.report.add(`value ${d.property}: ${value}`);
      return true;
    }
    const inherited = INHERITED.has(fields[0] as keyof ComputedStyle);
    const from = value === 'inherit' || (value === 'unset' && inherited) ? parent : rootStyle();
    const side = SIDES.findIndex((s) => d.property === s || d.property.endsWith(`-${s}`));
    const target = style as unknown as Record<string, unknown>;
    const source = from as unknown as Record<string, unknown>;
    for (const field of fields) {
      const copy = source[field];
      if (Array.isArray(copy) && side >= 0) {
        (target[field] as unknown[])[side] = copy[side];
      } else target[field] = Array.isArray(copy) ? [...copy] : copy;
    }
    return true;
  }

  private skip(d: Declaration): void {
    this.report.add(`value ${d.property}: ${d.value}`);
  }

  private fontSize(style: ComputedStyle, parent: ComputedStyle, d: Declaration): void {
    const keyword = d.value.toLowerCase();
    const keywords: Record<string, number> = {
      'xx-small': 7,
      'x-small': 7.5,
      small: 9.75,
      medium: 12,
      large: 13.5,
      'x-large': 18,
      'xx-large': 24,
      smaller: parent.fontSize / 1.2,
      larger: parent.fontSize * 1.2,
    };
    const size =
      keywords[keyword] ??
      length(d.value, { fontSize: parent.fontSize, percentOf: parent.fontSize });
    if (size === undefined || size <= 0) this.skip(d);
    else style.fontSize = size;
  }

  private edge(value: string, style: ComputedStyle): Edge | undefined | null {
    let width = LINE_WIDTHS.medium as number;
    let edgeColor = style.color;
    let kind = 'none';
    for (const word of words(value)) {
      const w = word.toLowerCase();
      if (BORDER_STYLES.has(w)) kind = w;
      else if (LINE_WIDTHS[w] !== undefined) width = LINE_WIDTHS[w] as number;
      else {
        const asLength = length(word, { fontSize: style.fontSize });
        const asColor = color(word);
        if (asLength !== undefined) width = asLength;
        else if (asColor !== undefined) edgeColor = asColor === 'transparent' ? '' : asColor;
        else return null;
      }
    }
    if (kind === 'none' || kind === 'hidden' || width <= 0 || edgeColor === '') return undefined;
    if (kind === 'dashed' || kind === 'dotted') return { width, color: edgeColor, style: kind };
    if (kind !== 'solid') this.report.add(`value border-style: ${kind} (as solid)`);
    return { width, color: edgeColor };
  }

  private apply(style: ComputedStyle, d: Declaration): void {
    const { property } = d;
    const value = d.value.toLowerCase();
    const len = (text: string, percentOf?: number) =>
      length(text, { fontSize: style.fontSize, ...(percentOf !== undefined && { percentOf }) });
    const sides = (prefix: 'margin' | 'padding') => {
      const parts = words(value).map((part) => (part === 'auto' ? 0 : len(part)));
      const box = boxSides(parts);
      if (!box || box.some((n) => n === undefined)) {
        this.skip(d);
        return;
      }
      style[prefix] = box as [number, number, number, number];
    };
    const side = SIDES.findIndex((s) => property.endsWith(`-${s}`));

    switch (property) {
      case 'display': {
        const known = ['block', 'inline', 'inline-block', 'none', 'flex', 'list-item', 'table'];
        const table = [
          'table-row',
          'table-cell',
          'table-header-group',
          'table-row-group',
          'table-footer-group',
        ];
        if (known.includes(value) || table.includes(value)) style.display = value;
        else this.skip(d);
        return;
      }
      case 'color': {
        const c = color(value);
        if (c && c !== 'transparent') style.color = c;
        else this.skip(d);
        return;
      }
      case 'font-weight': {
        const n = Number(value);
        if (value === 'bold' || value === 'bolder') style.bold = true;
        else if (value === 'normal' || value === 'lighter') style.bold = false;
        else if (Number.isFinite(n) && n >= 1 && n <= 1000) style.bold = n >= 600;
        else this.skip(d);
        return;
      }
      case 'font-style':
        if (value === 'italic' || value === 'oblique') style.italic = true;
        else if (value === 'normal') style.italic = false;
        else this.skip(d);
        return;
      case 'text-align': {
        const map: Record<string, ComputedStyle['textAlign']> = {
          left: 'start',
          start: 'start',
          right: 'end',
          end: 'end',
          center: 'center',
          justify: 'justify',
        };
        const found = map[value];
        if (found) style.textAlign = found;
        else this.skip(d);
        return;
      }
      case 'line-height': {
        const n = Number(value);
        if (value === 'normal') style.lineHeight = 1.2;
        else if (value !== '' && Number.isFinite(n) && n > 0) style.lineHeight = n;
        else {
          const l = len(value, style.fontSize);
          if (l !== undefined && l > 0) style.lineHeight = l / style.fontSize;
          else this.skip(d);
        }
        return;
      }
      case 'letter-spacing': {
        const l = value === 'normal' ? 0 : len(value);
        if (l !== undefined) style.letterSpacing = l;
        else this.skip(d);
        return;
      }
      case 'text-transform':
        if (['none', 'uppercase', 'lowercase', 'capitalize'].includes(value))
          style.textTransform = value as ComputedStyle['textTransform'];
        else this.skip(d);
        return;
      case 'white-space':
        if (value === 'normal' || value === 'nowrap') style.whiteSpace = value;
        else if (value === 'pre' || value === 'pre-wrap' || value === 'pre-line')
          style.whiteSpace = 'pre';
        else this.skip(d);
        if (value === 'nowrap' || value === 'pre-line') this.skip(d);
        return;
      case 'direction':
        if (value === 'ltr' || value === 'rtl') style.direction = value;
        else this.skip(d);
        return;
      case 'list-style':
      case 'list-style-type': {
        const kind = words(value).find((w) =>
          ['disc', 'circle', 'square', 'decimal', 'none'].includes(w),
        );
        if (kind) style.listStyleType = kind;
        else this.skip(d);
        return;
      }
      case 'text-decoration':
      case 'text-decoration-line': {
        const parts = words(value);
        if (parts.includes('none')) {
          style.underline = false;
          style.strike = false;
        }
        if (parts.includes('underline')) style.underline = true;
        if (parts.includes('line-through')) style.strike = true;
        if (parts.some((p) => !['none', 'underline', 'line-through'].includes(p))) this.skip(d);
        return;
      }
      case 'vertical-align':
        if (value === 'super' || value === 'sub') style.script = value;
        else if (['baseline', 'top', 'bottom', 'middle'].includes(value))
          style.verticalAlign = value as ComputedStyle['verticalAlign'];
        else this.skip(d);
        return;
      case 'margin':
        sides('margin');
        return;
      case 'padding':
        sides('padding');
        return;
      case 'margin-top':
      case 'margin-right':
      case 'margin-bottom':
      case 'margin-left':
      case 'padding-top':
      case 'padding-right':
      case 'padding-bottom':
      case 'padding-left': {
        const l = value === 'auto' ? 0 : len(value);
        if (l === undefined) {
          this.skip(d);
          return;
        }
        style[property.startsWith('margin') ? 'margin' : 'padding'][side] = l;
        return;
      }
      case 'border': {
        const e = this.edge(value, style);
        if (e === null) {
          this.skip(d);
          return;
        }
        // A side of its own each, which a longhand after this may change alone.
        style.border = [0, 1, 2, 3].map(() => (e ? { ...e } : e)) as ComputedStyle['border'];
        return;
      }
      case 'border-top':
      case 'border-right':
      case 'border-bottom':
      case 'border-left': {
        const e = this.edge(value, style);
        if (e === null) {
          this.skip(d);
          return;
        }
        // A new list, as one copied by `inherit` may be the parent's.
        style.border = style.border.map((edge, i) =>
          i === side ? e : edge,
        ) as ComputedStyle['border'];
        return;
      }
      case 'border-color':
      case 'border-width':
      case 'border-style':
      case 'border-top-color':
      case 'border-right-color':
      case 'border-bottom-color':
      case 'border-left-color':
      case 'border-top-width':
      case 'border-right-width':
      case 'border-bottom-width':
      case 'border-left-width':
      case 'border-top-style':
      case 'border-right-style':
      case 'border-bottom-style':
      case 'border-left-style': {
        const part = property.slice(property.lastIndexOf('-') + 1);
        const one = SIDES.findIndex((s) => property === `border-${s}-${part}`);
        const parts = one >= 0 ? [value] : boxSides(words(value));
        if (!parts || (one >= 0 && words(value).length !== 1)) {
          this.skip(d);
          return;
        }
        const sides = one >= 0 ? [one] : [0, 1, 2, 3];
        style.border = [...style.border] as ComputedStyle['border'];
        sides.forEach((i, at) => {
          const current = style.border[i];
          const word = parts[one >= 0 ? 0 : at] as string;
          if (part === 'style') {
            const e = this.edge(word, style);
            if (!e) {
              style.border[i] = undefined;
              return;
            }
            // A new style keeps the width and colour already given.
            const kept = current ? { width: current.width, color: current.color } : e;
            style.border[i] = e.style ? { ...kept, style: e.style } : kept;
          } else if (current) {
            // Its own copy: the edge may be shared with another side or another element.
            const own = { ...current };
            style.border[i] = own;
            if (part === 'color') {
              const c = color(word);
              if (c && c !== 'transparent') own.color = c;
            } else {
              const w = LINE_WIDTHS[word] ?? len(word);
              if (w !== undefined) own.width = w;
            }
          }
        });
        return;
      }
      case 'border-radius':
      case 'border-top-left-radius':
      case 'border-top-right-radius':
      case 'border-bottom-right-radius':
      case 'border-bottom-left-radius': {
        const corner = (word: string): Corner | undefined => {
          const found = len(word);
          if (found !== undefined && found >= 0) return found;
          const share = Number(word.slice(0, -1));
          return word.endsWith('%') && share >= 0 ? `${share}%` : undefined;
        };
        // The horizontal radii: an elliptical corner, after `/` or as a second value, is round.
        const slash = value.indexOf('/');
        const across = words(slash < 0 ? value : value.slice(0, slash));
        const one = CORNERS.indexOf(property);
        if (slash >= 0 || (one >= 0 && across.length === 2)) {
          this.report.add('elliptical corners (as round ones)');
        }
        const parts = one >= 0 ? across.slice(0, 1) : boxSides(across);
        const found = parts?.map(corner);
        if (!found || found.some((c) => c === undefined) || (one >= 0 && across.length > 2)) {
          this.skip(d);
          return;
        }
        // A new list, as one copied by `inherit` may be the parent's.
        const radius = one >= 0 ? style.radius.map((c, i) => (i === one ? found[0] : c)) : found;
        style.radius = radius as [Corner, Corner, Corner, Corner];
        return;
      }
      case 'opacity': {
        const share = value.endsWith('%') ? Number(value.slice(0, -1)) / 100 : Number(value);
        if (value === '' || !Number.isFinite(share)) {
          this.skip(d);
          return;
        }
        style.opacity = Math.min(1, Math.max(0, share));
        return;
      }
      case 'background':
      case 'background-image': {
        const parts = words(value);
        const image = parts.find((part) => part.includes('gradient(') || part.startsWith('url('));
        if (property === 'background-image' && value === 'none') {
          delete style.gradient;
          return;
        }
        if (image === undefined && property === 'background-image') {
          this.skip(d);
          return;
        }
        if (image !== undefined) {
          const found = linearGradient(image);
          if (!found) {
            this.report.add(`value ${property}: ${image.slice(0, image.indexOf('(') + 1)}...)`);
          } else {
            if (found.corner) this.report.add('linear-gradient to a corner (as 45 degree steps)');
            style.gradient = found.gradient;
          }
          if (property === 'background-image') return;
          // The rest of the shorthand: a colour under the picture.
          delete style.background;
          const rest = parts.filter((part) => part !== image);
          if (rest.length === 0) return;
          const c = color(rest.join(' '));
          if (c && c !== 'transparent') style.background = c;
          else this.skip(d);
          return;
        }
        delete style.gradient;
        const c = color(value);
        if (c === undefined) {
          this.skip(d);
          return;
        }
        if (c === 'transparent') delete style.background;
        else style.background = c;
        return;
      }
      case 'background-color': {
        const c = color(value);
        if (c === undefined) {
          this.skip(d);
          return;
        }
        if (c === 'transparent') delete style.background;
        else style.background = c;
        return;
      }
      case 'width': {
        if (value === 'auto') return;
        const found = length(value, { fontSize: style.fontSize });
        if (found !== undefined && found >= 0) style.width = found;
        else if (value.endsWith('%') && Number.isFinite(Number(value.slice(0, -1))))
          style.width = `${Number(value.slice(0, -1))}%`;
        else this.skip(d);
        return;
      }
      case 'height': {
        if (value === 'auto') return;
        const found = length(value, { fontSize: style.fontSize });
        if (found !== undefined && found > 0) style.height = found;
        else this.skip(d);
        return;
      }
      case 'gap':
      case 'column-gap': {
        const l = len(words(value).at(-1) ?? '');
        if (l === undefined) {
          this.skip(d);
          return;
        }
        style.gap = l;
        return;
      }
      case 'font-family': {
        // The first family with fonts, or the built-in Noto Sans for sans-serif and itself.
        for (const raw of d.value.split(',')) {
          let name = raw.trim();
          const quote = name[0];
          if ((quote === '"' || quote === "'") && name.endsWith(quote) && name.length > 1) {
            name = name.slice(1, -1).trim();
          }
          const key = name.toLowerCase();
          const found = this.families.get(key);
          if (found !== undefined && key !== 'noto sans') {
            style.fontFamily = found;
            return;
          }
          if (key === 'sans-serif' || key === 'noto sans' || key === 'system-ui') {
            delete style.fontFamily;
            return;
          }
          // Monospace is the bundled JetBrains Mono where the caller has it (adr/0230).
          const mono = this.families.get('jetbrains mono');
          if ((key === 'monospace' || key === 'ui-monospace') && mono !== undefined) {
            style.fontFamily = mono;
            return;
          }
        }
        delete style.fontFamily;
        this.skip(d);
        return;
      }
      case 'flex-grow': {
        const n = Number(value);
        if (value !== '' && Number.isFinite(n) && n >= 0) style.flexGrow = n;
        else this.skip(d);
        return;
      }
      case 'flex': {
        const [first = ''] = words(value);
        const n = Number(first);
        if (value === 'auto') style.flexGrow = 1;
        else if (value === 'none') style.flexGrow = 0;
        else if (first !== '' && Number.isFinite(n) && n >= 0) {
          style.flexGrow = n;
          if (words(value).length > 1) this.report.add('value flex: shrink and basis');
        } else this.skip(d);
        return;
      }
      case 'flex-direction':
        if (value === 'row' || value === 'column') style.flexDirection = value;
        else this.skip(d);
        return;
      case 'justify-content':
        style.justifyContent = value;
        if (value === 'space-around' || value === 'space-evenly') {
          this.report.add(`value justify-content: ${value} (as center)`);
        } else if (
          !['normal', 'flex-start', 'start', 'space-between', 'center', 'flex-end', 'end'].includes(
            value,
          )
        )
          this.skip(d);
        return;
      case 'align-items':
        if (!['normal', 'stretch', 'flex-start', 'start'].includes(value)) this.skip(d);
        return;
      case 'page-break-before':
      case 'break-before':
      case 'page-break-after':
      case 'break-after': {
        const key = property.endsWith('before') ? 'breakBefore' : 'breakAfter';
        const found = BREAKS[value];
        if (found) style[key] = found;
        else if (value === 'auto') delete style[key];
        else this.skip(d);
        return;
      }
      case 'orphans':
      case 'widows': {
        const n = Number(value);
        if (value !== '' && Number.isInteger(n) && n >= 1 && n <= 100) style[property] = n;
        else this.skip(d);
        return;
      }
      case 'box-sizing':
        if (value === 'border-box' || value === 'content-box')
          style.borderBox = value === 'border-box';
        else this.skip(d);
        return;
      case 'position':
        if (value.startsWith('running(') && value.endsWith(')')) {
          const name = value.slice('running('.length, -1).trim();
          if (name !== '' && name.length <= 64) style.running = name;
          else this.skip(d);
        } else if (value === 'sticky') {
          this.report.add('value position: sticky (as static)');
          style.position = 'static';
        } else if (['static', 'relative', 'absolute', 'fixed'].includes(value)) {
          style.position = value as ComputedStyle['position'];
        } else this.skip(d);
        return;
      case 'top':
      case 'right':
      case 'bottom':
      case 'left': {
        const index = (SIDES as readonly string[]).indexOf(property);
        const found = len(value);
        style.inset = [...style.inset] as ComputedStyle['inset'];
        if (value === 'auto') style.inset[index] = undefined;
        else if (found !== undefined) style.inset[index] = found;
        else if (value.endsWith('%') && Number.isFinite(Number(value.slice(0, -1))))
          style.inset[index] = `${Number(value.slice(0, -1))}%`;
        else this.skip(d);
        return;
      }
      case 'z-index': {
        const n = Number(value);
        if (value === 'auto') style.zIndex = 0;
        else if (value !== '' && Number.isInteger(n)) style.zIndex = n;
        else this.skip(d);
        return;
      }
      case 'float':
        if (value === 'footnote') style.footnote = true;
        else if (value !== 'none') this.skip(d);
        return;
      case 'page-break-inside':
      case 'break-inside':
        if (value === 'avoid' || value === 'avoid-page') style.breakInside = 'avoid';
        else if (value !== 'auto') this.skip(d);
        return;
      default:
        if (!ACCEPTED.has(property)) this.report.add(`property ${property}`);
    }
  }
}

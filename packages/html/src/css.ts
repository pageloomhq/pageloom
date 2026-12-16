// Style sheets and style attributes: rules with selectors we can match, and declarations as text.
/// <reference path="./css-tree.d.ts" />
import type { CssNode, List } from 'css-tree';
import parse from 'css-tree/parser';
import { HtmlError, LIMITS, type Report } from './report';
import { compileSelector, type Selector, type Specificity } from './selectors';

export interface Declaration {
  property: string;
  value: string;
  important: boolean;
}

export interface Rule {
  selector: Selector;
  /** [ids, classes, types], compared in order. */
  specificity: Specificity;
  order: number;
  declarations: Declaration[];
  /** For `::before` and `::after`: only their `content` is read. */
  pseudo?: 'before' | 'after';
}

export interface StyleSheet {
  rules: Rule[];
  /** Declarations of `@page` rules without a page selector, in order. */
  page: Declaration[];
  /** Declarations of `@page :first` rules, in order. */
  firstPage: Declaration[];
  /** Margin boxes of `@page` and `@page :first` rules, in order. */
  marginBoxes: MarginBox[];
}

/** The margin boxes that become running headers and footers. */
export const MARGIN_BOXES = [
  'top-left',
  'top-center',
  'top-right',
  'bottom-left',
  'bottom-center',
  'bottom-right',
] as const;
export type MarginBoxName = (typeof MARGIN_BOXES)[number];

export interface MarginBox {
  name: MarginBoxName;
  first: boolean;
  /** `@page :left` (even pages, left to right) or `@page :right` (odd pages). */
  side?: 'left' | 'right';
  declarations: Declaration[];
}

const toArray = <T>(list: List<T> | null | undefined): T[] => (list ? list.toArray() : []);

function rawText(node: CssNode | null | undefined): string {
  return node && node.type === 'Raw' ? node.value : '';
}

function declarationsOf(block: CssNode | null): Declaration[] {
  if (block?.type !== 'Block') return [];
  const out: Declaration[] = [];
  for (const child of toArray(block.children)) {
    if (child.type !== 'Declaration') continue;
    out.push({
      property: child.property.toLowerCase(),
      value: rawText(child.value).trim(),
      important: child.important !== false,
    });
  }
  return out;
}

/** Parses the text of every style element, in document order. */
export function parseStyleSheets(texts: string[], report: Report): StyleSheet {
  const total = texts.reduce((sum, text) => sum + text.length, 0);
  if (total > LIMITS.cssChars) {
    throw new HtmlError('html.too_large', `The CSS is longer than ${LIMITS.cssChars} characters.`);
  }
  const sheet: StyleSheet = { rules: [], page: [], firstPage: [], marginBoxes: [] };
  let order = 0;
  const collect = (nodes: CssNode[]) => {
    for (const node of nodes) {
      if (node.type === 'Atrule') {
        const name = node.name.toLowerCase();
        const prelude = rawText(node.prelude).trim().toLowerCase();
        if (name === 'page') {
          const side = prelude === ':left' ? 'left' : prelude === ':right' ? 'right' : undefined;
          const known = prelude === '' || prelude === ':first' || side !== undefined;
          for (const box of toArray(node.block?.type === 'Block' ? node.block.children : null)) {
            if (box.type !== 'Atrule') continue;
            const name = box.name.toLowerCase();
            if (known && (MARGIN_BOXES as readonly string[]).includes(name)) {
              sheet.marginBoxes.push({
                name: name as MarginBoxName,
                first: prelude === ':first',
                ...(side && { side }),
                declarations: declarationsOf(box.block),
              });
            } else report.add(`page margin box @${name}`);
          }
          if (prelude === '') sheet.page.push(...declarationsOf(node.block));
          else if (prelude === ':first') sheet.firstPage.push(...declarationsOf(node.block));
          else if (side) {
            // Margin boxes only: other declarations of a side are not taken.
            for (const d of declarationsOf(node.block))
              report.add(`@page ${prelude} ${d.property}`);
          } else report.add(`@page ${prelude}`);
        } else if (name === 'media') {
          // We make print: rules for print or all media apply, others do not.
          if (prelude === 'print' || prelude === 'all') collect(toArray(node.block?.children));
          else if (prelude !== 'screen') report.add(`media ${prelude}`);
        } else report.add(`at-rule ${name}`);
        continue;
      }
      if (node.type !== 'Rule' || node.prelude.type !== 'SelectorList') continue;
      const declarations = declarationsOf(node.block);
      for (const selector of toArray(node.prelude.children)) {
        const compiled = compileSelector(selector, report);
        if (!compiled) continue;
        if (sheet.rules.length >= LIMITS.rules) {
          throw new HtmlError('html.too_large', `More than ${LIMITS.rules} style rules.`);
        }
        sheet.rules.push({
          selector: compiled.selector,
          specificity: compiled.specificity,
          order: order++,
          declarations,
          ...(compiled.pseudo && { pseudo: compiled.pseudo }),
        });
      }
    }
  };
  for (const text of texts) {
    const ast = parse(text, {
      context: 'stylesheet',
      parseValue: false,
      parseAtrulePrelude: false,
      parseCustomProperty: false,
      onParseError: () => report.add('css syntax'),
    });
    if (ast.type === 'StyleSheet') collect(toArray(ast.children));
  }
  return sheet;
}

/** Parses a `style` attribute. */
export function parseStyleAttribute(text: string, report: Report): Declaration[] {
  const ast = parse(text, {
    context: 'declarationList',
    parseValue: false,
    parseCustomProperty: false,
    onParseError: () => report.add('css syntax'),
  });
  if (ast.type !== 'DeclarationList') return [];
  return toArray(ast.children).flatMap((child) =>
    child.type === 'Declaration'
      ? [
          {
            property: child.property.toLowerCase(),
            value: rawText(child.value).trim(),
            important: child.important !== false,
          },
        ]
      : [],
  );
}

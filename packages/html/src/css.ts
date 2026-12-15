// Style sheets and style attributes: rules with selectors we can match, and declarations as text.
/// <reference path="./css-tree.d.ts" />
import type { CssNode, List } from 'css-tree';
import parse from 'css-tree/parser';
import type { ElementNode } from './dom';
import { HtmlError, LIMITS, type Report } from './report';

export interface Declaration {
  property: string;
  value: string;
  important: boolean;
}

/** One compound selector: every part must match the same element. */
interface Compound {
  tag?: string;
  id?: string;
  classes: string[];
}

/** Compounds from right to left, each with the combinator that joins it to the next one on its left. */
type Selector = { compound: Compound; combinator: ' ' | '>' | undefined }[];

export interface Rule {
  selector: Selector;
  /** [ids, classes, types], compared in order. */
  specificity: [number, number, number];
  order: number;
  declarations: Declaration[];
}

export interface StyleSheet {
  rules: Rule[];
  /** Declarations of `@page` rules without a page selector, in order. */
  page: Declaration[];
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

/** Compiles a selector we support, or returns undefined after naming what is not supported. */
function compileSelector(node: CssNode, report: Report): Rule['specificity'] | undefined {
  if (node.type !== 'Selector') return undefined;
  const specificity: Rule['specificity'] = [0, 0, 0];
  for (const part of toArray(node.children)) {
    if (part.type === 'IdSelector') specificity[0] += 1;
    else if (part.type === 'ClassSelector') specificity[1] += 1;
    else if (part.type === 'TypeSelector') {
      if (part.name !== '*') specificity[2] += 1;
    } else if (part.type === 'Combinator') {
      if (part.name !== ' ' && part.name !== '>') {
        report.add(`selector combinator ${part.name}`);
        return undefined;
      }
    } else {
      report.add(`selector ${part.type}`);
      return undefined;
    }
  }
  return specificity;
}

function selectorOf(node: CssNode): Selector {
  const compounds: Compound[] = [{ classes: [] }];
  // combinators[i] joins compounds[i] to compounds[i + 1].
  const combinators: (' ' | '>')[] = [];
  for (const part of toArray(node.type === 'Selector' ? node.children : null)) {
    const compound = compounds[compounds.length - 1] as Compound;
    if (part.type === 'Combinator') {
      combinators.push(part.name === '>' ? '>' : ' ');
      compounds.push({ classes: [] });
    } else if (part.type === 'TypeSelector') {
      if (part.name !== '*') compound.tag = part.name.toLowerCase();
    } else if (part.type === 'IdSelector') compound.id = part.name;
    else if (part.type === 'ClassSelector') compound.classes.push(part.name);
  }
  // Right to left; each entry holds the combinator that joins it to the compound on its left.
  return compounds
    .map((compound, i) => ({ compound, combinator: i === 0 ? undefined : combinators[i - 1] }))
    .reverse();
}

/** Parses the text of every style element, in document order. */
export function parseStyleSheets(texts: string[], report: Report): StyleSheet {
  const total = texts.reduce((sum, text) => sum + text.length, 0);
  if (total > LIMITS.cssChars) {
    throw new HtmlError('html.too_large', `The CSS is longer than ${LIMITS.cssChars} characters.`);
  }
  const sheet: StyleSheet = { rules: [], page: [] };
  let order = 0;
  const collect = (nodes: CssNode[]) => {
    for (const node of nodes) {
      if (node.type === 'Atrule') {
        const name = node.name.toLowerCase();
        const prelude = rawText(node.prelude).trim().toLowerCase();
        if (name === 'page' && prelude === '') {
          sheet.page.push(...declarationsOf(node.block));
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
        const specificity = compileSelector(selector, report);
        if (!specificity) continue;
        if (sheet.rules.length >= LIMITS.rules) {
          throw new HtmlError('html.too_large', `More than ${LIMITS.rules} style rules.`);
        }
        sheet.rules.push({
          selector: selectorOf(selector),
          specificity,
          order: order++,
          declarations,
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

function matchesCompound(element: ElementNode, compound: Compound): boolean {
  if (compound.tag !== undefined && element.tag !== compound.tag) return false;
  if (compound.id !== undefined && element.id !== compound.id) return false;
  return compound.classes.every((name) => element.classes.includes(name));
}

/** Whether a rule's selector matches the element. */
export function matches(element: ElementNode, selector: Selector): boolean {
  const first = selector[0];
  if (!first || !matchesCompound(element, first.compound)) return false;
  let current: ElementNode | undefined = element;
  for (let i = 1; i < selector.length; i += 1) {
    const { compound } = selector[i] as Selector[number];
    const combinator = selector[i - 1]?.combinator;
    if (combinator === '>') {
      current = current?.parent;
      if (!current || !matchesCompound(current, compound)) return false;
    } else {
      current = current?.parent;
      while (current && !matchesCompound(current, compound)) current = current.parent;
      if (!current) return false;
    }
  }
  return true;
}

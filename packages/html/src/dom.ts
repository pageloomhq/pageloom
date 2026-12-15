// The parsed document as a small tree of our own, built from parse5's tree with limits checked.
import { parse } from 'parse5';
import type { Report } from './report';
import { HtmlError, LIMITS } from './report';

export interface TextNode {
  kind: 'text';
  text: string;
}

export interface ElementNode {
  kind: 'element';
  tag: string;
  id?: string;
  classes: string[];
  attrs: Map<string, string>;
  parent?: ElementNode;
  children: Node[];
}

export type Node = TextNode | ElementNode;

// parse5's default tree adapter, typed only as far as we read it.
type P5Node = {
  nodeName: string;
  tagName?: string;
  value?: string;
  attrs?: { name: string; value: string }[];
  childNodes?: P5Node[];
  content?: P5Node;
};

/** Elements whose content is never rendered or read as text. */
const DROPPED = new Set(['head', 'script', 'noscript', 'template', 'iframe', 'object', 'embed']);

/** Parses HTML and returns the `html` element, with the text of every `style` element. */
export function parseDocument(
  html: string,
  report: Report,
): { root: ElementNode; styles: string[] } {
  if (html.length > LIMITS.htmlChars) {
    throw new HtmlError(
      'html.too_large',
      `The HTML is longer than ${LIMITS.htmlChars} characters.`,
    );
  }
  const document = parse(html) as unknown as P5Node;
  const styles: string[] = [];
  let count = 0;

  const convert = (node: P5Node, parent: ElementNode | undefined, depth: number): Node[] => {
    if (node.nodeName === '#text') return [{ kind: 'text', text: node.value ?? '' }];
    if (node.nodeName.startsWith('#')) return [];
    const tag = (node.tagName ?? node.nodeName).toLowerCase();
    if (tag === 'style') {
      styles.push((node.childNodes ?? []).map((child) => child.value ?? '').join(''));
      return [];
    }
    if (tag === 'head') {
      for (const child of node.childNodes ?? []) convert(child, parent, depth + 1);
      return [];
    }
    if (DROPPED.has(tag)) {
      report.add(`element ${tag}`);
      return [];
    }
    count += 1;
    if (count > LIMITS.elements) {
      throw new HtmlError('html.too_large', `More than ${LIMITS.elements} elements.`);
    }
    if (depth > LIMITS.depth) {
      throw new HtmlError('html.too_deep', `Elements nest deeper than ${LIMITS.depth} levels.`);
    }
    const attrs = new Map<string, string>();
    for (const { name, value } of node.attrs ?? []) {
      if (name.startsWith('on')) report.add('attribute on*');
      else attrs.set(name.toLowerCase(), value);
    }
    const element: ElementNode = {
      kind: 'element',
      tag,
      classes: (attrs.get('class') ?? '').split(' ').filter((c) => c.length > 0),
      attrs,
      children: [],
      ...(parent && { parent }),
    };
    const id = attrs.get('id');
    if (id) element.id = id;
    for (const child of node.childNodes ?? [])
      element.children.push(...convert(child, element, depth + 1));
    return [element];
  };

  for (const child of document.childNodes ?? []) {
    if (child.nodeName !== 'html') continue;
    const [root] = convert(child, undefined, 0);
    if (root?.kind === 'element') return { root, styles };
  }
  throw new HtmlError('html.invalid', 'The document has no html element.');
}

// Selectors: compiled from css-tree's tree, matched against our elements from right to left.
import type { CssNode, List } from 'css-tree';
import type { ElementNode } from './dom';
import { HtmlError, type Report } from './report';

type AttributeTest = { name: string; op: string | null; value: string; caseless: boolean };

type Pseudo =
  | { kind: 'nth'; a: number; b: number; last: boolean; ofType: boolean }
  | { kind: 'root' | 'empty' }
  | { kind: 'not'; selectors: Selector[] };

/** One compound selector: every part must match the same element. */
export interface Compound {
  tag?: string;
  id?: string;
  classes: string[];
  attributes: AttributeTest[];
  pseudos: Pseudo[];
}

export type Combinator = ' ' | '>' | '+' | '~';

/** Compounds from right to left; each holds the combinator that joins it to the compound on its left. */
export type Selector = { compound: Compound; combinator: Combinator | undefined }[];

export type Specificity = [number, number, number];

const MAX_COMPOUNDS = 16;

const toArray = <T>(list: List<T> | null | undefined): T[] => (list ? list.toArray() : []);

const NTH: Record<string, { last: boolean; ofType: boolean }> = {
  'nth-child': { last: false, ofType: false },
  'nth-last-child': { last: true, ofType: false },
  'nth-of-type': { last: false, ofType: true },
  'nth-last-of-type': { last: true, ofType: true },
};
const FIXED: Record<string, Pseudo> = {
  'first-child': { kind: 'nth', a: 0, b: 1, last: false, ofType: false },
  'last-child': { kind: 'nth', a: 0, b: 1, last: true, ofType: false },
  'first-of-type': { kind: 'nth', a: 0, b: 1, last: false, ofType: true },
  'last-of-type': { kind: 'nth', a: 0, b: 1, last: true, ofType: true },
  root: { kind: 'root' },
  empty: { kind: 'empty' },
};

/** An+B from `a` and `b` as css-tree gives them (`"2"`, `"-1"`, `"+"`, `null`). */
function anPlusB(node: CssNode): { a: number; b: number } | undefined {
  if (node.type === 'Identifier') {
    const name = node.name.toLowerCase();
    if (name === 'odd') return { a: 2, b: 1 };
    if (name === 'even') return { a: 2, b: 0 };
    return undefined;
  }
  if (node.type !== 'AnPlusB') return undefined;
  const number = (text: string | null, fallback: number) => {
    if (text === null) return fallback;
    if (text === '' || text === '+') return 1;
    if (text === '-') return -1;
    const n = Number(text);
    return Number.isInteger(n) ? n : Number.NaN;
  };
  const a = number(node.a, 0);
  const b = number(node.b, 0);
  return Number.isNaN(a) || Number.isNaN(b) ? undefined : { a, b };
}

/** Compiles a selector, or returns undefined after naming the part we do not support. */
export function compileSelector(
  node: CssNode,
  report: Report,
): { selector: Selector; specificity: Specificity; pseudo?: 'before' | 'after' } | undefined {
  if (node.type !== 'Selector') return undefined;
  // `::before` and `::after`, which only `content` is read for (adr/0121): last in the selector.
  let pseudo: 'before' | 'after' | undefined;
  const specificity: Specificity = [0, 0, 0];
  const compounds: Compound[] = [{ classes: [], attributes: [], pseudos: [] }];
  const combinators: Combinator[] = [];
  for (const part of toArray(node.children)) {
    const compound = compounds[compounds.length - 1] as Compound;
    if (pseudo) {
      report.add(`selector after ::${pseudo}`);
      return undefined;
    }
    switch (part.type) {
      case 'Combinator': {
        const name = part.name as Combinator;
        if (!['>', '+', '~', ' '].includes(name)) {
          report.add(`selector combinator ${name}`);
          return undefined;
        }
        if (combinators.length >= MAX_COMPOUNDS) {
          report.add('selector longer than 16 parts');
          return undefined;
        }
        combinators.push(name);
        compounds.push({ classes: [], attributes: [], pseudos: [] });
        break;
      }
      case 'TypeSelector':
        if (part.name.includes('|')) {
          report.add('selector namespace');
          return undefined;
        }
        if (part.name !== '*') {
          compound.tag = part.name.toLowerCase();
          specificity[2] += 1;
        }
        break;
      case 'IdSelector':
        compound.id = part.name;
        specificity[0] += 1;
        break;
      case 'ClassSelector':
        compound.classes.push(part.name);
        specificity[1] += 1;
        break;
      case 'AttributeSelector': {
        const value = part.value
          ? part.value.type === 'Identifier'
            ? part.value.name
            : part.value.value
          : '';
        compound.attributes.push({
          name: part.name.name.toLowerCase(),
          op: part.matcher,
          value,
          caseless: (part.flags ?? '').toLowerCase() === 'i',
        });
        specificity[1] += 1;
        break;
      }
      case 'PseudoClassSelector': {
        const name = part.name.toLowerCase();
        if (name === 'before' || name === 'after') {
          pseudo = name;
          specificity[2] += 1;
          break;
        }
        const fixed = FIXED[name];
        const nth = NTH[name];
        if (fixed) compound.pseudos.push(fixed);
        else if (nth) {
          const arg = toArray(part.children)[0];
          const ab = arg?.type === 'Nth' && !arg.selector ? anPlusB(arg.nth) : undefined;
          if (!ab) {
            report.add(`selector :${name}`);
            return undefined;
          }
          compound.pseudos.push({ kind: 'nth', ...ab, ...nth });
        } else if (name === 'not') {
          const list = toArray(part.children)[0];
          const selectors: Selector[] = [];
          let most: Specificity = [0, 0, 0];
          for (const inner of toArray(list?.type === 'SelectorList' ? list.children : null)) {
            const compiled = compileSelector(inner, report);
            if (!compiled) return undefined;
            selectors.push(compiled.selector);
            if (compare(compiled.specificity, most) > 0) most = compiled.specificity;
          }
          if (selectors.length === 0) {
            report.add('selector :not');
            return undefined;
          }
          compound.pseudos.push({ kind: 'not', selectors });
          for (let i = 0; i < 3; i += 1) specificity[i] = (specificity[i] ?? 0) + (most[i] ?? 0);
          break;
        } else {
          report.add(`selector :${name}`);
          return undefined;
        }
        specificity[1] += 1;
        break;
      }
      case 'PseudoElementSelector': {
        const name = part.name.toLowerCase();
        if (name !== 'before' && name !== 'after') {
          report.add(`selector ::${name}`);
          return undefined;
        }
        pseudo = name;
        specificity[2] += 1;
        break;
      }
      default:
        report.add(`selector ${part.type}`);
        return undefined;
    }
  }
  const selector = compounds
    .map((compound, i) => ({ compound, combinator: i === 0 ? undefined : combinators[i - 1] }))
    .reverse();
  return { selector, specificity, ...(pseudo && { pseudo }) };
}

export function compare(a: Specificity, b: Specificity): number {
  for (let i = 0; i < 3; i += 1) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

const elementChildren = (parent: ElementNode | undefined, self: ElementNode) =>
  parent ? parent.children.filter((n): n is ElementNode => n.kind === 'element') : [self];

function matchesAttribute(element: ElementNode, test: AttributeTest): boolean {
  const actual = element.attrs.get(test.name);
  if (actual === undefined) return false;
  if (test.op === null) return true;
  const have = test.caseless ? actual.toLowerCase() : actual;
  const want = test.caseless ? test.value.toLowerCase() : test.value;
  switch (test.op) {
    case '=':
      return have === want;
    case '~=':
      return want !== '' && have.split(' ').includes(want);
    case '|=':
      return have === want || have.startsWith(`${want}-`);
    case '^=':
      return want !== '' && have.startsWith(want);
    case '$=':
      return want !== '' && have.endsWith(want);
    case '*=':
      return want !== '' && have.includes(want);
    default:
      return false;
  }
}

function matchesPseudo(element: ElementNode, pseudo: Pseudo, budget: Budget): boolean {
  switch (pseudo.kind) {
    case 'root':
      return element.parent === undefined;
    case 'empty':
      return element.children.every((n) => n.kind === 'text' && n.text === '');
    case 'not':
      return !pseudo.selectors.some((selector) => matches(element, selector, budget));
    case 'nth': {
      let siblings = elementChildren(element.parent, element);
      if (pseudo.ofType) siblings = siblings.filter((s) => s.tag === element.tag);
      if (pseudo.last) siblings = siblings.slice().reverse();
      const n = siblings.indexOf(element) + 1;
      if (pseudo.a === 0) return n === pseudo.b;
      const k = (n - pseudo.b) / pseudo.a;
      return Number.isInteger(k) && k >= 0;
    }
  }
}

function matchesCompound(element: ElementNode, compound: Compound, budget: Budget): boolean {
  if (compound.tag !== undefined && element.tag !== compound.tag) return false;
  if (compound.id !== undefined && element.id !== compound.id) return false;
  if (!compound.classes.every((name) => element.classes.includes(name))) return false;
  if (!compound.attributes.every((test) => matchesAttribute(element, test))) return false;
  return compound.pseudos.every((pseudo) => matchesPseudo(element, pseudo, budget));
}

const previousSibling = (element: ElementNode): ElementNode | undefined => {
  const siblings = elementChildren(element.parent, element);
  return siblings[siblings.indexOf(element) - 1];
};

/** Steps of selector matching left for one document; hostile selectors run out of it. */
export interface Budget {
  left: number;
}

/** Whether the selector matches, trying every way back along its combinators. */
function matchFrom(element: ElementNode, selector: Selector, i: number, budget: Budget): boolean {
  budget.left -= 1;
  if (budget.left < 0) {
    throw new HtmlError('html.too_complex', 'The style rules take too long to match.');
  }
  const entry = selector[i];
  if (!entry) return true;
  if (!matchesCompound(element, entry.compound, budget)) return false;
  const combinator = entry.combinator;
  if (combinator === undefined) return true;
  if (combinator === '>')
    return !!element.parent && matchFrom(element.parent, selector, i + 1, budget);
  if (combinator === '+') {
    const previous = previousSibling(element);
    return !!previous && matchFrom(previous, selector, i + 1, budget);
  }
  const step = combinator === ' ' ? (e: ElementNode) => e.parent : previousSibling;
  for (let next = step(element); next; next = step(next)) {
    if (matchFrom(next, selector, i + 1, budget)) return true;
  }
  return false;
}

export function matches(element: ElementNode, selector: Selector, budget: Budget): boolean {
  return matchFrom(element, selector, 0, budget);
}

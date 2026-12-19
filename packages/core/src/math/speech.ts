// Spoken text of a formula (adr/0120), for the alternative text of formulas in tagged PDFs and for screen
// readers: the prototype's rules ("the fraction 1 over n squared, end fraction"). English only for now.
import { type ChemToken, chemTokens } from './chem';
import type { AccentKind, MathNode, MathRow } from './types';

const CHARS: Record<string, string> = {
  '+': 'plus',
  '-': 'minus',
  '−': 'minus',
  '=': 'equals',
  '<': 'is less than',
  '>': 'is greater than',
  '!': 'factorial',
  '*': 'times',
  '/': 'divided by',
  '(': 'open paren',
  ')': 'close paren',
  '[': 'open bracket',
  ']': 'close bracket',
  "'": 'prime',
};

const SYMBOLS: Record<string, string> = {
  pm: 'plus or minus',
  mp: 'minus or plus',
  times: 'times',
  cdot: 'times',
  div: 'divided by',
  leq: 'is less than or equal to',
  le: 'is less than or equal to',
  geq: 'is greater than or equal to',
  ge: 'is greater than or equal to',
  neq: 'is not equal to',
  ne: 'is not equal to',
  approx: 'is approximately equal to',
  equiv: 'is equivalent to',
  infty: 'infinity',
  to: 'tends to',
  rightarrow: 'right arrow',
  leftarrow: 'left arrow',
  Rightarrow: 'implies',
  Leftrightarrow: 'if and only if',
  in: 'is in',
  notin: 'is not in',
  subset: 'is a subset of',
  cup: 'union',
  cap: 'intersection',
  partial: 'partial',
  nabla: 'del',
  forall: 'for all',
  exists: 'there exists',
  ldots: 'dot dot dot',
  cdots: 'dot dot dot',
  varepsilon: 'epsilon',
  vartheta: 'theta',
  varphi: 'phi',
  varpi: 'pi',
  varrho: 'rho',
  varsigma: 'sigma',
};

const FUNCTIONS: Record<string, string> = {
  sin: 'sine',
  cos: 'cosine',
  tan: 'tangent',
  log: 'log',
  ln: 'natural log',
  exp: 'exponential',
  det: 'determinant',
};

const BIG: Record<string, string> = {
  sum: 'the sum',
  prod: 'the product',
  int: 'the integral',
  oint: 'the contour integral',
  iint: 'the double integral',
  lim: 'the limit',
};

const DELIMS: Record<string, [string, string]> = {
  '(': ['open paren', 'close paren'],
  '[': ['open bracket', 'close bracket'],
  '{': ['open brace', 'close brace'],
  '⟨': ['open angle', 'close angle'],
};

const join = (parts: readonly string[]) =>
  parts
    .filter((part) => part !== '')
    .join(' ')
    .replace(/ ,/g, ',')
    .replace(/ {2,}/g, ' ')
    .trim();

const ACCENT_WORDS: Record<AccentKind, string> = {
  hat: 'hat',
  bar: 'bar',
  vec: '',
  dot: 'dot',
  ddot: 'double dot',
  tilde: 'tilde',
};

function speakRow(row: MathRow): string {
  return join(row.items.map(speakNode));
}

function cellsOf(node: Extract<MathNode, { t: 'matrix' }>, r: number) {
  return node.cells.slice(r * node.cols, (r + 1) * node.cols).map(speakRow);
}

function speakNode(node: MathNode): string {
  switch (node.t) {
    case 'char':
      return CHARS[node.v] ?? node.v;
    case 'sym':
      return SYMBOLS[node.name] ?? node.name;
    case 'fn':
      return `${FUNCTIONS[node.name] ?? node.name} of`;
    case 'text':
      return node.v;
    case 'space':
      return '';
    case 'frac':
      return `the fraction ${speakRow(node.num)} over ${speakRow(node.den)}, end fraction,`;
    case 'sup': {
      const body = speakRow(node.body);
      if (body === '2') return 'squared';
      if (body === '3') return 'cubed';
      return `to the power ${body},`;
    }
    case 'sub':
      return `sub ${speakRow(node.body)},`;
    case 'sqrt':
      return `the square root of ${speakRow(node.body)}, end root,`;
    case 'accent': {
      const body = speakRow(node.body);
      return node.kind === 'vec' ? `vector ${body}` : `${body} ${ACCENT_WORDS[node.kind]}`;
    }
    case 'root':
      return `the root of index ${speakRow(node.index)} of ${speakRow(node.body)}, end root,`;
    case 'delim': {
      const body = speakRow(node.body);
      if (node.left === '|' && node.right === '|') return `the absolute value of ${body},`;
      const [open, close] = DELIMS[node.left] ?? ['', ''];
      return join([open, body, node.right === '' ? '' : (close ?? '')]);
    }
    case 'bigop': {
      const name = BIG[node.name] ?? node.name;
      if (node.name === 'lim') {
        return node.lower.items.length ? `${name} as ${speakRow(node.lower)} of` : `${name} of`;
      }
      const from = node.lower.items.length ? ` from ${speakRow(node.lower)}` : '';
      const to = node.upper.items.length ? ` to ${speakRow(node.upper)}` : '';
      return `${name}${from}${to} of`;
    }
    case 'matrix': {
      const rows = Array.from({ length: node.rows }, (_, r) => cellsOf(node, r));
      if (node.kind === 'aligned') {
        const said = rows.map((cells) => join(cells));
        return `${node.rows} aligned equations; ${said.join('; ')}; end equations,`;
      }
      if (node.kind === 'cases') {
        const said = rows.map(([value = '', ...rest]) =>
          rest.some(Boolean) ? `${value} if ${join(rest)}` : value,
        );
        return `${node.rows} cases; ${said.join('; ')}; end cases,`;
      }
      const listed = rows.map((cells, r) => `row ${r + 1}: ${cells.join(', ')}`).join('; ');
      const size = `${node.rows} by ${node.cols}`;
      if (node.kind === 'vmatrix') return `the ${size} determinant; ${listed}; end determinant,`;
      return `a ${size} matrix; ${listed}; end matrix,`;
    }
    case 'ce':
      return speakChemistry(node.text);
  }
}

const STATES: Record<string, string> = { aq: 'aqueous', s: 'solid', l: 'liquid', g: 'gas' };
const ARROWS: Record<string, string> = {
  '->': 'gives',
  '<-': 'is formed from',
  '<=>': 'is in equilibrium with',
  '<->': 'resonates with',
};

function speakTokens(tokens: readonly ChemToken[]): string {
  return join(
    tokens.map((token): string => {
      switch (token.t) {
        case 'element':
          return token.symbol;
        case 'coefficient':
        case 'count':
          return token.v;
        case 'charge':
          return `charge ${token.v.replace('+', ' plus').replace('-', ' minus')},`;
        case 'isotope':
          return `${token.mass}`;
        case 'state':
          return STATES[token.v] ?? token.v;
        case 'plus':
          return 'plus';
        case 'dot':
          return 'dot';
        case 'arrow': {
          const above = token.above?.length ? `, ${speakTokens(token.above)},` : '';
          return `${ARROWS[token.kind] ?? 'gives'}${above}`;
        }
        case 'gas':
          return 'gas';
        case 'precipitate':
          return 'precipitate';
        case 'symbol':
          return SYMBOLS[token.name] ?? token.name;
        case 'text':
          return token.v;
        default:
          return '';
      }
    }),
  );
}

function speakChemistry(text: string): string {
  const parsed = chemTokens(text);
  return parsed.ok ? speakTokens(parsed.tokens) : text;
}

/** The spoken text of a formula, without a trailing comma. */
export function speakMath(tree: MathRow): string {
  return speakRow(tree).replace(/,$/, '');
}

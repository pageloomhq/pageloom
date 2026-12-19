// The commands of the supported LaTeX subset (docs/specs/math-chem-design.md, section 4).
import type { AccentKind, BigOpName, Delim, MatrixKind, SpaceName } from './types';

export const GREEK = [
  'alpha',
  'beta',
  'gamma',
  'delta',
  'epsilon',
  'varepsilon',
  'zeta',
  'eta',
  'theta',
  'vartheta',
  'iota',
  'kappa',
  'lambda',
  'mu',
  'nu',
  'xi',
  'pi',
  'varpi',
  'rho',
  'varrho',
  'sigma',
  'varsigma',
  'tau',
  'upsilon',
  'phi',
  'varphi',
  'chi',
  'psi',
  'omega',
  'Gamma',
  'Delta',
  'Theta',
  'Lambda',
  'Xi',
  'Pi',
  'Sigma',
  'Upsilon',
  'Phi',
  'Psi',
  'Omega',
] as const;

export const SYMBOLS = [
  'pm',
  'mp',
  'times',
  'cdot',
  'div',
  'leq',
  'le',
  'geq',
  'ge',
  'neq',
  'ne',
  'approx',
  'equiv',
  'propto',
  'infty',
  'to',
  'rightarrow',
  'leftarrow',
  'Rightarrow',
  'Leftarrow',
  'leftrightarrow',
  'Leftrightarrow',
  'mapsto',
  'partial',
  'nabla',
  'in',
  'notin',
  'subset',
  'subseteq',
  'supset',
  'supseteq',
  'cup',
  'cap',
  'setminus',
  'emptyset',
  'forall',
  'exists',
  'neg',
  'land',
  'lor',
  'ldots',
  'cdots',
  'vdots',
  'ddots',
  'circ',
  'angle',
  'perp',
  'parallel',
  'sim',
  'simeq',
  'cong',
  'll',
  'gg',
  'prime',
  'degree',
  'ast',
  'star',
  'bullet',
  'hbar',
  'ell',
  'Re',
  'Im',
  'aleph',
  'mid',
  'Vert',
  'langle',
  'rangle',
  'lfloor',
  'rfloor',
  'lceil',
  'rceil',
  'backslash',
] as const;

export const FUNCTIONS = [
  'sin',
  'cos',
  'tan',
  'sec',
  'csc',
  'cot',
  'arcsin',
  'arccos',
  'arctan',
  'sinh',
  'cosh',
  'tanh',
  'log',
  'ln',
  'lg',
  'exp',
  'max',
  'min',
  'sup',
  'inf',
  'det',
  'gcd',
  'deg',
  'dim',
  'ker',
  'arg',
] as const;

export const BIG_OPS: readonly BigOpName[] = ['sum', 'prod', 'int', 'oint', 'iint', 'lim'];

export const MATRIX_KINDS: readonly MatrixKind[] = [
  'pmatrix',
  'bmatrix',
  'vmatrix',
  'Bmatrix',
  'matrix',
  'cases',
  'aligned',
];

export const ACCENTS: readonly AccentKind[] = ['hat', 'bar', 'vec', 'dot', 'ddot', 'tilde'];

/** Other spellings of the accents, read on the way in; the canonical LaTeX uses the kind's name. */
export const ACCENT_ALIASES: ReadonlyMap<string, AccentKind> = new Map([
  ['overline', 'bar'],
  ['widehat', 'hat'],
  ['widetilde', 'tilde'],
  ['overrightarrow', 'vec'],
]);

export const SPACES: readonly SpaceName[] = [',', ':', ';', '!', 'quad', 'qquad'];

/** Delimiters after `\left` and `\right`, as written in LaTeX. */
export const DELIM_LATEX: Record<Delim, string> = {
  '(': '(',
  ')': ')',
  '[': '[',
  ']': ']',
  '{': '\\{',
  '}': '\\}',
  '|': '|',
  '‖': '\\|',
  '⟨': '\\langle',
  '⟩': '\\rangle',
  '': '.',
};

/** Characters a formula may hold as they are; `{` and `}` are written `\{` and `\}`. */
export const ASCII_CHARS = new Set([
  ...'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789',
  ..."+-*/=<>()[]|,;:.!'?@",
]);

/** Characters that LaTeX gives a meaning and a formula cannot hold as plain characters. */
export const RESERVED = new Set(['\\', '{', '}', '^', '_', '&', '#', '%', '$', '~']);

export const SYMBOL_SET = new Set<string>([...GREEK, ...SYMBOLS]);
export const FUNCTION_SET = new Set<string>(FUNCTIONS);

/** Characters escaped inside `\text{…}`, and the command written for each. */
export const TEXT_ESCAPES: Record<string, string> = {
  '{': '\\{',
  '}': '\\}',
  '%': '\\%',
  '&': '\\&',
  '#': '\\#',
  $: '\\$',
  _: '\\_',
  '\\': '\\textbackslash{}',
  '^': '\\textasciicircum{}',
  '~': '\\textasciitilde{}',
};

export const MOST_LATEX_LENGTH = 10_000;
export const MOST_DEPTH = 64;
/** Grids from LaTeX; the editor stops at 10 × 10. */
export const MOST_MATRIX_SIDE = 50;

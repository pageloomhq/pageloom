// What each character and command of a formula draws, and its TeX atom class (adr/0115): variables in the
// Mathematical Italic block, upright digits and upright capital Greek, operators by class.

export type AtomKind = 'ord' | 'op' | 'bin' | 'rel' | 'open' | 'close' | 'punct' | 'inner';

export interface Atom {
  /** The code point drawn. */
  code: number;
  kind: AtomKind;
  /** Whether the glyph may stretch (delimiters). */
  fence?: boolean;
}

/** Mathematical italic for a Latin letter; italic h is U+210E, outside the block. */
export function italicLetter(c: string): number | undefined {
  const code = c.charCodeAt(0);
  if (c === 'h') return 0x210e;
  if (code >= 0x61 && code <= 0x7a) return 0x1d44e + code - 0x61;
  if (code >= 0x41 && code <= 0x5a) return 0x1d434 + code - 0x41;
  return undefined;
}

const GREEK_ITALIC: Record<string, number> = {
  alpha: 0x1d6fc,
  beta: 0x1d6fd,
  gamma: 0x1d6fe,
  delta: 0x1d6ff,
  varepsilon: 0x1d700,
  zeta: 0x1d701,
  eta: 0x1d702,
  theta: 0x1d703,
  iota: 0x1d704,
  kappa: 0x1d705,
  lambda: 0x1d706,
  mu: 0x1d707,
  nu: 0x1d708,
  xi: 0x1d709,
  pi: 0x1d70b,
  rho: 0x1d70c,
  varsigma: 0x1d70d,
  sigma: 0x1d70e,
  tau: 0x1d70f,
  upsilon: 0x1d710,
  varphi: 0x1d711,
  chi: 0x1d712,
  psi: 0x1d713,
  omega: 0x1d714,
  partial: 0x1d715,
  epsilon: 0x1d716,
  vartheta: 0x1d717,
  phi: 0x1d719,
  varrho: 0x1d71a,
  varpi: 0x1d71b,
};

const UPRIGHT: Record<string, [number, AtomKind]> = {
  Gamma: [0x393, 'ord'],
  Delta: [0x394, 'ord'],
  Theta: [0x398, 'ord'],
  Lambda: [0x39b, 'ord'],
  Xi: [0x39e, 'ord'],
  Pi: [0x3a0, 'ord'],
  Sigma: [0x3a3, 'ord'],
  Upsilon: [0x3a5, 'ord'],
  Phi: [0x3a6, 'ord'],
  Psi: [0x3a8, 'ord'],
  Omega: [0x3a9, 'ord'],
  pm: [0xb1, 'bin'],
  mp: [0x2213, 'bin'],
  times: [0xd7, 'bin'],
  cdot: [0x22c5, 'bin'],
  div: [0xf7, 'bin'],
  cup: [0x222a, 'bin'],
  cap: [0x2229, 'bin'],
  setminus: [0x2216, 'bin'],
  land: [0x2227, 'bin'],
  lor: [0x2228, 'bin'],
  circ: [0x2218, 'bin'],
  ast: [0x2217, 'bin'],
  star: [0x22c6, 'bin'],
  bullet: [0x2219, 'bin'],
  leq: [0x2264, 'rel'],
  le: [0x2264, 'rel'],
  geq: [0x2265, 'rel'],
  ge: [0x2265, 'rel'],
  neq: [0x2260, 'rel'],
  ne: [0x2260, 'rel'],
  approx: [0x2248, 'rel'],
  equiv: [0x2261, 'rel'],
  propto: [0x221d, 'rel'],
  to: [0x2192, 'rel'],
  rightarrow: [0x2192, 'rel'],
  leftarrow: [0x2190, 'rel'],
  Rightarrow: [0x21d2, 'rel'],
  Leftarrow: [0x21d0, 'rel'],
  leftrightarrow: [0x2194, 'rel'],
  Leftrightarrow: [0x21d4, 'rel'],
  mapsto: [0x21a6, 'rel'],
  in: [0x2208, 'rel'],
  notin: [0x2209, 'rel'],
  subset: [0x2282, 'rel'],
  subseteq: [0x2286, 'rel'],
  supset: [0x2283, 'rel'],
  supseteq: [0x2287, 'rel'],
  perp: [0x22a5, 'rel'],
  parallel: [0x2225, 'rel'],
  sim: [0x223c, 'rel'],
  simeq: [0x2243, 'rel'],
  cong: [0x2245, 'rel'],
  ll: [0x226a, 'rel'],
  gg: [0x226b, 'rel'],
  mid: [0x2223, 'rel'],
  infty: [0x221e, 'ord'],
  nabla: [0x2207, 'ord'],
  emptyset: [0x2205, 'ord'],
  forall: [0x2200, 'ord'],
  exists: [0x2203, 'ord'],
  neg: [0xac, 'ord'],
  vdots: [0x22ee, 'ord'],
  angle: [0x2220, 'ord'],
  prime: [0x2032, 'ord'],
  degree: [0xb0, 'ord'],
  hbar: [0x210f, 'ord'],
  ell: [0x2113, 'ord'],
  Re: [0x211c, 'ord'],
  Im: [0x2111, 'ord'],
  aleph: [0x2135, 'ord'],
  Vert: [0x2016, 'ord'],
  backslash: [0x5c, 'ord'],
  ldots: [0x2026, 'inner'],
  cdots: [0x22ef, 'inner'],
  ddots: [0x22f1, 'inner'],
  langle: [0x27e8, 'open'],
  rangle: [0x27e9, 'close'],
  lfloor: [0x230a, 'open'],
  rfloor: [0x230b, 'close'],
  lceil: [0x2308, 'open'],
  rceil: [0x2309, 'close'],
};

/** The atom of a command such as `\alpha` or `\leq`. */
export function symbolAtom(name: string): Atom | undefined {
  const italic = GREEK_ITALIC[name];
  if (italic !== undefined) return { code: italic, kind: 'ord' };
  const upright = UPRIGHT[name];
  if (upright)
    return {
      code: upright[0],
      kind: upright[1],
      fence: upright[1] === 'open' || upright[1] === 'close',
    };
  return undefined;
}

const CHARS: Record<string, [number, AtomKind]> = {
  '+': [0x2b, 'bin'],
  '-': [0x2212, 'bin'],
  '*': [0x2217, 'bin'],
  '/': [0x2f, 'ord'],
  '=': [0x3d, 'rel'],
  '<': [0x3c, 'rel'],
  '>': [0x3e, 'rel'],
  ':': [0x3a, 'rel'],
  '(': [0x28, 'open'],
  '[': [0x5b, 'open'],
  '{': [0x7b, 'open'],
  ')': [0x29, 'close'],
  ']': [0x5d, 'close'],
  '}': [0x7d, 'close'],
  '!': [0x21, 'close'],
  '?': [0x3f, 'close'],
  ',': [0x2c, 'punct'],
  ';': [0x3b, 'punct'],
  '.': [0x2e, 'ord'],
  '|': [0x7c, 'ord'],
  "'": [0x2032, 'ord'],
  '@': [0x40, 'ord'],
};

/** The atom of a character of the formula. */
export function charAtom(c: string): Atom {
  const italic = italicLetter(c);
  if (italic !== undefined) return { code: italic, kind: 'ord' };
  const known = CHARS[c];
  if (known)
    return { code: known[0], kind: known[1], fence: known[1] === 'open' || known[1] === 'close' };
  return { code: c.codePointAt(0) ?? 0x20, kind: 'ord' };
}

/** The code point of a delimiter of `\left` and `\right`, or undefined for none. */
export function delimiterCode(delim: string): number | undefined {
  const codes: Record<string, number> = {
    '(': 0x28,
    ')': 0x29,
    '[': 0x5b,
    ']': 0x5d,
    '{': 0x7b,
    '}': 0x7d,
    '|': 0x7c,
    '‖': 0x2016,
    '⟨': 0x27e8,
    '⟩': 0x27e9,
  };
  return codes[delim];
}

export const BIG_OP_CODES = {
  sum: 0x2211,
  prod: 0x220f,
  int: 0x222b,
  oint: 0x222e,
  iint: 0x222c,
} as const;

// TeX's spaces between atoms (The TeXbook, chapter 18): 0 none, 1 thin, 2 medium, 3 thick; negative
// means only in display and text styles.
const S = { ord: 0, op: 1, bin: 2, rel: 3, open: 4, close: 5, punct: 6, inner: 7 } as const;
const TABLE = [
  [0, 1, -2, -3, 0, 0, 0, -1],
  [1, 1, 0, -3, 0, 0, 0, -1],
  [-2, -2, 0, 0, -2, 0, 0, -2],
  [-3, -3, 0, 0, -3, 0, 0, -3],
  [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, -2, -3, 0, 0, 0, -1],
  [-1, -1, 0, -1, -1, -1, -1, -1],
  [-1, 1, -2, -3, -1, 0, -1, -1],
];

/** The space between two atoms in mu (1/18 em): thin 3, medium 4, thick 5. */
export function atomSpace(left: AtomKind, right: AtomKind, script: boolean): number {
  const value = TABLE[S[left]]?.[S[right]] ?? 0;
  if (value < 0 && script) return 0;
  return [0, 3, 4, 5][Math.abs(value)] ?? 0;
}

/** The upright Greek letter a Mathematical Italic one is drawn for. */
function uprightGreek(code: number): number {
  if (code >= 0x1d6e2 && code <= 0x1d6fa) return 0x391 + (code - 0x1d6e2);
  if (code >= 0x1d6fc && code <= 0x1d714) return 0x3b1 + (code - 0x1d6fc);
  const variants = [0x2202, 0x3f5, 0x3d1, 0x3f0, 0x3d5, 0x3f1, 0x3d6];
  return variants[code - 0x1d715] ?? code;
}

let byChar: Map<string, string> | undefined;

/**
 * The command for a character, such as `alpha` for `α` and `leq` for `≤`, where there is one: for
 * MathML and pasted text, whose characters are stored as LaTeX commands (adr/0119).
 */
export function mathSymbolName(char: string): string | undefined {
  if (!byChar) {
    byChar = new Map();
    for (const [name, code] of Object.entries(GREEK_ITALIC)) {
      const upright = String.fromCodePoint(uprightGreek(code));
      if (!byChar.has(upright)) byChar.set(upright, name);
    }
    for (const [name, [code]] of Object.entries(UPRIGHT)) {
      const shown = String.fromCodePoint(code);
      if (!byChar.has(shown)) byChar.set(shown, name);
    }
  }
  return byChar.get(char);
}

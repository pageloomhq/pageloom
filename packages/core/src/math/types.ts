// The math tree (docs/specs/math-chem-design.md, section 3.1; adr/0114). Formulas are stored as canonical
// LaTeX and parsed into this tree; `parse(serialize(t))` equals `t` for every tree.

export interface MathRow {
  items: MathNode[];
}

export type Delim = '(' | ')' | '[' | ']' | '{' | '}' | '|' | '‖' | '⟨' | '⟩' | '';

/** Grids share one node; the kind decides brackets and alignment. */
export type MatrixKind =
  | 'pmatrix'
  | 'bmatrix'
  | 'vmatrix'
  | 'Bmatrix'
  | 'matrix'
  | 'cases'
  /** Equations lined up at `&`: columns alternate right and left aligned (adr/0158). */
  | 'aligned';

/** Marks over a formula (adr/0158). `\overline` reads as `bar`, `\widehat` as `hat` and so on. */
export type AccentKind = 'hat' | 'bar' | 'vec' | 'dot' | 'ddot' | 'tilde';

export type BigOpName = 'sum' | 'prod' | 'int' | 'oint' | 'iint' | 'lim';

/** `\,` `\:` `\;` `\!` `\quad` `\qquad`: kept so the LaTeX round-trips; layout uses its own spacing. */
export type SpaceName = ',' | ':' | ';' | '!' | 'quad' | 'qquad';

export type MathNode =
  /** A letter, digit or operator character. */
  | { t: 'char'; v: string }
  /** `\alpha`, `\pm`, `\infty` …: the name without the backslash. */
  | { t: 'sym'; name: string }
  /** `\sin`, `\log` …: upright function names. */
  | { t: 'fn'; name: string }
  /** `\text{…}`, or `\mathrm{…}` when `font` is `rm`: upright, shaped as normal text. */
  | { t: 'text'; v: string; font?: 'rm' }
  /** `\frac`, or `\dfrac` / `\tfrac` when `style` is set. */
  | { t: 'frac'; num: MathRow; den: MathRow; style?: 'display' | 'text' }
  /** Attaches to the previous atom at layout time. */
  | { t: 'sup'; body: MathRow }
  | { t: 'sub'; body: MathRow }
  | { t: 'sqrt'; body: MathRow }
  /** `\hat{…}`, `\bar{…}`, `\vec{…}`, `\dot{…}`, `\ddot{…}`, `\tilde{…}`. */
  | { t: 'accent'; kind: AccentKind; body: MathRow }
  | { t: 'root'; index: MathRow; body: MathRow }
  /** `\left( … \right)`; an empty delimiter is `.`. */
  | { t: 'delim'; left: Delim; right: Delim; body: MathRow }
  /** A big operator with its limits; an empty row is no limit. */
  | { t: 'bigop'; name: BigOpName; lower: MathRow; upper: MathRow }
  /** Cells row by row: `rows × cols` of them. */
  | { t: 'matrix'; kind: MatrixKind; rows: number; cols: number; cells: MathRow[] }
  | { t: 'space'; name: SpaceName }
  /** Chemistry: the mhchem source of `\ce{…}`, formatted at layout. */
  | { t: 'ce'; text: string };

export type MathNodeType = MathNode['t'];

/** The rows inside a node, in navigation order. */
export function slots(node: MathNode): MathRow[] {
  switch (node.t) {
    case 'frac':
      return [node.num, node.den];
    case 'sup':
    case 'sub':
    case 'sqrt':
    case 'accent':
    case 'delim':
      return [node.body];
    case 'root':
      return [node.index, node.body];
    case 'bigop':
      return [node.lower, node.upper];
    case 'matrix':
      return node.cells;
    default:
      return [];
  }
}

export const row = (...items: MathNode[]): MathRow => ({ items });

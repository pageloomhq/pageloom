// The formula editor's palette (docs/specs/math-chem-design.md, section 7.3): data, so new keys need no
// code. Each key shows a label, has a tooltip with its keyboard shortcut, and either inserts a structure,
// a symbol (by its LaTeX name), or opens the matrix size picker.
import type { MathTemplate, MatrixKind } from '@pageloom/core';

export type PaletteAction = { template: MathTemplate } | { symbol: string } | { picker: 'matrix' };

export interface PaletteKey {
  label: string;
  /** The tooltip and accessible name, with the shortcut in brackets. */
  title: string;
  action: PaletteAction;
}

export interface PaletteTab {
  name: string;
  keys: PaletteKey[];
}

const symbols = (list: readonly [string, string, string][]): PaletteKey[] =>
  list.map(([symbol, label, name]) => ({
    label,
    title: `${name} (\\${symbol})`,
    action: { symbol },
  }));

export const MATH_PALETTE: PaletteTab[] = [
  {
    name: 'Structures',
    keys: [
      { label: '▭⁄▭', title: 'Fraction (/)', action: { template: 'frac' } },
      { label: '√▭', title: 'Square root (\\sqrt)', action: { template: 'sqrt' } },
      { label: 'ⁿ√▭', title: 'Root with index (\\root)', action: { template: 'root' } },
      { label: 'x▫', title: 'Superscript (^)', action: { template: 'sup' } },
      { label: 'x▪', title: 'Subscript (_)', action: { template: 'sub' } },
      { label: 'x²', title: 'Square', action: { template: 'square' } },
      { label: '(▭)', title: 'Brackets (()', action: { template: 'paren' } },
      { label: '[▭]', title: 'Square brackets ([)', action: { template: 'bracket' } },
      { label: '{▭}', title: 'Braces', action: { template: 'brace' } },
      { label: '|▭|', title: 'Absolute value (| with a selection)', action: { template: 'abs' } },
      { label: '(m×n)', title: 'Matrix: choose rows and columns', action: { picker: 'matrix' } },
      { label: '{ a if', title: 'Piecewise function (\\cases)', action: { template: 'cases' } },
      {
        label: 'a = b',
        title: 'Aligned equations (\\aligned; Enter adds a line, & adds a column)',
        action: { template: 'aligned' },
      },
    ],
  },
  {
    name: 'Accents',
    keys: [
      { label: 'x̂', title: 'Hat (\\hat)', action: { template: 'accent:hat' } },
      { label: 'x̄', title: 'Bar or overline (\\bar)', action: { template: 'accent:bar' } },
      { label: 'x⃗', title: 'Vector (\\vec)', action: { template: 'accent:vec' } },
      { label: 'ẋ', title: 'Dot, time derivative (\\dot)', action: { template: 'accent:dot' } },
      { label: 'ẍ', title: 'Double dot (\\ddot)', action: { template: 'accent:ddot' } },
      { label: 'x̃', title: 'Tilde (\\tilde)', action: { template: 'accent:tilde' } },
    ],
  },
  {
    name: 'Greek',
    keys: symbols([
      ['alpha', 'α', 'Alpha'],
      ['beta', 'β', 'Beta'],
      ['gamma', 'γ', 'Gamma'],
      ['delta', 'δ', 'Delta'],
      ['epsilon', 'ϵ', 'Epsilon'],
      ['theta', 'θ', 'Theta'],
      ['lambda', 'λ', 'Lambda'],
      ['mu', 'μ', 'Mu'],
      ['pi', 'π', 'Pi'],
      ['rho', 'ρ', 'Rho'],
      ['sigma', 'σ', 'Sigma'],
      ['phi', 'ϕ', 'Phi'],
      ['omega', 'ω', 'Omega'],
      ['Delta', 'Δ', 'Capital delta'],
      ['Sigma', 'Σ', 'Capital sigma'],
      ['Omega', 'Ω', 'Capital omega'],
    ]),
  },
  {
    name: 'Operators',
    keys: symbols([
      ['pm', '±', 'Plus or minus'],
      ['times', '×', 'Times'],
      ['div', '÷', 'Divided by'],
      ['cdot', '·', 'Centre dot, also *'],
      ['leq', '≤', 'Less than or equal'],
      ['geq', '≥', 'Greater than or equal'],
      ['neq', '≠', 'Not equal'],
      ['approx', '≈', 'Approximately'],
      ['equiv', '≡', 'Equivalent'],
      ['propto', '∝', 'Proportional to'],
      ['infty', '∞', 'Infinity'],
      ['to', '→', 'Tends to'],
      ['in', '∈', 'Element of'],
      ['partial', '∂', 'Partial'],
      ['nabla', '∇', 'Nabla'],
      ['angle', '∠', 'Angle'],
    ]),
  },
  {
    name: 'Calculus',
    keys: [
      { label: '∑', title: 'Sum (\\sum)', action: { template: 'sum' } },
      { label: '∏', title: 'Product (\\prod)', action: { template: 'prod' } },
      { label: '∫', title: 'Integral (\\int)', action: { template: 'int' } },
      { label: '∮', title: 'Contour integral (\\oint)', action: { template: 'oint' } },
      { label: 'lim', title: 'Limit (\\lim)', action: { template: 'lim' } },
      ...symbols([
        ['sin', 'sin', 'Sine'],
        ['cos', 'cos', 'Cosine'],
        ['tan', 'tan', 'Tangent'],
        ['log', 'log', 'Logarithm'],
        ['ln', 'ln', 'Natural logarithm'],
        ['partial', '∂', 'Partial'],
        ['infty', '∞', 'Infinity'],
      ]),
    ],
  },
];

/** The size picker's bracket styles, as the matrix toolbar shows them too. */
export const MATRIX_STYLES: { kind: MatrixKind; label: string; name: string }[] = [
  { kind: 'pmatrix', label: '( )', name: 'Round brackets' },
  { kind: 'bmatrix', label: '[ ]', name: 'Square brackets' },
  { kind: 'vmatrix', label: '| |', name: 'Determinant' },
  { kind: 'Bmatrix', label: '{ }', name: 'Braces' },
  { kind: 'matrix', label: 'None', name: 'No brackets' },
  { kind: 'cases', label: 'Cases', name: 'Cases' },
];

/** Chemistry keys insert mhchem source at the caret (section 7.3; spec 14.4). */
export interface ChemKey {
  label: string;
  title: string;
  insert: string;
}

export interface ChemTab {
  name: string;
  keys: ChemKey[];
  /** The Elements tab shows the periodic table instead of keys. */
  periodic?: boolean;
}

export const CHEM_PALETTE: ChemTab[] = [
  {
    name: 'Reactions',
    keys: [
      { label: '→', title: 'Reaction arrow (->)', insert: ' -> ' },
      { label: '⇌', title: 'Equilibrium (<=>)', insert: ' <=> ' },
      { label: '←', title: 'Reverse arrow (<-)', insert: ' <- ' },
      { label: '+', title: 'Plus', insert: ' + ' },
      {
        label: 'Δ→Pt',
        title: 'Arrow with conditions above and below (->[above][below])',
        insert: ' ->[\\Delta][Pt] ',
      },
      {
        label: 'Fe⇌',
        title: 'Equilibrium with conditions (<=>[above][below])',
        insert: ' <=>[Fe][450 °C] ',
      },
      { label: '↑', title: 'Gas given off ( ^ )', insert: ' ^ ' },
      { label: '↓', title: 'Precipitate ( v )', insert: ' v ' },
      { label: '·', title: 'Hydrate dot (*)', insert: '*' },
    ],
  },
  {
    name: 'Charges',
    keys: [
      { label: 'X⁺', title: 'Charge + (^+)', insert: '^+' },
      { label: 'X⁻', title: 'Charge − (^-)', insert: '^-' },
      { label: 'X²⁺', title: 'Charge 2+ (^{2+})', insert: '^{2+}' },
      { label: 'X²⁻', title: 'Charge 2− (^{2-})', insert: '^{2-}' },
      { label: 'X³⁺', title: 'Charge 3+ (^{3+})', insert: '^{3+}' },
      { label: 'Feᴵᴵᴵ', title: 'Oxidation state in Roman numerals (^{III})', insert: '^{III}' },
      { label: '¹⁴C', title: 'Isotope (^{14}_{6}C)', insert: '^{14}_{6}' },
    ],
  },
  {
    name: 'States',
    keys: [
      { label: '(s)', title: 'Solid', insert: '(s)' },
      { label: '(l)', title: 'Liquid', insert: '(l)' },
      { label: '(g)', title: 'Gas', insert: '(g)' },
      { label: '(aq)', title: 'Aqueous', insert: '(aq)' },
    ],
  },
  {
    name: 'Electrons',
    keys: [
      { label: '1s²', title: 'Orbital 1s² (1s^2)', insert: '1s^2 ' },
      { label: '2s²', title: 'Orbital 2s² (2s^2)', insert: '2s^2 ' },
      { label: '2p⁶', title: 'Orbital 2p⁶ (2p^6)', insert: '2p^6 ' },
      { label: '3s²', title: 'Orbital 3s² (3s^2)', insert: '3s^2 ' },
      { label: '3p⁶', title: 'Orbital 3p⁶ (3p^6)', insert: '3p^6 ' },
      { label: '3d¹⁰', title: 'Orbital 3d¹⁰ (3d^{10})', insert: '3d^{10} ' },
      { label: '4s²', title: 'Orbital 4s² (4s^2)', insert: '4s^2 ' },
      { label: 'e⁻', title: 'Electron (e-)', insert: 'e-' },
    ],
  },
  { name: 'Elements', keys: [], periodic: true },
  {
    name: 'Common',
    keys: ['H2O', 'CO2', 'O2', 'H2', 'NaCl', 'H2SO4', 'NH3', 'CH4', 'HCl', 'NaOH'].map((f) => ({
      label: [...f].map((c) => (c >= '0' && c <= '9' ? '₀₁₂₃₄₅₆₇₈₉'[Number(c)] : c)).join(''),
      title: f,
      insert: f,
    })),
  },
];

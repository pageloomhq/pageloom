// The formula editor's palette (docs/specs/math-chem-design.md, section 7.3): data, so new keys need no
// code. Each key shows a label, has a tooltip with its keyboard shortcut, and either inserts a structure,
// a symbol (by its LaTeX name), or opens the matrix size picker.
import type { MathTemplate, MatrixKind } from '@pageloom/core';
import { t } from '../i18n';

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
    name: t('ed.formula.structures', 'Structures'),
    keys: [
      {
        label: '▭⁄▭',
        title: t('ed.formula.fraction', 'Fraction (/)'),
        action: { template: 'frac' },
      },
      {
        label: '√▭',
        title: t('ed.formula.squareRootSqrt', 'Square root (\\sqrt)'),
        action: { template: 'sqrt' },
      },
      {
        label: 'ⁿ√▭',
        title: t('ed.formula.rootWithIndexRoot', 'Root with index (\\root)'),
        action: { template: 'root' },
      },
      {
        label: 'x▫',
        title: t('ed.formula.superscript', 'Superscript (^)'),
        action: { template: 'sup' },
      },
      {
        label: 'x▪',
        title: t('ed.formula.subscript', 'Subscript (_)'),
        action: { template: 'sub' },
      },
      { label: 'x²', title: t('ed.formula.square', 'Square'), action: { template: 'square' } },
      {
        label: '(▭)',
        title: t('ed.formula.brackets', 'Brackets (()'),
        action: { template: 'paren' },
      },
      {
        label: '[▭]',
        title: t('ed.formula.squareBrackets', 'Square brackets ([)'),
        action: { template: 'bracket' },
      },
      { label: '{▭}', title: t('ed.formula.braces', 'Braces'), action: { template: 'brace' } },
      {
        label: '|▭|',
        title: t('ed.formula.absoluteValueWithA', 'Absolute value (| with a selection)'),
        action: { template: 'abs' },
      },
      {
        label: '(m×n)',
        title: t('ed.formula.matrixChooseRowsAnd', 'Matrix: choose rows and columns'),
        action: { picker: 'matrix' },
      },
      {
        label: '{ a if',
        title: t('ed.formula.piecewiseFunctionCases', 'Piecewise function (\\cases)'),
        action: { template: 'cases' },
      },
      {
        label: 'a = b',
        title: t(
          'ed.formula.alignedEquationsAlignedEnter',
          'Aligned equations (\\aligned; Enter adds a line, & adds a column)',
        ),
        action: { template: 'aligned' },
      },
    ],
  },
  {
    name: t('ed.formula.accents', 'Accents'),
    keys: [
      {
        label: 'x̂',
        title: t('ed.formula.hatHat', 'Hat (\\hat)'),
        action: { template: 'accent:hat' },
      },
      {
        label: 'x̄',
        title: t('ed.formula.barOrOverlineBar', 'Bar or overline (\\bar)'),
        action: { template: 'accent:bar' },
      },
      {
        label: 'x⃗',
        title: t('ed.formula.vectorVec', 'Vector (\\vec)'),
        action: { template: 'accent:vec' },
      },
      {
        label: 'ẋ',
        title: t('ed.formula.dotTimeDerivativeDot', 'Dot, time derivative (\\dot)'),
        action: { template: 'accent:dot' },
      },
      {
        label: 'ẍ',
        title: t('ed.formula.doubleDotDdot', 'Double dot (\\ddot)'),
        action: { template: 'accent:ddot' },
      },
      {
        label: 'x̃',
        title: t('ed.formula.tildeTilde', 'Tilde (\\tilde)'),
        action: { template: 'accent:tilde' },
      },
    ],
  },
  {
    name: t('ed.formula.greek', 'Greek'),
    keys: symbols([
      ['alpha', 'α', t('ed.formula.alpha', 'Alpha')],
      ['beta', 'β', t('ed.formula.beta', 'Beta')],
      ['gamma', 'γ', t('ed.formula.gamma', 'Gamma')],
      ['delta', 'δ', t('ed.formula.delta', 'Delta')],
      ['epsilon', 'ϵ', t('ed.formula.epsilon', 'Epsilon')],
      ['theta', 'θ', t('ed.formula.theta', 'Theta')],
      ['lambda', 'λ', t('ed.formula.lambda', 'Lambda')],
      ['mu', 'μ', t('ed.formula.mu', 'Mu')],
      ['pi', 'π', t('ed.formula.pi', 'Pi')],
      ['rho', 'ρ', t('ed.formula.rho', 'Rho')],
      ['sigma', 'σ', t('ed.formula.sigma', 'Sigma')],
      ['phi', 'ϕ', t('ed.formula.phi', 'Phi')],
      ['omega', 'ω', t('ed.formula.omega', 'Omega')],
      ['Delta', 'Δ', t('ed.formula.capitalDelta', 'Capital delta')],
      ['Sigma', 'Σ', t('ed.formula.capitalSigma', 'Capital sigma')],
      ['Omega', 'Ω', t('ed.formula.capitalOmega', 'Capital omega')],
    ]),
  },
  {
    name: t('ed.formula.operators', 'Operators'),
    keys: symbols([
      ['pm', '±', t('ed.formula.plusOrMinus', 'Plus or minus')],
      ['times', '×', t('ed.formula.times', 'Times')],
      ['div', '÷', t('ed.formula.dividedBy', 'Divided by')],
      ['cdot', '·', t('ed.formula.centreDotAlso', 'Centre dot, also *')],
      ['leq', '≤', t('ed.formula.lessThanOrEqual', 'Less than or equal')],
      ['geq', '≥', t('ed.formula.greaterThanOrEqual', 'Greater than or equal')],
      ['neq', '≠', t('ed.formula.notEqual', 'Not equal')],
      ['approx', '≈', t('ed.formula.approximately', 'Approximately')],
      ['equiv', '≡', t('ed.formula.equivalent', 'Equivalent')],
      ['propto', '∝', t('ed.formula.proportionalTo', 'Proportional to')],
      ['infty', '∞', t('ed.formula.infinity', 'Infinity')],
      ['to', '→', t('ed.formula.tendsTo', 'Tends to')],
      ['in', '∈', t('ed.formula.elementOf', 'Element of')],
      ['partial', '∂', t('ed.formula.partial', 'Partial')],
      ['nabla', '∇', t('ed.formula.nabla', 'Nabla')],
      ['angle', '∠', t('ed.formula.angle', 'Angle')],
    ]),
  },
  {
    name: t('ed.formula.calculus', 'Calculus'),
    keys: [
      { label: '∑', title: t('ed.formula.sumSum', 'Sum (\\sum)'), action: { template: 'sum' } },
      {
        label: '∏',
        title: t('ed.formula.productProd', 'Product (\\prod)'),
        action: { template: 'prod' },
      },
      {
        label: '∫',
        title: t('ed.formula.integralInt', 'Integral (\\int)'),
        action: { template: 'int' },
      },
      {
        label: '∮',
        title: t('ed.formula.contourIntegralOint', 'Contour integral (\\oint)'),
        action: { template: 'oint' },
      },
      {
        label: 'lim',
        title: t('ed.formula.limitLim', 'Limit (\\lim)'),
        action: { template: 'lim' },
      },
      ...symbols([
        ['sin', 'sin', t('ed.formula.sine', 'Sine')],
        ['cos', 'cos', t('ed.formula.cosine', 'Cosine')],
        ['tan', 'tan', t('ed.formula.tangent', 'Tangent')],
        ['log', 'log', t('ed.formula.logarithm', 'Logarithm')],
        ['ln', 'ln', t('ed.formula.naturalLogarithm', 'Natural logarithm')],
        ['partial', '∂', t('ed.formula.partial', 'Partial')],
        ['infty', '∞', t('ed.formula.infinity', 'Infinity')],
      ]),
    ],
  },
];

/** The size picker's bracket styles, as the matrix toolbar shows them too. */
export const MATRIX_STYLES: { kind: MatrixKind; label: string; name: string }[] = [
  { kind: 'pmatrix', label: '( )', name: t('ed.formula.roundBrackets', 'Round brackets') },
  { kind: 'bmatrix', label: '[ ]', name: t('ed.formula.squareBrackets2', 'Square brackets') },
  { kind: 'vmatrix', label: '| |', name: t('ed.formula.determinant', 'Determinant') },
  { kind: 'Bmatrix', label: '{ }', name: t('ed.formula.braces', 'Braces') },
  { kind: 'matrix', label: 'None', name: t('ed.formula.noBrackets', 'No brackets') },
  { kind: 'cases', label: 'Cases', name: t('ed.formula.cases', 'Cases') },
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
    name: t('ed.formula.reactions', 'Reactions'),
    keys: [
      { label: '→', title: t('ed.formula.reactionArrow', 'Reaction arrow (->)'), insert: ' -> ' },
      { label: '⇌', title: t('ed.formula.equilibrium', 'Equilibrium (<=>)'), insert: ' <=> ' },
      { label: '←', title: t('ed.formula.reverseArrow', 'Reverse arrow (<-)'), insert: ' <- ' },
      { label: '+', title: t('ed.formula.plus', 'Plus'), insert: ' + ' },
      {
        label: 'Δ→Pt',
        title: t(
          'ed.formula.arrowWithConditionsAbove',
          'Arrow with conditions above and below (->[above][below])',
        ),
        insert: ' ->[\\Delta][Pt] ',
      },
      {
        label: 'Fe⇌',
        title: t(
          'ed.formula.equilibriumWithConditionsAbove',
          'Equilibrium with conditions (<=>[above][below])',
        ),
        insert: ' <=>[Fe][450 °C] ',
      },
      { label: '↑', title: t('ed.formula.gasGivenOff', 'Gas given off ( ^ )'), insert: ' ^ ' },
      { label: '↓', title: t('ed.formula.precipitateV', 'Precipitate ( v )'), insert: ' v ' },
      { label: '·', title: t('ed.formula.hydrateDot', 'Hydrate dot (*)'), insert: '*' },
    ],
  },
  {
    name: t('ed.formula.charges', 'Charges'),
    keys: [
      { label: 'X⁺', title: t('ed.formula.charge', 'Charge + (^+)'), insert: '^+' },
      { label: 'X⁻', title: t('ed.formula.charge2', 'Charge − (^-)'), insert: '^-' },
      { label: 'X²⁺', title: t('ed.formula.charge22', 'Charge 2+ (^{2+})'), insert: '^{2+}' },
      { label: 'X²⁻', title: t('ed.formula.charge222', 'Charge 2− (^{2-})'), insert: '^{2-}' },
      { label: 'X³⁺', title: t('ed.formula.charge33', 'Charge 3+ (^{3+})'), insert: '^{3+}' },
      {
        label: 'Feᴵᴵᴵ',
        title: t('ed.formula.oxidationStateInRoman', 'Oxidation state in Roman numerals (^{III})'),
        insert: '^{III}',
      },
      {
        label: '¹⁴C',
        title: t('ed.formula.isotope146C', 'Isotope (^{14}_{6}C)'),
        insert: '^{14}_{6}',
      },
    ],
  },
  {
    name: t('ed.formula.states', 'States'),
    keys: [
      { label: '(s)', title: t('ed.formula.solid', 'Solid'), insert: '(s)' },
      { label: '(l)', title: t('ed.formula.liquid', 'Liquid'), insert: '(l)' },
      { label: '(g)', title: t('ed.formula.gas', 'Gas'), insert: '(g)' },
      { label: '(aq)', title: t('ed.formula.aqueous', 'Aqueous'), insert: '(aq)' },
    ],
  },
  {
    name: t('ed.formula.electrons', 'Electrons'),
    keys: [
      { label: '1s²', title: t('ed.formula.orbital1s1s2', 'Orbital 1s² (1s^2)'), insert: '1s^2 ' },
      { label: '2s²', title: t('ed.formula.orbital2s2s2', 'Orbital 2s² (2s^2)'), insert: '2s^2 ' },
      { label: '2p⁶', title: t('ed.formula.orbital2p2p6', 'Orbital 2p⁶ (2p^6)'), insert: '2p^6 ' },
      { label: '3s²', title: t('ed.formula.orbital3s3s2', 'Orbital 3s² (3s^2)'), insert: '3s^2 ' },
      { label: '3p⁶', title: t('ed.formula.orbital3p3p6', 'Orbital 3p⁶ (3p^6)'), insert: '3p^6 ' },
      {
        label: '3d¹⁰',
        title: t('ed.formula.orbital3d3d10', 'Orbital 3d¹⁰ (3d^{10})'),
        insert: '3d^{10} ',
      },
      { label: '4s²', title: t('ed.formula.orbital4s4s2', 'Orbital 4s² (4s^2)'), insert: '4s^2 ' },
      { label: 'e⁻', title: t('ed.formula.electronE', 'Electron (e-)'), insert: 'e-' },
    ],
  },
  { name: t('ed.formula.elements', 'Elements'), keys: [], periodic: true },
  {
    name: t('ed.formula.common', 'Common'),
    keys: ['H2O', 'CO2', 'O2', 'H2', 'NaCl', 'H2SO4', 'NH3', 'CH4', 'HCl', 'NaOH'].map((f) => ({
      label: [...f].map((c) => (c >= '0' && c <= '9' ? '₀₁₂₃₄₅₆₇₈₉'[Number(c)] : c)).join(''),
      title: f,
      insert: f,
    })),
  },
];

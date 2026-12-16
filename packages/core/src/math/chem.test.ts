import { expect, test } from 'bun:test';
import { type ChemToken, chemTokens, isRoman } from './chem';
import { parseLatex } from './parse';

const tokens = (text: string): ChemToken[] => {
  const read = chemTokens(text);
  if (!read.ok) throw new Error(read.error.message);
  return read.tokens;
};
const el = (symbol: string): ChemToken => ({ t: 'element', symbol });
const count = (v: string): ChemToken => ({ t: 'count', v });
const SPACE: ChemToken = { t: 'space' };

// Every row of section 6 of the design.
test.each<[string, ChemToken[]]>([
  ['H2O', [el('H'), count('2'), el('O')]],
  ['2H2', [{ t: 'coefficient', v: '2' }, el('H'), count('2')]],
  ['SO4^2-', [el('S'), el('O'), count('4'), { t: 'charge', v: '2-' }]],
  ['Fe^{3+}', [el('Fe'), { t: 'charge', v: '3+' }]],
  ['OH-', [el('O'), el('H'), { t: 'charge', v: '-' }]],
  ['Na+', [el('Na'), { t: 'charge', v: '+' }]],
  ['^{14}C', [{ t: 'isotope', mass: '14' }, el('C')]],
  ['^{14}_{6}C', [{ t: 'isotope', mass: '14', number: '6' }, el('C')]],
  ['NaCl(aq)', [el('Na'), el('Cl'), { t: 'state', v: 'aq' }]],
  [
    'H2O(l) (s) (g)',
    [
      el('H'),
      count('2'),
      el('O'),
      { t: 'state', v: 'l' },
      SPACE,
      { t: 'state', v: 's' },
      SPACE,
      { t: 'state', v: 'g' },
    ],
  ],
  [
    'CuSO4*5H2O',
    [
      el('Cu'),
      el('S'),
      el('O'),
      count('4'),
      { t: 'dot' },
      { t: 'coefficient', v: '5' },
      el('H'),
      count('2'),
      el('O'),
    ],
  ],
  ['A -> B', [el('A'), SPACE, { t: 'arrow', kind: '->' }, SPACE, el('B')]],
  ['A <=> B', [el('A'), SPACE, { t: 'arrow', kind: '<=>' }, SPACE, el('B')]],
  ['A <- B', [el('A'), SPACE, { t: 'arrow', kind: '<-' }, SPACE, el('B')]],
  [
    'A ->[\\Delta][cat] B',
    [
      el('A'),
      SPACE,
      {
        t: 'arrow',
        kind: '->',
        above: [{ t: 'symbol', name: 'Delta' }],
        below: [{ t: 'text', v: 'cat' }],
      },
      SPACE,
      el('B'),
    ],
  ],
  ['A + B', [el('A'), SPACE, { t: 'plus' }, SPACE, el('B')]],
])('%s', (source, expected) => {
  expect(tokens(source)).toEqual(expected);
});

test('tricky cases: an arrow is not a charge, a sign before a space is', () => {
  expect(tokens('Fe(OH)3')).toEqual([
    el('Fe'),
    { t: 'open', v: '(' },
    el('O'),
    el('H'),
    { t: 'close', v: ')' },
    count('3'),
  ]);
  expect(tokens('Na+ + Cl- -> NaCl').map((token) => token.t)).toEqual([
    'element',
    'charge',
    'space',
    'plus',
    'space',
    'element',
    'charge',
    'space',
    'arrow',
    'space',
    'element',
    'element',
  ]);
  expect(tokens('X->Y').map((token) => token.t)).toEqual(['element', 'arrow', 'element']);
  expect(tokens('e-')).toEqual([
    { t: 'text', v: 'e' },
    { t: 'charge', v: '-' },
  ]);
  expect(tokens('Fe^{III}')).toEqual([el('Fe'), { t: 'charge', v: 'III' }]);
  expect(isRoman('III')).toBe(true);
  expect(isRoman('3+')).toBe(false);
  expect(tokens('CaCO3 -> CaO + CO2 ^')).toContainEqual({ t: 'gas' });
  expect(tokens('Ag+ + Cl- -> AgCl v')).toContainEqual({ t: 'precipitate' });
  expect(tokens('1s^2 2s^2').map((token) => token.t)).toEqual([
    'coefficient',
    'text',
    'charge',
    'space',
    'coefficient',
    'text',
    'charge',
  ]);
  expect(
    tokens('N2 + 3H2 <=>[450 °C][Fe] 2NH3').find((token) => token.t === 'arrow'),
  ).toMatchObject({
    kind: '<=>',
    above: [{ t: 'coefficient', v: '450' }, SPACE, { t: 'text', v: '°' }, el('C')],
    below: [el('Fe')],
  });
});

test('errors carry their position in the whole formula', () => {
  expect(chemTokens('A ->[x B', 4)).toEqual({
    ok: false,
    error: { position: 8, message: 'This [ is never closed.' },
  });
  expect(parseLatex('x+\\ce{H2O ->[a B}')).toEqual({
    ok: false,
    error: { position: 12, message: 'This [ is never closed.' },
  });
  expect(parseLatex('\\ce{H^}').ok).toBe(false);
  expect(parseLatex('\\ce{2H2 + O2 -> 2H2O}').ok).toBe(true);
});

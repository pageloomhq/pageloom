import { describe, expect, it } from 'bun:test';
import fc from 'fast-check';
import {
  COUNTRY_CODES,
  CURRENCY_CODES,
  ibanValid,
  LANGUAGE_CODES,
  matchesPattern,
  matchesPreset,
  normalizeValue,
  PRESETS,
  patternProblem,
  presetById,
} from './patterns';
import { checkDataSchema } from './schema';
import { validateData } from './validate';

const preset = (id: string) => {
  const found = presetById(id);
  if (!found) throw new Error(`no preset ${id}`);
  return found;
};

/** Valid and invalid values for every preset (the skill asks for both). */
const CASES: Record<string, [string[], string[]]> = {
  email: [
    ['ana@example.com', 'a.b+c@mail.example.org'],
    ['ana@', 'ana@example', 'a b@example.com'],
  ],
  url: [
    ['https://example.com', 'http://example.com/a?b=1#c'],
    ['example.com', 'ftp://example.com', 'https://'],
  ],
  phone: [
    ['+442071838750', '+14155550132'],
    ['442071838750', '+0123456789', '+1234'],
  ],
  iban: [
    ['GB82WEST12345698765432', 'DE89370400440532013000', 'NL91ABNA0417164300'],
    ['GB82WEST12345698765433', 'DE8937040044053201300', 'XX00'],
  ],
  bic: [
    ['DEUTDEFF', 'DEUTDEFF500'],
    ['DEUTXXFF', 'DEUT1EFF', 'DEUTDEFF5'],
  ],
  'eu-vat': [
    ['DE123456789', 'ATU12345678', 'NL123456789B01', 'FR4A123456789'],
    ['DE12345678', 'US123456789', 'NL123456789X01'],
  ],
  isbn: [
    ['9780306406157', '0306406152', '080442957X'],
    ['9780306406158', '0306406153', '1234567890123'],
  ],
  ean: [
    ['4006381333931', '96385074'],
    ['4006381333932', '1234567'],
  ],
  upc: [['036000291452'], ['036000291453', '03600029145']],
  currency: [
    ['EUR', 'USD', 'INR', 'JPY'],
    ['EURO', 'XXX', 'usd'],
  ],
  country: [
    ['FR', 'GB', 'IN', 'US'],
    ['UK', 'XX', 'fr'],
  ],
  language: [
    ['en', 'en-GB', 'pt-BR', 'zh'],
    ['EN', 'xx', 'en-XX', 'english'],
  ],
  'iso-date': [
    ['2026-03-31', '2024-02-29'],
    ['2026-02-29', '2026-13-01', '31/03/2026'],
  ],
  'postal.US': [
    ['94105', '94105-1234'],
    ['9410', '94105-12'],
  ],
  'postal.GB': [
    ['SW1A 1AA', 'M1 1AE', 'EC1A1BB'],
    ['SW1A', '12345'],
  ],
  'postal.CA': [
    ['K1A 0B1', 'K1A0B1'],
    ['D1A 0B1', '12345'],
  ],
  'postal.IE': [
    ['D02 X285', 'A65F4E2'],
    ['D02 X28', '12345'],
  ],
  'postal.NL': [
    ['1012 AB', '1012AB'],
    ['0123 AB', '1012 A'],
  ],
  'postal.DE': [['10115'], ['1011', '101155']],
  'postal.FR': [['75008'], ['7500']],
  'postal.IT': [['00184'], ['0018']],
  'postal.ES': [
    ['28013', '01001'],
    ['53001', '2801'],
  ],
  'postal.PT': [['1000-001'], ['1000001', '1000-01']],
  'postal.BE': [['1000'], ['0100']],
  'postal.CH': [['8001'], ['0800']],
  'postal.AT': [['1010'], ['010']],
  'postal.DK': [['2100'], ['0210']],
  'postal.NO': [['0150'], ['150']],
  'postal.SE': [['114 55', '11455'], ['014 55']],
  'postal.FI': [['00100'], ['0010']],
  'postal.PL': [['00-950'], ['00950']],
  'postal.IN': [['110001'], ['011001', '11001']],
  'postal.AU': [['2000'], ['200']],
  'postal.NZ': [['6011'], ['601']],
  'postal.JP': [['100-0001', '1000001'], ['100-001']],
  'postal.CN': [['100000'], ['10000']],
  'postal.SG': [['018956'], ['18956']],
  'postal.BR': [['01310-100', '01310100'], ['0131-100']],
  'postal.MX': [['06000'], ['0600']],
  'postal.ZA': [['8001'], ['800']],
  'phone.US': [
    ['(415) 555-0132', '415.555.0132', '+1 415 555 0132'],
    ['(115) 555-0132', '555-0132'],
  ],
  'phone.GB': [
    ['020 7183 8750', '+44 20 7183 8750', '07700900123'],
    ['7183 8750', '+44 0 7183 8750'],
  ],
  'phone.IN': [
    ['+91 98765 43210', '9876543210'],
    ['5876543210', '98765'],
  ],
  'phone.DE': [
    ['030 1234567', '+49 30 1234567'],
    ['30 1234567', '0301'],
  ],
  'phone.FR': [
    ['01 23 45 67 89', '+33 1 23 45 67 89', '0123456789'],
    ['1 23 45 67 89', '01 23 45 67'],
  ],
  'tax.US-EIN': [['12-3456789', '123456789'], ['12-345678']],
  'tax.GB-UTR': [['1234567890'], ['123456789']],
  'tax.AU-ABN': [
    ['51824753556', '53004085616'],
    ['51824753557', '1234567890'],
  ],
  'tax.BR-CNPJ': [['11222333000181'], ['11222333000182', '11111111111111']],
  'tax.IN-GSTIN': [['27AAPFU0939F1ZV'], ['27AAPFU0939F1ZW', '27AAPFU0939F1V']],
};

describe('presets', () => {
  it('has cases for every preset, and every example is valid', () => {
    expect(Object.keys(CASES).sort()).toEqual(PRESETS.map((p) => p.id).sort());
    for (const p of PRESETS) {
      expect(patternProblem(p.pattern)).toBeUndefined();
      expect({
        id: p.id,
        ok:
          matchesPreset(p, normalizeValue(p.example, ['removeSpaces'])) ||
          matchesPreset(p, p.example),
      }).toEqual({ id: p.id, ok: true });
    }
  });

  it('takes valid values and refuses invalid ones', () => {
    for (const [id, [good, bad]] of Object.entries(CASES)) {
      for (const value of good)
        expect({ id, value, ok: matchesPreset(preset(id), value) }).toEqual({
          id,
          value,
          ok: true,
        });
      for (const value of bad)
        expect({ id, value, ok: matchesPreset(preset(id), value) }).toEqual({
          id,
          value,
          ok: false,
        });
    }
  });

  it('has the full ISO code lists', () => {
    expect(COUNTRY_CODES.size).toBe(249);
    expect(LANGUAGE_CODES.size).toBe(183);
    expect(CURRENCY_CODES.size).toBeGreaterThan(150);
  });

  it('accepts exactly the IBANs whose mod-97 checksum holds', () => {
    const toNumber = (text: string) =>
      [...text].map((c) => (c >= 'A' ? String(c.charCodeAt(0) - 55) : c)).join('');
    const mod97 = (digits: string) =>
      [...digits].reduce((rest, d) => (rest * 10 + Number(d)) % 97, 0);
    fc.assert(
      fc.property(fc.stringMatching(/^[0-9A-Z]{18}$/), (bban) => {
        const check = String(98 - mod97(toNumber(`${bban}GB00`))).padStart(2, '0');
        const iban = `GB${check}${bban}`;
        // GB IBANs are 22 long: valid ones pass the checksum, and any other check digits fail.
        expect(ibanValid(iban)).toBe(true);
        const other = String((Number(check) + 1) % 100).padStart(2, '0');
        expect(ibanValid(`GB${other}${bban}`)).toBe(false);
      }),
      { numRuns: 200 },
    );
  });
});

describe('patterns', () => {
  it('match the whole value, never a part of it', () => {
    expect(matchesPattern('\\d{5}', '12345')).toBe(true);
    expect(matchesPattern('\\d{5}', '12345-6789')).toBe(false);
    expect(matchesPattern('(?i)inv-\\d+', 'INV-42')).toBe(true);
  });

  it('explain patterns they cannot run, in plain words', () => {
    expect(patternProblem('a(?=b)')).toMatch(/Look-ahead/);
    expect(patternProblem('(a)\\1')).toMatch(/Back-references/);
    expect(patternProblem('[a')).toMatch(/cannot be read/);
    expect(patternProblem('x'.repeat(501))).toMatch(/at most 500/);
    expect(patternProblem('')).toMatch(/empty/);
  });

  it('run a pattern that backtracks badly elsewhere in linear time', () => {
    const value = `${'a'.repeat(50_000)}!`;
    const started = performance.now();
    expect(matchesPattern('(a+)+$', value)).toBe(false);
    expect(matchesPattern('(a|aa)*b', value)).toBe(false);
    expect(performance.now() - started).toBeLessThan(50);
  });

  it('normalize before matching', () => {
    expect(normalizeValue('  gb82 west 1234 5698 7654 32 ', ['removeSpaces', 'upper'])).toBe(
      'GB82WEST12345698765432',
    );
    expect(normalizeValue('  a b ', ['trim'])).toBe('a b');
  });
});

describe('schema and data', () => {
  it('refuses unknown presets, bad patterns and normalize steps when saved', () => {
    const errors = checkDataSchema({
      type: 'object',
      properties: {
        a: { type: 'string', pattern: '(?!x)' },
        b: { type: 'string', preset: 'nope' },
        c: { type: 'string', normalize: ['lower'] },
        d: { type: 'string', pattern: '[A-Z]{3}', preset: 'iban', normalize: ['trim', 'upper'] },
      },
    });
    expect(errors.map((e) => e.path)).toEqual([
      'dataSchema.properties.a.pattern',
      'dataSchema.properties.b.preset',
      'dataSchema.properties.c.normalize',
    ]);
  });

  it('reports values that do not match, with the preset and its example', () => {
    const schema = {
      type: 'object' as const,
      properties: {
        iban: {
          type: 'string' as const,
          preset: 'iban',
          normalize: ['removeSpaces' as const, 'upper' as const],
        },
        code: { type: 'string' as const, pattern: 'INV-\\d{4}' },
        items: {
          type: 'array' as const,
          items: {
            type: 'object' as const,
            properties: {
              sku: {
                type: 'string' as const,
                pattern: '[A-Z]{3}-\\d+',
                message: 'SKUs look like ABC-12.',
              },
            },
          },
        },
      },
    };
    const ok = validateData(schema, {
      iban: 'gb82 west 1234 5698 7654 32',
      code: 'INV-0042',
      items: [{ sku: 'ABC-1' }],
    });
    expect(ok.errors).toEqual([]);
    const bad = validateData(schema, {
      iban: 'GB82 WEST 1234 5698 7654 33',
      code: 'INV-42',
      items: [{ sku: 'ABC-1' }, { sku: 'abc-2' }],
    });
    expect(bad.errors.map((e) => [e.code, e.path, e.message])).toEqual([
      [
        'data.pattern',
        'iban',
        'A value does not have the required form. Expected an IBAN, such as GB82WEST12345698765432.',
      ],
      [
        'data.pattern',
        'code',
        'A value does not have the required form. It does not match the pattern.',
      ],
      ['data.pattern', 'items[1].sku', 'SKUs look like ABC-12.'],
    ]);
  });
});

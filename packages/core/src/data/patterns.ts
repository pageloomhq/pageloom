// Patterns and presets for data rules (docs/design/data.md, "Rules"; adr/0166). User patterns are compiled
// with re2js, which runs in time linear in the input (no catastrophic backtracking), and always match the
// whole value. JavaScript's RegExp never sees a user pattern. Presets are data plus small checksum
// functions; regional tax IDs are presets too, and no country is the default.
import { RE2JS } from 're2js';

/** Longest pattern accepted. */
export const MOST_PATTERN_LENGTH = 500;

export type Normalize = 'trim' | 'removeSpaces' | 'upper';
export const NORMALIZE: readonly Normalize[] = ['trim', 'removeSpaces', 'upper'];

/** The value a pattern or preset sees: trimmed, without spaces, upper case, as the rule asks. */
export function normalizeValue(value: string, steps: readonly Normalize[] | undefined): string {
  let text = value;
  for (const step of steps ?? []) {
    if (step === 'trim') text = text.trim();
    else if (step === 'removeSpaces') text = text.replace(/\s+/gu, '');
    else if (step === 'upper') text = text.toUpperCase();
  }
  return text;
}

const compiled = new Map<string, RE2JS>();
const MOST_CACHED = 500;

function compile(pattern: string): RE2JS {
  let re = compiled.get(pattern);
  if (!re) {
    re = RE2JS.compile(pattern);
    if (compiled.size >= MOST_CACHED) {
      const oldest = compiled.keys().next().value;
      if (oldest !== undefined) compiled.delete(oldest);
    }
    compiled.set(pattern, re);
  }
  return re;
}

/**
 * Why a pattern cannot be used, in plain words, or `undefined` when it can. Checked when a rule is
 * saved (`checkDataSchema`), so data is never matched against a pattern that does not compile.
 */
export function patternProblem(pattern: string): string | undefined {
  if (pattern.length === 0) return 'A pattern must not be empty.';
  if (pattern.length > MOST_PATTERN_LENGTH)
    return `A pattern may be at most ${MOST_PATTERN_LENGTH} characters long.`;
  try {
    compile(pattern);
    return undefined;
  } catch (error) {
    const message = (error as Error).message;
    if (/unsupported Perl syntax: `\(\?<?[=!]/.test(message))
      return 'Look-ahead and look-behind, such as (?=…) or (?!…), are not supported.';
    if (/invalid escape sequence: `\\[1-9]`/.test(message))
      return 'Back-references, such as \\1, are not supported.';
    if (/unsupported Perl syntax/.test(message))
      return `This pattern uses syntax that is not supported: ${message.replace(/^.*: /, '')}.`;
    return `The pattern cannot be read: ${message.replace(/^error parsing regexp: /, '')}.`;
  }
}

/** Whether the whole of `value` matches `pattern` (which must have passed `patternProblem`). */
export function matchesPattern(pattern: string, value: string): boolean {
  return compile(pattern).matches(value);
}

// ---- Checksums ----

const digitsOf = (text: string) => [...text].map(Number);

/** Luhn-style weighted sum used by EAN-8, EAN-13, UPC-A and ISBN-13. */
function gtinValid(text: string): boolean {
  const digits = digitsOf(text);
  const check = digits.pop() ?? -1;
  const sum = digits
    .reverse()
    .reduce((total, digit, i) => total + digit * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check;
}

function isbn10Valid(text: string): boolean {
  let sum = 0;
  for (let i = 0; i < 10; i++) {
    const c = text[i] as string;
    const value = c === 'X' ? 10 : Number(c);
    sum += value * (10 - i);
  }
  return sum % 11 === 0;
}

/** ISO 13616 IBAN lengths by country. */
const IBAN_LENGTHS: Record<string, number> = Object.fromEntries(
  (
    'AD24 AE23 AL28 AT20 AZ28 BA20 BE16 BG22 BH22 BR29 BY28 CH21 CR22 CY28 CZ24 DE22 DK18 DO28 EE20 ' +
    'EG29 ES24 FI18 FO18 FR27 GB22 GE22 GI23 GL18 GR27 GT28 HR21 HU28 IE22 IL23 IQ23 IS26 IT27 JO30 ' +
    'KW30 KZ20 LB28 LC32 LI21 LT20 LU20 LV21 MC27 MD24 ME22 MK19 MR27 MT31 MU30 NL18 NO15 PK24 PL28 ' +
    'PS29 PT25 QA29 RO24 RS22 SA24 SC31 SE24 SI19 SK24 SM27 ST25 SV28 TL23 TN24 TR26 UA29 VA22 VG24 XK20'
  )
    .split(' ')
    .map((entry) => [entry.slice(0, 2), Number(entry.slice(2))]),
);

/** ISO 7064 mod 97-10 over the IBAN moved round, letters as 10–35. */
export function ibanValid(text: string): boolean {
  const length = IBAN_LENGTHS[text.slice(0, 2)];
  if (length !== undefined && text.length !== length) return false;
  const moved = text.slice(4) + text.slice(0, 4);
  let rest = 0;
  for (const c of moved) {
    const value = c >= 'A' && c <= 'Z' ? c.charCodeAt(0) - 55 : Number(c);
    rest = (rest * (value >= 10 ? 100 : 10) + value) % 97;
  }
  return rest === 1;
}

/** Australian Business Number: weights 10,1,3,…,19 after taking 1 from the first digit. */
function abnValid(text: string): boolean {
  const weights = [10, 1, 3, 5, 7, 9, 11, 13, 15, 17, 19];
  const digits = digitsOf(text);
  digits[0] = (digits[0] ?? 0) - 1;
  return digits.reduce((sum, digit, i) => sum + digit * (weights[i] ?? 0), 0) % 89 === 0;
}

/** Brazilian CNPJ: two mod-11 check digits. */
function cnpjValid(text: string): boolean {
  const digits = digitsOf(text);
  if (new Set(digits).size === 1) return false;
  const check = (count: number) => {
    const weights =
      count === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const sum = weights.reduce((total, weight, i) => total + weight * (digits[i] ?? 0), 0);
    const rest = sum % 11;
    return rest < 2 ? 0 : 11 - rest;
  };
  return check(12) === digits[12] && check(13) === digits[13];
}

/** Indian GSTIN: base-36 check character over the first 14. */
function gstinValid(text: string): boolean {
  const chars = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const product = chars.indexOf(text[i] as string) * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(product / 36) + (product % 36);
  }
  return chars[(36 - (sum % 36)) % 36] === text[14];
}

function isoDateValid(text: string): boolean {
  const [y, m, d] = text.split('-').map(Number) as [number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

// ---- Code lists ----

const list = (codes: string) => new Set(codes.trim().split(/\s+/));

/** ISO 4217 currency codes in use. */
export const CURRENCY_CODES = list(`
AED AFN ALL AMD ANG AOA ARS AUD AWG AZN BAM BBD BDT BGN BHD BIF BMD BND BOB BRL BSD BTN BWP BYN BZD
CAD CDF CHF CLP CNY COP CRC CUP CVE CZK DJF DKK DOP DZD EGP ERN ETB EUR FJD FKP GBP GEL GHS GIP GMD
GNF GTQ GYD HKD HNL HTG HUF IDR ILS INR IQD IRR ISK JMD JOD JPY KES KGS KHR KMF KPW KRW KWD KYD KZT
LAK LBP LKR LRD LSL LYD MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR MWK MXN MYR MZN NAD NGN NIO NOK NPR
NZD OMR PAB PEN PGK PHP PKR PLN PYG QAR RON RSD RUB RWF SAR SBD SCR SDG SEK SGD SHP SLE SOS SRD SSP
STN SVC SYP SZL THB TJS TMT TND TOP TRY TTD TWD TZS UAH UGX USD UYU UZS VED VES VND VUV WST XAF XCD
XCG XOF XPF YER ZAR ZMW ZWG`);

/** ISO 3166-1 alpha-2 country codes. */
export const COUNTRY_CODES = list(`
AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV
BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES
ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE
IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY
MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU
NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM
SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE
VG VI VN VU WF WS YE YT ZA ZM ZW`);

/** ISO 639-1 language codes. */
export const LANGUAGE_CODES = list(`
aa ab ae af ak am an ar as av ay az ba be bg bi bm bn bo br bs ca ce ch co cr cs cu cv cy da de dv dz
ee el en eo es et eu fa ff fi fj fo fr fy ga gd gl gn gu gv ha he hi ho hr ht hu hy hz ia id ie ig ii
ik io is it iu ja jv ka kg ki kj kk kl km kn ko kr ks ku kv kw ky la lb lg li ln lo lt lu lv mg mh mi
mk ml mn mr ms mt my na nb nd ne ng nl nn no nr nv ny oc oj om or os pa pi pl ps pt qu rm rn ro ru rw
sa sc sd se sg si sk sl sm sn so sq sr ss st su sv sw ta te tg th ti tk tl tn to tr ts tt tw ty ug uk
ur uz ve vi vo wa wo xh yi yo za zh zu`);

// ---- Presets ----

export interface Preset {
  id: string;
  /** "an IBAN", "a UK postcode": completes "Expected …". */
  label: string;
  /** Shown beside the rule and in its message. */
  example: string;
  /** Matched against the whole (normalized) value with re2js. */
  pattern: string;
  /** A further check, such as a checksum, on a value the pattern matched. */
  check?: (value: string) => boolean;
  /** Global presets, or a region's pack (country tax IDs, postcodes, phone formats). */
  group: 'global' | 'postal' | 'phone' | 'tax';
}

const postal = (country: string, name: string, pattern: string, example: string): Preset => ({
  id: `postal.${country}`,
  label: `a ${name}`,
  example,
  pattern,
  group: 'postal',
});

const EU_VAT = [
  'ATU\\d{8}',
  'BE[01]\\d{9}',
  'BG\\d{9,10}',
  'CY\\d{8}[A-Z]',
  'CZ\\d{8,10}',
  'DE\\d{9}',
  'DK\\d{8}',
  'EE\\d{9}',
  'EL\\d{9}',
  'ES[A-Z0-9]\\d{7}[A-Z0-9]',
  'FI\\d{8}',
  'FR[A-HJ-NP-Z0-9]{2}\\d{9}',
  'HR\\d{11}',
  'HU\\d{8}',
  'IE\\d{7}[A-W][A-I]?',
  'IE\\d[A-Z+*]\\d{5}[A-W]',
  'IT\\d{11}',
  'LT(?:\\d{9}|\\d{12})',
  'LU\\d{8}',
  'LV\\d{11}',
  'MT\\d{8}',
  'NL\\d{9}B\\d{2}',
  'PL\\d{10}',
  'PT\\d{9}',
  'RO\\d{2,10}',
  'SE\\d{12}',
  'SI\\d{8}',
  'SK\\d{10}',
  'XI(?:\\d{9}|\\d{12}|GD\\d{3}|HA\\d{3})',
].join('|');

export const PRESETS: readonly Preset[] = [
  {
    id: 'email',
    label: 'an email address',
    example: 'ana@example.com',
    pattern: '[^\\s@]+@[^\\s@.]+(?:\\.[^\\s@.]+)+',
    group: 'global',
  },
  {
    id: 'url',
    label: 'a web address',
    example: 'https://example.com/page',
    pattern: 'https?://[^\\s/?#.][^\\s/?#]*\\.[^\\s/?#]+(?:[/?#]\\S*)?',
    group: 'global',
  },
  {
    id: 'phone',
    label: 'an international phone number',
    example: '+442071838750',
    pattern: '\\+[1-9]\\d{6,14}',
    group: 'global',
  },
  {
    id: 'iban',
    label: 'an IBAN',
    example: 'GB82WEST12345698765432',
    pattern: '[A-Z]{2}\\d{2}[A-Z0-9]{11,30}',
    check: ibanValid,
    group: 'global',
  },
  {
    id: 'bic',
    label: 'a SWIFT/BIC code',
    example: 'DEUTDEFF500',
    pattern: '[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}(?:[A-Z0-9]{3})?',
    check: (value) => COUNTRY_CODES.has(value.slice(4, 6)),
    group: 'global',
  },
  {
    id: 'eu-vat',
    label: 'an EU VAT number',
    example: 'DE123456789',
    pattern: EU_VAT,
    group: 'global',
  },
  {
    id: 'isbn',
    label: 'an ISBN',
    example: '9780306406157',
    pattern: '\\d{9}[\\dX]|97[89]\\d{10}',
    check: (value) => (value.length === 10 ? isbn10Valid(value) : gtinValid(value)),
    group: 'global',
  },
  {
    id: 'ean',
    label: 'an EAN barcode number',
    example: '4006381333931',
    pattern: '\\d{8}|\\d{13}',
    check: gtinValid,
    group: 'global',
  },
  {
    id: 'upc',
    label: 'a UPC-A barcode number',
    example: '036000291452',
    pattern: '\\d{12}',
    check: gtinValid,
    group: 'global',
  },
  {
    id: 'currency',
    label: 'an ISO currency code',
    example: 'EUR',
    pattern: '[A-Z]{3}',
    check: (value) => CURRENCY_CODES.has(value),
    group: 'global',
  },
  {
    id: 'country',
    label: 'an ISO country code',
    example: 'FR',
    pattern: '[A-Z]{2}',
    check: (value) => COUNTRY_CODES.has(value),
    group: 'global',
  },
  {
    id: 'language',
    label: 'a language code',
    example: 'en-GB',
    pattern: '[a-z]{2}(?:-[A-Z]{2})?',
    check: (value) =>
      LANGUAGE_CODES.has(value.slice(0, 2)) &&
      (value.length === 2 || COUNTRY_CODES.has(value.slice(3))),
    group: 'global',
  },
  {
    id: 'iso-date',
    label: 'an ISO 8601 date',
    example: '2026-03-31',
    pattern: '\\d{4}-\\d{2}-\\d{2}',
    check: isoDateValid,
    group: 'global',
  },
  postal('US', 'US ZIP code', '\\d{5}(?:-\\d{4})?', '94105'),
  postal('GB', 'UK postcode', '[A-Z]{1,2}\\d[A-Z\\d]? ?\\d[A-Z]{2}', 'SW1A 1AA'),
  postal('CA', 'Canadian postal code', '[ABCEGHJ-NPRSTVXY]\\d[A-Z] ?\\d[A-Z]\\d', 'K1A 0B1'),
  postal('IE', 'Irish Eircode', '[A-Z]\\d[\\dW] ?[0-9AC-FHKNPRTV-Y]{4}', 'D02 X285'),
  postal('NL', 'Dutch postcode', '[1-9]\\d{3} ?[A-Z]{2}', '1012 AB'),
  postal('DE', 'German postcode', '\\d{5}', '10115'),
  postal('FR', 'French postcode', '\\d{5}', '75008'),
  postal('IT', 'Italian postcode', '\\d{5}', '00184'),
  postal('ES', 'Spanish postcode', '(?:0[1-9]|[1-4]\\d|5[0-2])\\d{3}', '28013'),
  postal('PT', 'Portuguese postcode', '\\d{4}-\\d{3}', '1000-001'),
  postal('BE', 'Belgian postcode', '[1-9]\\d{3}', '1000'),
  postal('CH', 'Swiss postcode', '[1-9]\\d{3}', '8001'),
  postal('AT', 'Austrian postcode', '[1-9]\\d{3}', '1010'),
  postal('DK', 'Danish postcode', '[1-9]\\d{3}', '2100'),
  postal('NO', 'Norwegian postcode', '\\d{4}', '0150'),
  postal('SE', 'Swedish postcode', '[1-9]\\d{2} ?\\d{2}', '114 55'),
  postal('FI', 'Finnish postcode', '\\d{5}', '00100'),
  postal('PL', 'Polish postcode', '\\d{2}-\\d{3}', '00-950'),
  postal('IN', 'Indian PIN code', '[1-9]\\d{5}', '110001'),
  postal('AU', 'Australian postcode', '\\d{4}', '2000'),
  postal('NZ', 'New Zealand postcode', '\\d{4}', '6011'),
  postal('JP', 'Japanese postcode', '\\d{3}-?\\d{4}', '100-0001'),
  postal('CN', 'Chinese postcode', '\\d{6}', '100000'),
  postal('SG', 'Singapore postcode', '\\d{6}', '018956'),
  postal('BR', 'Brazilian CEP', '\\d{5}-?\\d{3}', '01310-100'),
  postal('MX', 'Mexican postcode', '\\d{5}', '06000'),
  postal('ZA', 'South African postcode', '\\d{4}', '8001'),
  {
    id: 'phone.US',
    label: 'a US phone number',
    example: '(415) 555-0132',
    pattern: '(?:\\+?1[ .-]?)?\\(?[2-9]\\d{2}\\)?[ .-]?[2-9]\\d{2}[ .-]?\\d{4}',
    group: 'phone',
  },
  {
    id: 'phone.GB',
    label: 'a UK phone number',
    example: '020 7183 8750',
    pattern: '(?:\\+44 ?|0)[1-9](?: ?\\d){8,9}',
    group: 'phone',
  },
  {
    id: 'phone.IN',
    label: 'an Indian mobile number',
    example: '+91 98765 43210',
    pattern: '(?:\\+91[ -]?|0)?[6-9]\\d{4} ?\\d{5}',
    group: 'phone',
  },
  {
    id: 'phone.DE',
    label: 'a German phone number',
    example: '030 1234567',
    pattern: '(?:\\+49 ?|0)[1-9](?:[ /-]?\\d){5,12}',
    group: 'phone',
  },
  {
    id: 'phone.FR',
    label: 'a French phone number',
    example: '01 23 45 67 89',
    pattern: '(?:\\+33 ?|0)[1-9](?:[ .]?\\d{2}){4}',
    group: 'phone',
  },
  {
    id: 'tax.US-EIN',
    label: 'a US EIN',
    example: '12-3456789',
    pattern: '\\d{2}-?\\d{7}',
    group: 'tax',
  },
  {
    id: 'tax.GB-UTR',
    label: 'a UK UTR',
    example: '1234567890',
    pattern: '\\d{10}',
    group: 'tax',
  },
  {
    id: 'tax.AU-ABN',
    label: 'an Australian ABN',
    example: '51824753556',
    pattern: '\\d{11}',
    check: abnValid,
    group: 'tax',
  },
  {
    id: 'tax.BR-CNPJ',
    label: 'a Brazilian CNPJ',
    example: '11222333000181',
    pattern: '\\d{14}',
    check: cnpjValid,
    group: 'tax',
  },
  {
    id: 'tax.IN-GSTIN',
    label: 'an Indian GSTIN',
    example: '27AAPFU0939F1ZV',
    pattern: '\\d{2}[A-Z]{5}\\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]',
    check: gstinValid,
    group: 'tax',
  },
];

const BY_ID = new Map(PRESETS.map((preset) => [preset.id, preset]));

export const presetById = (id: string): Preset | undefined => BY_ID.get(id);

/** Whether `value` (already normalized) is a valid example of the preset. */
export function matchesPreset(preset: Preset, value: string): boolean {
  return matchesPattern(preset.pattern, value) && (preset.check?.(value) ?? true);
}

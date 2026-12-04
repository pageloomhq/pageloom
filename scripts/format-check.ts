// Formats the same dates and numbers with `Intl` in Bun and in Chromium, in the ways the engine may
// (adr/0028), and fails if any differ. Run it whenever either runtime is upgraded.
// bun run check:format [--all]
import { withPage } from '../packages/testing/src/browser';

/** Everything formatted, by name. Self-contained: the browser runs a copy of its source. */
function formatAll(): Record<string, string> {
  const locales = ['en-US', 'en-GB', 'en-IN', 'de-DE', 'fr-FR', 'ar-SA', 'ar-EG', 'hi-IN', 'ja-JP'];
  const zones = ['UTC', 'Asia/Kolkata', 'America/New_York', 'Europe/London'];
  const styles = ['short', 'medium', 'long', 'full'] as const;
  const instants = [
    '2026-01-05T00:30:00Z',
    // An hour either side of the change to daylight saving time in New York.
    '2026-03-08T06:59:00Z',
    '2026-03-08T07:01:00Z',
    '2026-07-14T18:45:09Z',
    // Before time zones had their present offsets.
    '1900-01-01T12:00:00Z',
  ];
  const numbers = [0, 7, -1234.5, 1234567.891, 100000000, 0.005, 2.675];
  const out: Record<string, string> = {};

  for (const locale of locales) {
    for (const timeZone of zones) {
      for (const style of styles) {
        // Times are always short: longer ones name the zone, which the runtimes do differently.
        const formats = {
          date: new Intl.DateTimeFormat(locale, { timeZone, dateStyle: style }),
          time: new Intl.DateTimeFormat(locale, { timeZone, timeStyle: 'short' }),
          dateTime: new Intl.DateTimeFormat(locale, {
            timeZone,
            dateStyle: style,
            timeStyle: 'short',
          }),
        };
        for (const [kind, format] of Object.entries(formats)) {
          for (const instant of instants) {
            out[`${kind}|${locale}|${timeZone}|${style}|${instant}`] = format.format(
              new Date(instant),
            );
          }
        }
      }
    }
    const kinds: [string, Intl.NumberFormatOptions][] = [
      ['number', {}],
      ['integer', { maximumFractionDigits: 0 }],
      ['percent', { style: 'percent', maximumFractionDigits: 2 }],
      ...['INR', 'USD', 'EUR', 'JPY', 'SAR', 'KWD'].map(
        (currency): [string, Intl.NumberFormatOptions] => [
          `currency ${currency}`,
          { style: 'currency', currency },
        ],
      ),
    ];
    for (const [kind, options] of kinds) {
      const format = new Intl.NumberFormat(locale, options);
      for (const value of numbers) out[`${kind}|${locale}|${value}`] = format.format(value);
    }
    // As field formats give them (adr/0036): exact decimal text, and no sign on nothing.
    const exact = [
      '12345678901234567890.123456789',
      '9007199254740993',
      '-2.675',
      '-0.001',
      '0.175',
    ];
    for (const [kind, options] of kinds) {
      const format = new Intl.NumberFormat(locale, { ...options, signDisplay: 'negative' });
      for (const value of exact) {
        out[`exact ${kind}|${locale}|${value}`] = format.format(value as Intl.StringNumericLiteral);
      }
    }
  }
  return out;
}

/** Spaces and direction marks, which look alike or not at all, shown by their code points. */
const visible = (value: string) =>
  value.replace(/[^\P{Z} ]|\p{Cf}/gu, (c) => `<${c.codePointAt(0)?.toString(16)}>`);

const bun = formatAll();
const { browser, agent } = await withPage(
  new Map([['/', { type: 'text/html', body: '<!doctype html>' }]]),
  async (page) => ({
    browser: await page.evaluate(formatAll),
    agent: await page.evaluate(() => navigator.userAgent),
  }),
);

const names = Object.keys(bun);
if (names.length !== Object.keys(browser).length) throw new Error('the sets differ in size');
const different = names.filter((name) => bun[name] !== browser[name]);

console.log(`Bun ${Bun.version}, ICU ${process.versions.icu}`);
console.log(agent);
console.log(`${different.length} of ${names.length} values differ`);

const count = (part: number) => {
  const found = new Map<string, number>();
  for (const name of different) {
    const key = name.split('|')[part] as string;
    found.set(key, (found.get(key) ?? 0) + 1);
  }
  return Object.fromEntries(found);
};
console.log('by kind', count(0));
console.log('by locale', count(1));

// One example of each kind in each locale, unless all are asked for.
const seen = new Set<string>();
for (const name of different) {
  const group = name.split('|').slice(0, 2).join('|');
  if (!process.argv.includes('--all') && seen.has(group)) continue;
  seen.add(group);
  console.log(`${name}\n  bun     ${visible(bun[name] ?? '')}`);
  console.log(`  browser ${visible(browser[name] ?? '')}`);
}
if (different.length > 0) process.exit(1);

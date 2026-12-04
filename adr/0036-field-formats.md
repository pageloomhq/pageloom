# 0036. Field formats

- Status: proposed
- Date: 2026-12-04

## Context

Fields and columns may name a format. Values are exact decimals (adr/0034), and `Intl` is used within the limits
of adr/0028. A format has no time zone setting.

## Decision

- Formats: `text`, `number`, `integer`, `currency`, `percent`, `date`, `time`, `dateTime`, `join`.
  `amountInWords` is not built. A setting a format does not use is an error. Nothing formats as empty text.
- Numbers reach `Intl` as decimal text. Halves round away from zero. Without `decimals`, `number` and `percent`
  show every place, up to 20 and 18; `currency` takes the currency's own. A number that rounds to nothing has
  no minus sign. Text that looks like a number is not one.
- Dates are ISO 8601 text, `2026-01-05` with an optional time. The date and time are shown as written: an offset
  is checked and not applied. A date alone cannot be shown as a time.
- The locale is `en-US` unless the format names one. A currency format needs its code.
- The linter reports settings a format cannot work with, but not a missing currency code, which the design's own
  examples leave out (`model.md`). Rendering reports that and an unknown locale, whether or not there is a value. A formatted value has at most 100,000 characters (`data.too_long`).

## Consequences

- A date never moves to another day, and a time is not converted to the reader's or a template's zone.
- Converting time zones would need a new setting.
- The runtime guarantee is that of adr/0028, now for numbers in field formats too.

## Alternatives considered

- **Convert offsets to UTC:** a late evening elsewhere would show the next or previous day.

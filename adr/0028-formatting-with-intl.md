# 0028. Dates and numbers are formatted with `Intl`

- Status: accepted
- Date: 2026-12-02

## Context

`now` runs and field formats need dates and numbers as text. `docs/design/data.md` says to format through `Intl`.
Determinism (adr/0005) asks for identical output in Bun and the browser, and `Intl` takes its wording and time zone
data from each runtime's own libraries.

We compared 2,727 values (9 locales, 4 time zones, dates, times, numbers, percentages, 6 currencies) in Bun 1.4.5
(ICU 78.3) and headless Chromium 159. With every length of time, 72 differed, all of them `long` or `full` times in
`Europe/London` on GMT, in how the zone is named ("GMT" against "GMT+0"). With times in `short` style, none differ.

## Decision

The engine formats with `Intl`, within these limits:

- **Nothing comes from the host.** Every call names a locale and a time zone. Without one in the template, the
  locale is `en-US` and the time zone `UTC`. A locale the runtime does not support, or an unknown time zone, is an
  error, so that `Intl` never falls back to the host's own.
- **Dates** take `dateStyle` (`short`, `medium`, `long`, `full`; default `medium`). **Times** are always `short`,
  which names no zone. A date and time is both.
- **The generation time is passed in** with the render options. A template with a `now` run fails without it; the
  engine never reads the clock.
- **The guarantee for formatted values is narrower.** Identical bytes are promised for the same pinned runtime.
  A browser may word a date or number differently from the server. The server's PDF is the document of record.
- **The runtime is part of the engine version:** upgrading Bun is an engine change.
- `bun run check:format` compares Bun and Chromium on these combinations.

This amends adr/0005 and `docs/design/contracts.md`, section 8.

## Consequences

- All locales work, without shipping or updating locale data.
- A runtime upgrade can change the text of a document, and so its line breaks. Run `check:format` and the golden
  tests with it; it does not yet run in CI.
- Not compared: Firefox, Safari, other versions of either runtime, and Bun 1.4.4, the pinned version.
- The editor's preview may differ from the server where a document has formatted values, and so may a PDF made again
  in a browser from a repro bundle.
- Times with seconds or a zone name need a new setting and a new comparison.

## Alternatives considered

- **Our own formatter with fixed locale data:** identical everywhere, but much more work, locale and time zone data
  to ship and update, and only the locales we add.
- **Numeric formats only:** small and identical, with no month names or local styles.

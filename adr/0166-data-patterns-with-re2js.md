# 0166. Data patterns with re2js

- Status: accepted
- Date: 2026-12-20

## Context

The data rules (`docs/design/data.md`, "Rules") include patterns, global presets (email, phone, postal
codes, IBAN, VAT, ISBN, ISO codes), regional tax-ID packs and normalizing (trim, remove spaces, upper
case). User patterns must never run on JavaScript's `RegExp` (catastrophic backtracking); the design
names re2js. Akhil approved adding re2js 2.10.0 (2.11.0 was younger than 14 days) on 2026-12-20.

## Decision

- `re2js` 2.10.0, pinned, is a dependency of `@pageloom/core` (pure JavaScript, so core stays portable).
  `core/src/data/patterns.ts` is the only place that compiles patterns; compiled patterns are cached
  (500, oldest dropped first).
- Data schema keywords (adr/0137 subset, extended):
  - `pattern`: an re2 pattern that the **whole** value must match. This differs from JSON Schema, whose
    `pattern` searches inside the value; anchors are not needed. At most 500 characters. Patterns that
    do not compile are refused by `checkDataSchema` (so when a template is saved) with a plain message:
    look-around and back-references are named as unsupported.
  - `preset`: one of `PRESETS` (email, url, phone, iban, bic, eu-vat, isbn, ean, upc, currency,
    country, language, iso-date; `postal.<country>`; `phone.<country>`; `tax.<country>-<id>`). A preset
    is a pattern plus an optional check (IBAN mod 97 and lengths, GTIN and ISBN check digits, ABN, CNPJ,
    GSTIN, ISO code lists). No country is the default.
  - `normalize`: `trim`, `removeSpaces`, `upper`, applied in order to the value patterns and presets
    see. Lengths and other rules still see the value as sent.
- A value that fails is a `data.pattern` error, with the preset's label and example, or the field's own
  `message`. `compareDataSchemas` reports added or changed patterns as breaking (`field.pattern`),
  removed ones as not.
- Studio: the Data tab's Rules for a text field gain Pattern (presets grouped as Common, Postcodes,
  Phone numbers, Tax IDs, or a custom pattern), the normalizing steps and a box to try a value. re2js is
  its own chunk (rolldown `advancedChunks` group), so no route chunk passes its budget; the entry budget
  now counts the entry and every chunk preloaded with it, which that split changes.

## Consequences

- Rule severities (warnings), date rules relative to fields, calculated and conditional rules are
  still to come; patterns are errors.
- The first-load size of the studio grew by about 7 KB (Brotli) from the different chunk split; re2js
  (about 39 KB) is not part of it.

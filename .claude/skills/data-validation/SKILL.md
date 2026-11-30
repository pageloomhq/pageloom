---
name: data-validation
description: Data schema, validation rules, re2js patterns, presets, expressions, error codes and form-fill validation.
---

# Data validation

Source of truth: `docs/design/data.md`.

## Principles

- **One validator:** `validatePayload(schema, data)` lives in `packages/core/src/validation` and
  is the only implementation. API, SDK, form-fill page and editor all import it.
- **Checked before anything costly:** the API validates before queueing. Rejected requests and
  dry runs (`POST /v1/templates/:id/validate`) are never billed but do count toward rate limits.
- **Every error at once:** collect up to 100 errors, never stop at the first.
- **Paths:** `customer.vatId`, `items[3].qty` (bracket indexes). Forms convert to `items.3.qty`.

## Rule types

required · type · length · range (+ decimal places) · allowed values · pattern (preset or custom)
· date rules (relative to other fields) · row count · unique (table column) · calculated check
(expression, tolerance 0.01) · conditional (rule applies when an expression is true) · content fits.

Each rule has `severity: 'error' | 'warning'`, an optional custom `message`, and an `example`.
Column rules apply to every row of the array.

## Patterns

- **Never use JavaScript's RegExp for user-supplied patterns.** Compile with **re2js** (linear
  time). Cache compiled patterns by `flags:pattern`.
- Always match the **whole value** (`matcher(value).matches()`), never a substring.
- Max pattern length 500. Reject unsupported syntax (back-references, lookaround) **when the rule
  is saved**, with a plain-language message.
- Normalise before matching when the rule says so: `trim`, `removeSpaces`, `upper`.
- Presets are global: email, URL, phone (E.164 plus per-country formats), postal codes per country,
  IBAN (mod-97 checksum), SWIFT/BIC, EU VAT numbers, ISBN/EAN/UPC (checksums), ISO currency, country and
  language codes, ISO 8601 dates. Country tax IDs (US EIN, UK UTR, AU ABN, BR CNPJ, IN GSTIN, …) ship as
  regional preset packs: data plus tests, never engine code. No country is the default.
  Each preset has tests with valid and invalid values.
- Expressions in calculated and conditional rules use the jsep parser and our own evaluator;
  never `eval` or `new Function`.

## Error response

```json
{ "error": { "type": "validation_error", "message": "3 problems found in the payload",
  "requestId": "req_...", "errors": [
    { "path": "items[3].qty", "rule": "range", "message": "qty must be at least 1" } ] } }
```

Warnings never block generation; they are returned alongside a successful result.

## Tests

Every rule type needs passing and failing cases; use fast-check for property tests (for example,
"any string matched by the IBAN preset has a valid mod-97 checksum"). Add a test proving a known
catastrophic-backtracking pattern completes in under 50 ms on a long input.

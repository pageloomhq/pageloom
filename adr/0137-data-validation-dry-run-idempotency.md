# 0137. Data schema, validation, dry run and idempotency

- Status: accepted
- Date: 2026-12-17

## Context

Build item 3.4: validation, dry run, idempotency, errors. Check: all errors at once; no double billing.
The template's `dataSchema` was free JSON (engines refused templates that set it), and the engine
reported missing data by throwing on the first problem. Pattern rules, presets and country packs are
2.9; billing is 3.5.

## Decision

- **Data schema** (`packages/core/src/data/schema.ts`): a subset of JSON Schema, so other tools read
  it: `type` (or a list, for `null`), `required`, `properties`, `items`, `minItems`, `maxItems`,
  `uniqueBy` (a field, or `.` for the item), `minLength`, `maxLength`, `minimum`, `maximum`,
  `decimals`, `enum`, `format` (`date`, `date-time`, `email`, checked without user patterns), and
  `message`, which replaces a rule's message. `$schema`, `title`, `examples`, `default` and
  `additionalProperties` are accepted and ignored. Any other keyword is refused
  (`template.data_schema`, every problem listed) by `validateTemplate`, so no rule is silently skipped.
  `pattern` comes with re2js (2.9).
- **Validator** `validateData(schema, data)` in core: every problem at once, paths such as
  `items[3].qty` (property names that are not plain are quoted), stage `data`, at most 100 then one
  `data.limit`. New catalog codes: `data.length`, `data.range`, `data.decimals`, `data.allowed`,
  `data.count`, `data.unique`, `data.format`, `data.limit`, `template.data_schema`. A `null` for an
  optional property whose type does not allow it counts as missing.
- **Engine.** `layoutDocument` runs `validateData` before layout and throws one `RenderError` with
  every data problem; templates with a `dataSchema` render.
- **API.** `POST .../templates/:id/validate { environment | version, data, layout? }` is the free dry
  run (any member; answers `201` as every temenos POST): the data stage, and with `layout` the layout
  stage (pages and warnings, no PDF). Generate and jobs check data first and refuse it with
  `422 DATA_INVALID` listing every problem; a job checks every record before anything is stored or
  queued, with paths such as `records[1].items[0].qty`.
- **Idempotency.** temenos honours `Idempotency-Key` on every POST (one user, route and body; the
  answer replayed for 24 hours with `Idempotent-Replayed: true`; another body is
  `422 IDEMPOTENCY_KEY_REUSED`). With `REDIS_URL` the cache is `@temenosjs/redis`, so keys hold across
  instances. A streamed PDF is not replayed (temenos keeps only plain answers): a retried generate
  renders again; 3.5 bills by the key, so it is not billed twice. The dry run opts out.
- **Rate limit** is configurable (`RATE_LIMIT_PER_MINUTE`, default 300 per address).

## Consequences

- Data rules derived from the template's bindings, warnings, patterns, presets and packs are 2.9.
- 3.5 records usage with the idempotency key (unique per workspace), which makes "billed once" a
  database guarantee for generate too.

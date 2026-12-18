# 0147. Formulas from data

- Status: accepted
- Date: 2026-12-18

## Context

Build item 3.11 (math milestone M3): formula blocks and inline formulas whose LaTeX comes from the
payload (question banks, worksheets), checked before rendering with positioned errors, and nothing
billed for a rejected payload. Formula blocks and runs (adr/0117) held only their own LaTeX.

## Decision

- **Model (additive):** a formula block and a formula run take an optional `binding`, a data path.
  With it, the LaTeX is the text at that path (read like a field, so a repeat's item comes first) and
  `latex` is only a sample for the editor. The block plugin reads it in `validate`, `measure` and
  `layout` and lists the path in `dataPaths`; the engine's run resolution puts the data's text into
  a bound run before the text service sets it. A bound block's alternative text is "Formula" (its
  text is not known where alternative text is made).
- **Data formats `latex` and `latex-chem`** in the data schema (adr/0137): the value is read by the
  LaTeX reader (chemistry as the inside of `\ce{…}`) and a failure is `data.format` with the data
  path, the message and `details: { format, position }`. Every problem is listed at once, before
  layout, so a rejected payload is never billed (`DATA_INVALID`; the dry run says the same).
  Without the format, a bound formula that cannot be read fails at render with `math.parse_error`
  (422, before any charge).
- **Fix:** `computeRequires` no longer asks for plugins for the blocks the engine expands itself
  (`if`, `repeat`, `component`, `list`); templates using them could not be published before.

## Consequences

- The JSON Schema (`packages/core/schema/template-v2.schema.json`) gains the two `binding` fields.
- Placeholders inside one formula (`\frac{\data{a}}{\data{b}}`) are later work.
- A golden "question paper" PDF needs the owner's approval of its snapshot; the API test covers it
  until then.

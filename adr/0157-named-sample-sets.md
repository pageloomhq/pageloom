# 0157. Named sample sets

- Status: accepted
- Date: 2026-12-19

## Context

The Data panel lists "sample data sets (also regression test cases)" (`docs/design/editor.md`), the
preview switches between them (budget: visible page in under 300 ms), and named sets are the test cases
of the regression checks before publishing (`docs/design/engine.md`, "Regression checks"). The model had
one `sampleData` object only.

## Decision

- `sampleSets?: { id, name, data }[]` on the template, beside `sampleData`, which stays the default set
  (the one the API, fields list and calculations show when nothing else is chosen). `id` follows the
  model's id pattern and is unique among the sets; `name` is not empty; `data` is a JSON object.
- Limits: at most 20 sets and 4 MiB of compact JSON for all of them (the default set keeps its own 1 MiB
  limit). Sets are free JSON for the size walker, as `sampleData` is.
- Core `setTemplateData` takes `sampleSets` (an empty list removes them). The engine and the API ignore
  the sets: data for a render always comes with the request.
- In the studio, the set the preview uses is a view setting, not saved in the template. "Check every set"
  checks each set's data against the schema with core `validateData` and lays it out with the preview's
  engine, reporting problems and pages per set. Visual diffs against the published version at publish
  time come with the publish flow.

## Consequences

- The published JSON Schema gains `sampleSets`; existing templates are unchanged.
- Sets travel with the template: published versions keep the sets they had, which later regression
  checks compare against.

# 0162. Regression checks before publishing

- Status: accepted
- Date: 2026-12-20

## Context

Build item 4.11 asks for "Publish with regression diffs and engine notes", checked by "Breaking changes
flagged". `engine.md` (guarantee 3) says: "named sample data sets are test cases; Publish shows visual diffs,
page-count changes and new warnings; also via API and on engine upgrades", and `editor.md` lists for Publish
"Regression diffs, breaking schema warnings, engine version notes, new version". Published versions record the
engine version and compatibility profile they were checked with (adr/0056); only the current engine build is
loaded, so an older engine version cannot be laid out side by side, but an older profile can. Data sets are the
draft's `sampleData` and `sampleSets` (adr/0157).

## Decision

- `@pageloom/core` gets `compareDataSchemas(before, after)`: every change between two data schemas with a code
  (`schema.added|removed`, `field.added|removed|required|optional|type|limit|format|values|unique`), the data
  path (`items[].qty`) and `breaking`, true when data the old schema accepted may be refused by the new one.
  Adding a schema is breaking; removing a field is not (extra properties are accepted and ignored). A property
  test checks that non-breaking changes keep accepted data valid.
- The engine's profiles carry `notes` (what each changes from the one before, in words) and
  `profileNotes(from)` lists what publishing again with the latest profile changes.
- `POST /v1/workspaces/:w/templates/:t/regression` (body `{ against? }`, read access, free, nothing stored)
  lays each data set out twice: the published version (latest, or `against`) with its own profile, which is what
  it serves today, and the draft with the latest profile, both with the workspace's design check. It answers,
  per set, pages, a SHA-256 of each page's display list (equal hashes draw equal pages, by the determinism
  guarantee), warnings and design issues, errors (such as data the new schema refuses), the changed page
  numbers, and the new and gone warnings (design issues compared by code and block, since their messages carry
  measured values). It also answers the schema changes and engine notes: a different engine version or profile
  is said in words with the profile notes, and when the profile differs the published version is laid out with
  the latest profile too, so the engine's own changes show apart from the draft's.
- Publishing refuses a breaking schema change against the latest version with 409 `SCHEMA_BREAKING` (the
  breaking changes in `details.changes`) unless the body says `acceptBreaking: true`; the audit event
  `template.published` then records the breaking paths. A publish without a body is otherwise unchanged; the
  first version is never breaking. The SDK's `publish` takes `acceptBreaking` and gains `regression`.
- The studio's publish dialog (4.11b) shows the report and draws the changed pages with its own engine worker
  (published version and draft side by side, with the differing pixels marked); breaking changes need a tick
  before Publish.

## Consequences

- A client that publishes schema changes which narrow what data is accepted must now send `acceptBreaking`.
  That is the point of the item: such a version, once deployed, refuses payloads that worked.
- A regression check costs up to three layouts per data set (at most 21 sets); it runs outside the database
  transaction, as the design check does, and has a two-minute timeout.
- Pictures and fonts are prepared as generation prepares them, so a changed linked picture shows as a change
  on both sides only if the fetch cache sees it.
- Visual diffs over the API (page images) are not served: callers compare page hashes; the studio draws pixels.

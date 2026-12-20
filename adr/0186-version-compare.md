# 0186. Comparing any two published versions in the studio

- Status: accepted
- Date: 2026-12-20

## Context

5.10 asks for a visual diff: reviewers and auditors want to see exactly what changed between two
versions. The publish dialog already compares the draft with the latest version (adr/0162) using the
studio's engine worker; nothing compares two older versions.

## Decision

- The template page gets Compare versions (two or more versions): pick From and To.
- Content: core `compareTemplates` (adr/0184) lists added, removed, changed (text before and after),
  moved blocks and settings by area. HTML templates are compared by their pages only.
- Pages: the worker's `compare` request draws pages 1 to 6 of both versions, each under the engine
  profile it was published with (`after.profile` is new and optional), filled with the To version's
  sample data. Pages that print differently are shown side by side or with differing pixels marked.
- No new API: both versions come from `GET .../versions/:n`; drawing stays in the browser.

## Consequences

- At most six pages are drawn; later pages are not compared. Other sample sets are not drawn.
- The API has no page images; a server-side diff (for audit exports) can come with 5.11.

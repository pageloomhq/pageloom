# 0035. Computed values

- Status: proposed
- Date: 2026-12-04

## Context

Templates name calculations in `computed`, usable anywhere (`docs/design/data.md`). Payloads are not trusted, and
a payload may hold a key of the same name.

## Decision

- A computed name stands before a payload value of the same name, so a sender cannot set what the template works
  out. It is found by bare name in the outermost scope, and through `$root`, or `$parent` where that is the
  outermost. Inside a list's items it is not found by bare name, as for any outer value (adr/0034).
- Each is worked out when first asked for, once per document. All expressions of a document share one budget of
  steps.
- The linter reports every expression that cannot be read, computed values that use each other in a cycle, and
  chains of more than 32. Rendering refuses them too.

## Consequences

- Renaming a payload key to a computed name changes nothing in the output, with no warning.
- A cycle through a name that only data gives, as `$root[key]`, is found when rendering, not by the linter.

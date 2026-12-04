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
- A computed name is a plain name: no dots, spaces, `$` or reserved words, so that a path can name it.
- Each is worked out when first asked for, once per document. All expressions and joined lists of a document
  share one budget of 5,000,000 steps.
- Inside a list's items, and in a repeat's own conditions and keys, a bare computed name is a linter error: an
  item of the payload would stand before it. `$root.name` says what is meant.
- The linter reports every expression that cannot be read, computed values that use each other in a cycle, and
  chains of more than 32. Rendering refuses them too.

## Consequences

- A template that passes `$root` around whole, as in `(a ? $root : b).total`, reads the payload, not the computed
  value. Only the template's author can write that.
- Large documents may need more steps; bulk work is item 2.7.
- Renaming a payload key to a computed name changes nothing in the output, with no warning.
- A cycle through a name that only data gives, as `$root[key]`, is found when rendering, not by the linter.

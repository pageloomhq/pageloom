# 0037. Values for plugins

- Status: proposed
- Date: 2026-12-04

## Context

Plugins read the data themselves: a table for its fonts, its checks and its layout. Raw data holds no computed
values (adr/0035) and nothing formatted (adr/0036).

## Decision

- The engine gives plugins a `ValueReader`: `text(path, format?)` and `list(path)`. It is in
  `ValidationContext` and `MeasureContext`, and `resources` takes it as a third argument.
- A path may start with a computed name, which stands before the data's own.
- Without a format, data prints as before; computed numbers print as exact decimals.
- A field run takes a format and may name a computed value. A table column's format applies to its cells.
- Expression errors are render errors, with the path they happened at.
- This only adds to the contract, so `apiVersion` stays 1.

## Consequences

- A plugin that reads `data` directly sees no computed values.
- A table column's path is read in the payload row; it cannot name a computed value or calculate per row
  (item 2.4).

## Alternatives considered

- **A copy of the data with computed and formatted values written in:** formats belong to the field or column,
  not to the data, and exact decimals would have to become strings or floating point.

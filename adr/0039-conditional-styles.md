# 0039. Conditional styles

- Status: proposed
- Date: 2026-12-04

## Context

A block may carry `styleWhen`: conditions, each with a style. The model does not say what wins when styles
disagree.

## Decision

- Rules are applied in order, each whose condition holds over what came before. Conditions are those of `if`
  (adr/0038), read where the block stands, so inside a repeat they see the item.
- The block's named style comes first, then `styleWhen`, then the paragraph's own settings and the marks of its
  text. What is written on the text itself is final.
- Every rule's style is read, whether or not its condition holds, and each rule counts as five steps of the
  document's budget.
- `rowStyleWhen` of tables is not built (item 2.4).

## Consequences

- A condition cannot override a mark or a paragraph setting; remove those where a condition should decide.

# 0078. Captions

- Status: accepted
- Date: 2026-12-10

## Context

Item 2.6b. Every block may carry `caption: { kind, position, runs, numbered }`, and the engine refused it. The
design says nothing more: how a caption is numbered, worded, kept with its block, or found by a reference.

## Decision

- **A caption is a paragraph the engine makes.** After `if`, `repeat`, `component` and `list` blocks are expanded,
  one pass over each section's body, through containers and cells, puts a paragraph before (`above`) or after
  (`below`) each block that has a caption, and takes the caption off the block. Copies a repeat made are numbered
  one by one. Its ID is `<block id>.caption`, so a link or a reference (2.6c) leads to it.
- **Numbering** counts each kind on its own (`figure`, `table`, `equation`), in document order, going on
  across the sections of a document. A numbered caption reads `Figure 1. <runs>`: the labels are English
  (`Figure`, `Table`, `Equation`), as the default labels of carried totals are; a template in another language
  writes its caption with `numbered: false`. The caption's runs are read like any paragraph's, fields included.
- **Style:** the template's style named `caption` if it has one, otherwise the body's.
- **Keeping together:** a caption above has `keepWithNext`, so it moves with the start of its block. A block with a
  caption below has `keepWithNext`, unless it sets its own, so the caption is not alone at the top of a page; a
  block taller than a page ignores it, as the paginator does for any such rule. Inside a container (other than
  `columns`) the paginator sees only the container, which divides between the two as it does between children.
- **Not built:** a caption at the side, the label in another language apart from writing it out, a list of figures
  (a `toc` of captions comes with 2.6e).

## Consequences

- No contract change; the pass is in the engine beside the one for lists. The 53 earlier goldens are unchanged.
- References (2.6c) read the numbers from this pass.

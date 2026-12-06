# 0051. Alternative text

- Status: accepted
- Date: 2026-12-06

## Context

A `Figure` in a tagged PDF needs a description, and content with none should be skipped, not read as an unnamed
figure. The tree carried a tag's `alt`, but no block supplied one. The model gave `qr` and `barcode` no `alt`.

## Decision

- A plugin may give `alt(block)`, and the engine passes it on the block's `beginTag`.
- An `image` with alt text is a `Figure` with that text. One with none, or with only spaces, is an `Artifact`:
  decoration, which a reader skips. The linter warns of it (`lint.image_alt`, a warning, never an error).
- `qr` and `barcode` gain an optional `alt` in the model. Without one they read as "QR code" or "Barcode",
  never as their value, which may be private.
- A picture inside a line has no alt of its own, so it is an `Artifact` within its paragraph. An `alt` on an
  `image` run needs a model change and is left for later.
- Shapes, rules and the backgrounds of containers stay decoration.

## Consequences

- The published JSON Schema file changes: `alt` on `qr` and `barcode`.
- The linter now has warnings; callers that stop on errors are unchanged.
- Alt text is the same for every copy of a block that a repeat makes: it cannot be bound to data.

# 0230. A bundled monospaced font for code, and line numbers on narrow pages

- Status: accepted
- Date: 2026-12-21

## Context

Code blocks (adr/0182) took any template font, but no monospaced one was bundled, so code was set in
Noto Sans and its columns did not line up. Section line numbers (adr/0181) stood a fixed 18 pt left of
the body: with a margin narrower than that they were drawn off the page.

## Decision

- Font: JetBrains Mono 2.304 (SIL OFL 1.1, January 2023), Regular, Italic, Bold and Bold Italic,
  in `assets/fonts` with its licence, listed in the manifest and `NOTO_FACES` with no scripts: it is
  used only by name (`family: 'JetBrains Mono', source: 'builtin'`), never as a fallback. Noto Sans
  Mono was tried first, but it has no italic, and code comments are set in italic.
- Studio: JetBrains Mono is in the font menu; a new code block (Add panel or slash menu) lists the
  family in the template, in the same undo step, and is set in it. A template with no fonts gets
  Noto Sans first, so the default stays the same. Existing blocks and templates are unchanged.
- HTML: `font-family: monospace` or `ui-monospace` (and so `pre`, `code`, `kbd`, `samp` by default)
  is JetBrains Mono wherever the host has it (the API, @pageloom/print with its Noto set).
- Code plugin: a block with its own font also asks for the default font, whose metrics its line
  breaks use; before, such a block failed with `resource.font_missing`.
- Line numbers: when the margin is too narrow for the distance asked for, they move nearer the text,
  keeping 4 pt from the page edge and at least 2 pt from the text; with less room they start at the
  edge. Wider margins are laid out exactly as before.

## Consequences

- The fonts grow by about 1.1 MB (four faces); the studio loads them only when a code block uses
  them. HTML with monospace text now sets it in a monospaced font where it was Noto Sans.

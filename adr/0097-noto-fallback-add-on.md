# 0097. Noto fallback fonts as a print add-on

- Status: accepted
- Date: 2026-12-15

## Context

PR.5d: the spec (section 7) asks for the Noto family as built-in fallbacks for every script, in an optional
package loaded only for the scripts a document uses. The repository already holds the Noto files in
`assets/fonts` with a manifest; the engine asks its resources for `fallbackFonts(script, face)` lazily.

## Decision

- New package `@pageloom/print-fonts-noto`, with no dependencies: `NOTO_FACES` (mirrors the manifest; a
  test keeps them equal), `notoFonts(load)` taking the caller's file reader (portable), and the
  `./server` entry `notoFontsFromDisk(dir?)` (the only file allowed `node:*`).
- `createPrinter({ fallbacks })` takes any `FontFallbacks` (structural type in print, so print does not
  depend on the add-on). Print wraps its memory resources: a script the print's own fonts do not serve, or a
  family they lack, comes from the set, nearest face first. Files load on first use and stay with the
  printer; a failed load is tried again by the next print.
- The resources hash adds the set's ID (`noto-` plus each file's hash prefix), so output stays deterministic.
- Fallback families can also be chosen by `font-family`.

## Consequences

- Until PR.6 bundles the files, `notoFontsFromDisk()` defaults to the repository's `assets/fonts`.
- Still missing from the set: CJK, emoji (no static TrueType sources), italics; metric-compatible fallbacks
  for Arial, Times New Roman, Calibri and Cambria.

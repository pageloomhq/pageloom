# 0197. Spell check in the studio with nspell

- Status: accepted
- Date: 2026-12-21

## Context

5.9 asks for spell check in the editor. The pages are drawn on a canvas by the engine worker, so the
browser's own spell checker never sees the text. Akhil approved `nspell` with dictionaries (card,
2026-12-21).

## Decision

- `nspell` 2.1.5 (MIT) in a worker of its own (`editor/spell-worker.ts`), so loading a dictionary
  (seconds for Portuguese) never holds up typing. Dictionaries `dictionary-en` 4.0.0,
  `dictionary-en-gb` 3.0.0 and `dictionary-pt` 4.0.0 (Brazilian Portuguese, used under MPL-2.0;
  GPL-only dictionaries are left out), served by a Vite plugin at `/dictionaries/<lang>.{aff,dic}`
  with their licences (`THIRD_PARTY_NOTICES.md`); fetched only when a template needs one.
- The template's `language` picks the dictionary (default English); Hindi and Arabic have none
  yet, so spell check is off for them (the button says why).
- Words come from the text blocks the editor indexes (`Intl.Segmenter`, word-like segments); numbers,
  single letters and all-capital acronyms are skipped. Each word is checked once per language;
  unknown ones get a wavy underline drawn over the canvas like find matches. With the caret in one,
  a bar offers up to five suggestions (adjacent-letter swaps first, which nspell misses), Add to
  dictionary (kept in this browser's localStorage) and Ignore (until the editor closes). On/off is a
  top-bar button, kept per browser.
- Nothing leaves the browser: no word is sent to the API.

## Consequences

- Gaps: translations (`translations`) are not checked; no workspace dictionary shared between
  members; no Hindi or Arabic dictionary; table cells and other non-indexed text are checked only
  where the editor indexes them; a word is flagged while it is still being typed.

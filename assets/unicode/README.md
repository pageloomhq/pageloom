# Unicode data

Files of the Unicode Character Database 17.0.0, from `https://www.unicode.org/Public/17.0.0/ucd/` (the general
categories are in `extracted/`), under the Unicode License v3 (`17.0.0/LICENSE.txt`).

`bun run scripts/generate-unicode.ts` turns them into `unicode-data.ts` and `line-break-data.ts` in
`packages/engine/src/text`. It checks each file's SHA-256 first, and a test fails if a generated file is out of
date. `LineBreakTest.txt` (from `auxiliary/`) holds Unicode's line breaking cases, which the engine's tests run.
`emoji-data.txt` comes from `emoji/`. A new Unicode version changes how
text is split into runs, so it may change golden snapshots.

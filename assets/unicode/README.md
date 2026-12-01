# Unicode data

Files of the Unicode Character Database 17.0.0, from `https://www.unicode.org/Public/17.0.0/ucd/` (the general
categories are in `extracted/`), under the Unicode License v3 (`17.0.0/LICENSE.txt`).

`bun run scripts/generate-unicode.ts` turns them into `packages/engine/src/text/unicode-data.ts`. It checks each
file's SHA-256 first, and a test fails if the generated file is out of date. A new Unicode version changes how
text is split into runs, so it may change golden snapshots.

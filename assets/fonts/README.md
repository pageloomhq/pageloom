# Fonts

Noto fonts under the SIL Open Font License 1.1, static TrueType, taken from the releases' `hinted` builds
(Oriya and Symbols 2 carry no hinting instructions there). Latin, Greek and Cyrillic (Noto Sans) also
have italic, bold and bold italic faces, Devanagari and Arabic a bold face; other scripts are set in their regular
face, with a warning.

`manifest.json` lists every font: family, face, the scripts it is a fallback for (`Zsym` is symbols), the
release and repository under github.com/notofonts it comes from, its licence file and the file's SHA-256. The
tests and `bun run generate` take their fonts from it. A test compares each file with its hash, and its family,
version, weight and style with what the font says of itself.

To add or update a font, take `<Family>/hinted/ttf/<Family>-<Face>.ttf` and `OFL.txt` from a release archive
at least 14 days old, and update the manifest. A new release can change golden snapshots.

JetBrains Mono (OFL 1.1, release v2.304 from github.com/JetBrains/JetBrainsMono, four static faces) is the
monospaced family for code blocks (adr/0230); it is no script's fallback and is used only by name.

Chinese, Japanese, Korean and emoji fonts are missing: the sources have no static TrueType files, which are all
the PDF writer embeds (item 1.8).

Keep the licence files next to the fonts. Later phases seed these into object storage as the built-in fonts.

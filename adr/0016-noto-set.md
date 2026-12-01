# 0016. The Noto set, without CJK and emoji

- Status: proposed
- Date: 2026-12-01

## Context

`docs/design/fonts.md` asks for Noto for every script, and item 1.1 for no empty boxes in the corpus. The PDF
writer embeds only static TrueType fonts (ADR 0009). For Chinese, Japanese and Korean, `notofonts/noto-cjk`
and `google/fonts` offer CFF outlines or variable fonts; for emoji, `google/fonts` offers a variable font and
no static one was found. Not every release archive was opened.

## Decision

- Regular fonts for 20 more scripts and symbol sets are committed in `assets/fonts`, about 4 MB, listed with
  their releases and SHA-256 in `manifest.json`.
- Chinese, Japanese, Korean and emoji samples stay on the corpus's expected-failure list until item 1.8 adds
  CFF or variable fonts to the writer. Large fonts will then be downloaded by a script that pins each hash.
- Right-to-left scripts above U+FFFF stay with item 1.2.
- A canvas comparison case may be drawn finer than 6 pixels per point (changes ADR 0013). The page with every
  script is drawn at 8: at 6 it had 3 differing pixels in a tile against a limit of 2, and none with glyph
  origins on pixels or at 8. The limits are unchanged.

## Consequences

- Item 1.1 closes with the samples `Hang`, `Hani`, `Hira`, `Kana`, `Zsye` and `Phnx` failing, each by name.
  Text in them fails with a catalog error, never with empty boxes.
- The corpus shows that glyphs exist, not that text is shaped correctly. That needs readers of each script,
  with the `scripts` golden page.
- Thai, Lao, Khmer and Myanmar wrap only at spaces until item 1.2.
- The canvas comparison takes longer.

## Alternatives considered

- **Variable fonts in the writer now:** a larger change than item 1.1; not tried.
- **Downloading every font:** tests would need the network.
- **A higher limit for the page:** a wrong glyph would pass.

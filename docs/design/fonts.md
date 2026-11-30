# Fonts

Any number of fonts per template, chosen like Google Docs, embedded reliably and compactly.

- **Choosing:** toolbar menu; More fonts browser with search, categories, script filter, live previews; set in named styles (recommended) or on runs; all weights and styles, variable fonts.

| Source | How |
|---|---|
| Built in | Noto for every script plus curated open fonts |
| Google Fonts | ~1,500 open-licensed families, copied into the workspace once; rendering never depends on Google |
| Uploaded | TTF, OTF, WOFF2, embedding permission checked on upload |
| Workspace brand fonts | Offered in every template; used by the AI brand kit |

## Font picker (Google Docs style)

| Part | Behaviour |
|---|---|
| Font menu | Toolbar button showing the current font in its typeface; menu with **More fonts…**, **Recent** (last 4) and **My fonts** (A to Z), names drawn in their own fonts, tick on the current one |
| More fonts dialog | Search; filter by script and category; sort by popularity or A to Z; tick to add to My fonts; My fonts panel with remove; rows show styles ("Regular only", "Bold", "Bold, italic") |
| Size control | − and + around a size box; type 6–96 pt and press Enter |
| Applying | Selection → applies to it; cursor only → applies to the next typed text; stored as `font` and `size` marks |
| Workspace fonts | My fonts is shared by the workspace; brand fonts always listed; uploads appear with Google Fonts |
| Mixed selections | Menu and size box show blank |
| Loading | Previews load only the letters of each name; full font loads and is copied into the workspace on first use |
| Keyboard | Arrows move, Enter applies, Escape closes; dialog fully keyboard-operable |

Prototype: `docs/prototypes/rich-text-editor-prototype.html` (live: https://claude.ai/artifact/VA268dAqSM1j3wQUoTBtJv).

- **In PDFs:** subset per document; automatic per-script fallback to Noto (never empty boxes); missing bold/italic warned, synthetic only if explicitly allowed; embedding-forbidden fonts rejected, preview-only warned, no-subsetting fonts embedded whole; fonts referenced by ID and carried in template bundles; missing font uses style fallback and is listed in the render report.
- **In the browser:** load only fonts in use, visible page first; CJK fonts split by character range; parsed fonts and shaping cached in the worker.
- **Linter:** flags many fonts used outside styles.

```json
"fonts": [
  { "id": "f1", "family": "Inter", "source": "google", "assetId": "ast_inter", "weights": [400, 600], "styles": ["normal"] },
  { "id": "f2", "family": "Acme Brand Serif", "source": "upload", "assetId": "ast_brand", "weights": [400, 700], "styles": ["normal", "italic"] }
],
"styles": {
  "Heading 1": { "font": "f2", "weight": 700, "size": 22 },
  "Body": { "font": "f1", "weight": 400, "size": 10, "fallback": ["Noto Sans Arabic", "Noto Sans Devanagari"] }
}
```

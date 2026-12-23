# Editor

Single screen: page in the middle, add/data/outline on the left, properties on the right. The page is drawn by the engine on canvas; a light DOM layer draws handles, guides and the cursor. Mockup: https://claude.ai/artifact/HCpA54RpLqywQvWWA1mstq

## Document mode

Type on the page; blocks flow onto new pages. Insert data fields as chips (type two opening braces or drag from the Data panel). Tables bound to data show sample rows, with computed columns and totals. Group blocks into stacks, rows (side by side: drag to a block's edge or "Place side by side"), grids and flowing columns. Named styles from a style menu.

## Design mode

Canvas with drag, resize, rotate, snapping to guides, margins and items; multi-select, align, distribute, group, lock, layers, rulers, zoom; "push items below when it grows". Layers are the order of a canvas's items (later on top); a group is a canvas of fixed height standing on a canvas; a locked item cannot be picked, moved or resized on the page (adr/0156).

## Panels and tools

The top bar holds the name, save state, menus (File, Edit, View, Insert, Format, Tools; every item also exists
elsewhere), the Document/Design switch and Publish. Undo, redo and zoom start the format bar's row. The left
panel's tabs are a column of icons with names; the panel beside them can be hidden. The right panel's tabs show
their icon, and the name of the one on show. Colours, radii and shadows are tokens (`packages/ui/src/tokens.css`).

Tools show where and when they are useful: a bar beside the chosen block moves, copies and deletes it; a
light outline shows what a click would choose; text tools rest while a block without text is chosen; rulers
show in design mode, or from View. Pinch or Ctrl+scroll zooms at the pointer, other zooms keep the middle of
the view, and a page too wide for the window opens fitted to it. A block added out of sight is scrolled to.

| Tool | Does |
|---|---|
| Add | Text, table, image, formula, QR, barcode, shape, chart, signature, form field, key-value list, address, component |
| Data | Schema tree, drag fields, sample data sets (also regression test cases), calculations |
| Properties | Content, style, binding and format, validation rules, visibility and conditional formatting, flow settings |
| Pages and sections | Size, orientation, margins, background PDF, headers, footers, underlays, overlays |
| Preview | Switch sample data, overflow warnings, real PDF |
| Publish | Regression diffs, breaking schema warnings, engine version notes, new version (adr/0162) |

## Rich text (Google Docs level)

| Area | Features | Phase |
|---|---|---|
| Text | Font, size, bold, italic, underline, strike, super/subscript, colour, highlight, letter spacing, clear formatting, format painter | 4 |
| Paragraphs | Alignment, line spacing, space before/after, indents (first-line, hanging), direction | 4 |
| Tab stops | Left, centre, right, decimal with leaders, on the ruler | 4 |
| Styles | Normal, Title, Subtitle, Headings 1 to 6, quotes, custom; update style to match | 4 |
| Lists | Bullets, numbers, checklists, multi-level, custom formats, restart/continue | 4 |
| Tables | Insert by grid, resize, add/remove rows and columns, merge/split, padding, borders, backgrounds, alignment, header rows, data binding | 4 |
| Inserts | Images, links, rules, page and section breaks, special characters, emoji, formulas, QR, fields | 4 |
| Structure | Outline, table of contents with page numbers, columns, captions, cross-references, bookmarks | 4 |
| Tools | Undo history, find and replace, word count, zoom, rulers, formatting marks | 4 |
| Shortcuts | Standard keys, Markdown shortcuts (`# `, `- `, `1. `, `**bold**`), `/` command menu | 4 |
| Paste | From Google Docs, Word, web, email keeping structure; plain-text paste | 4 |
| Languages | Every script, RTL paragraphs, language per run | 4 |
| Spelling | Own dictionaries (browser spelling does not work on canvas) | 5 |
| Collaboration | Comments, suggestion mode, real-time co-editing, history | 5 |
| Later | Footnotes, text wrap, drop caps | after launch |

Detailed spec: `docs/specs/rich-text-editor.md` (milestones E0 to E8). Prototype: `docs/prototypes/rich-text-editor-prototype.html` (live: https://claude.ai/artifact/VA268dAqSM1j3wQUoTBtJv).

How: paragraphs of runs; every edit a pure command (undo, collaboration, AI share it); HarfBuzz-shaped and laid out by the PDF engine; input through a hidden text field or EditContext; cursor never inside an Indic cluster, bidi-aware movement, `Intl.Segmenter` boundaries; accessible hidden mirror.

```ts
type ParagraphStyle = {
  align?: 'start' | 'center' | 'end' | 'justify'; lineHeight?: number;
  spaceBefore?: number; spaceAfter?: number;
  indent?: { start?: number; end?: number; firstLine?: number; hanging?: number };
  hyphenate?: boolean;
  tabStops?: { position: number; kind: 'left' | 'center' | 'right' | 'decimal'; leader?: 'none' | 'dot' | 'dash' | 'line' }[];
  direction?: 'ltr' | 'rtl' | 'auto';
  list?: { kind: 'bullet' | 'number' | 'check'; level: number; format?: string; restart?: boolean };
} & FlowOptions;
type Marks = { bold?: boolean; italic?: boolean; underline?: boolean; strike?: boolean;
  script?: 'super' | 'sub'; font?: string; size?: number; color?: string; highlight?: string;
  letterSpacing?: number; link?: string; lang?: string; hyphenate?: boolean };   // link may be '#blockId'
```

## Formula editor

See `math.md`. Prototype: `docs/prototypes/formula-editor-prototype.html`.

## Browser performance

| Moment | Budget (p95, mid-range laptop) |
|---|---|
| Studio usable | < 2 s first visit, < 1 s return |
| First page of a 10-page template | < 500 ms |
| Keystroke to screen | < 16 ms |
| Drag and resize | 60 fps |
| One page re-render | < 50 ms in worker |
| Switch sample data | < 300 ms visible page |
| 10-page PDF in browser | < 1 s |
| Memory, 100 pages | < 300 MB |

Phones roughly double, except typing and dragging.

- **Loading:** code split by feature; WebAssembly streamed, compiled while downloading, cached with hashed names and a service worker; fonts on demand; size budgets in CI; Brotli.
- **Never blocking:** engine in a Web Worker with OffscreenCanvas; send command patches, not documents; transferable buffers; visible page first; cancel stale work; React never draws the canvas; fine-grained store subscriptions.
- **Only necessary work:** per-block layout cache by content/style/data hash; data-path dependency tracking; shaping and measurement caches (LRU); pagination from the changed block, stopping when breaks match; per-block bitmap layers while dragging; only visible pages (±1) keep bitmaps; scaled bitmap while zooming; large sample tables previewed partially with virtual scrolling.
- **Measuring:** stage marks with a developer overlay, real-user monitoring, CI browser benchmarks that fail on regression, a low-end laptop and mid-range Android phone for releases.

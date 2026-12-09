# Pagination, flow, headers, footers and page formats

## Flow

Each block's position depends only on blocks above it, so when a paragraph grows, everything below moves down, onto new pages as needed. The engine lays out at content width, then fragments into pages: content area = page minus margins minus that page's header and footer; blocks that don't fit split at allowed break points or move whole; continuation content repeats; page numbers fill in a second pass. Canvas items don't flow among themselves, but the canvas block flows; an item with `pushDown` moves items below it when it grows.

## Headers and footers

| Option | Behaviour |
|---|---|
| Default | Every page of the section |
| First page | Different or none (letterheads, covers) |
| Even and odd | Different left/right pages, mirrored margins |
| Last page | Different footer: totals, signature, terms |
| None on a page | Hide on a chosen page |
| Per section | Each section has its own set |
| Dynamic height | Measured per page type; content area shrinks; never overlaps |
| Content | Any blocks: logo, fields, tables, QR |
| Running title | Last heading of a level started on or before the page |

Page numbers: formats 1, i, I, a, A; scope document, section or record; start number configurable
(`firstNumber`). Roman numerals from 1 to 3999 and letters as a, …, z, aa, ab; outside, digits. A header or footer
taller with its real numbers than with the placeholders makes the pages break again (adr/0066).

Engine rules (2.3b, adr/0067): on a section's last page `last` wins, then `first`, then `even`, then `default`; `null`
shows nothing. If the final page's content does not fit beside the last header and footer, the section is broken again
so that it does, moving content to a new last page; with no room at all, the last page holds only its header and footer
(trace: `last-page`).
A linked section (`linkToPrevious`, default true) takes each header and footer variant it does not set, `null` included,
from the section before it in the template, shown or not (2.3c, adr/0068).
Underlay and overlay items stand on the pages their `pages` names: `all` (default), `first`, `rest` or `last` page of
the section, or `odd` or `even` pages of the document (2.3d, adr/0069).
A `runningTitle` run shows the text of the last heading of its level (1 to 3) that started in the body on or before
the page, through the whole document; nothing before the first (2.3e, adr/0070).

## Editing headers and footers

Users create custom headers and footers directly on the page, as in Google Docs or Word.

**Entering and leaving**
- Double-click the top or bottom margin area of any page, or use Insert → Header / Footer, or press
  Ctrl+Alt+O then H (header) or F (footer).
- While editing, the body is dimmed, the header or footer area is outlined with a dashed line and labelled
  with the variant being edited ("Header · first page", "Footer · even pages", "Footer · last page").
- Leave with Escape, by double-clicking the body, or with the Close button in the options bar.

**Content**
- The full rich text editor works inside: text styles, fonts, alignment, tab stops (left text, centred title,
  right page number on one line), lists, tables (for example a logo cell next to an address cell), images,
  QR codes, data fields, formulas.
- A header or footer can also hold a small design canvas for freely positioned items (logo, seal, lines).
- Insert menu in the options bar: **Page number** (Page X, Page X of Y, formats 1 / i / I / a / A, scope
  document / section / record, start number), **Running title** (heading level), **Date** (generation date
  and time with format), **Data field**, **Image**.

**Options bar (shown while editing)**

| Option | Behaviour |
|---|---|
| Different first page | Creates an empty first-page variant (with "Copy from default" offered); first page can also have none |
| Different odd and even pages | Creates an even-page variant; odd pages use the default |
| Different last page | Creates a last-page variant shown on whichever page is last after pagination |
| Link to previous section | On by default for sections after the first; unlink to give a section its own set |
| Distance from edge | Header from the top edge, footer from the bottom edge, in the document's units |
| Remove | Removes the header or footer variant being edited |

**Which variant you edit** follows the page you double-clicked: the first page edits the first-page variant
if it exists, even pages the even variant, the last page the last-page variant, otherwise the default.

**Layout rules**
- Height grows with content; the body area shrinks to fit (never overlaps). A header or footer taller than
  40% of the page shows a warning.
- Page numbers, counts, running titles and fields are resolved per page in the preview with sample data,
  exactly as in the PDF.
- In tagged PDFs, headers and footers are marked as pagination artifacts so screen readers do not repeat them
  on every page.
- Watermarks, stamps and page backgrounds are edited separately (Page setup → Background and watermark) and
  stored as underlays and overlays.

**Model and commands**
- Stored in the section's `header` and `footer` (`HeaderFooterSet`: default, first, even, last; `first: null`
  means none) plus `headerDistance` and `footerDistance` in `PageSetup`; links between sections are stored
  as `linkToPrevious: boolean` on each section.
- Pure commands: `enableHeaderVariant`, `removeHeaderVariant`, `setHeaderDistance`, `setLinkToPrevious`,
  and the normal text commands applied inside the variant; all undoable.

**Tests**
- Golden tests for every variant combination across 1, 2, 3 and 10-page documents, and for sections with
  linked and unlinked headers.
- Editor tests: double-click targets the right variant, Escape exits, body stays read-only while editing.

## Tables across pages

| Case | Behaviour | Setting |
|---|---|---|
| Longer than page | Splits between rows | always |
| Header rows | Repeat on every part | `headerRows` (default 1), `repeatHeaderRows` (default on) |
| Footer row | Last page or every part | `footer` |
| Running subtotals | Carried forward / brought forward | `carryForward` |
| Continuation notes | "Continued on/from…" rows | `continuationRows` |
| Row taller than space left | Moves whole if it fits next page, else splits between lines | `allowRowSplit` |
| Row taller than a page | Splits between lines; images scaled with a warning | always |
| Minimum rows | Never fewer than N rows at bottom or top | `minRowsTop`, `minRowsBottom` (default 2) |
| Groups | Group heading stays with first row; subtotal with last | `groups` |
| Row spans | Kept together when possible, else split and continued | always |
| Nested tables | Split by their own rules inside the cell | always |
| Empty data | Empty row or hide | `whenEmpty` |
| Dynamic columns | Columns from data, capped; shrink, repeat key column, or warn | `columnsFrom` |

## Other blocks

| Case | Behaviour | Setting |
|---|---|---|
| Paragraph at page end | Splits between lines | always |
| Lonely lines | Orphans and widows | `orphans`, `widows` (default 2) |
| Heading at bottom | Moves with next paragraph | `keepWithNext` (default on for headings) |
| Must not split | Moves whole | `keepTogether` |
| Keep-together taller than page | Splits with a warning | always |
| Forced break | New page, odd or even page | `breakBefore`, `breakAfter` |
| Lists | Split between items; numbering continues | always |
| Images | Never split; move or scale | `fit` |
| Formulas | Never split; display formulas keep with intro paragraph | always |
| Repeated sections | Items kept together or each on a new page | on `repeat` |
| Stacks | Split between children | always |
| Rows and grids | Move whole unless split allowed | `allowSplit` |
| Flowing columns | Column to column, then next page; a part that ends the flow is balanced; `column` breaks end a column (adr/0076) | `columns` |

## Conditional page breaks

Start a new page only when too little space is left, so signatures, chapters and totals never begin at the very bottom of a page.

| Form | Behaviour |
|---|---|
| Block | `{ t: 'pageBreak', ifLessThan: 113 }`: breaks only if less than 113 pt (40 mm) remains |
| Setting on any block | `breakBeforeIfLessThan: 113`: moves the block to the next page if less space remains |
| Measured by content | `breakBeforeIfLessThan: 'content'`: moves unless the block (up to a page) fits |
| Odd and even pages | Combines with `breakBefore: 'oddPage' \| 'evenPage'` |
| Editor | Dashed divider "Page break if less than 40 mm left"; Ctrl+Shift+Enter inserts one |
| HTML | `data-pdf-break-if-less-than="40mm"` maps to the same setting |

Rules: space measured after header and footer are reserved; never creates an empty page at the top of a page; decision recorded in the pagination trace; golden tests just above, at and just below the threshold.

Engine rules (2.2c, adr/0063): `breakBefore` and `breakAfter` take `page`, `oddPage` and `evenPage` (`column` works only inside `columns`, adr/0076); the only blank page is one a break to an odd or even page asks for, and the trace says `blank-page`. A `pageBreak` block has no height and is not placed: the next block carries out its request, so one at the end of a section makes no page. A section with nothing to show makes no page unless the document would have none.

## Anchored content

| Case | Setting |
|---|---|
| Watermarks, stamps, artwork fixed to pages per page type | section `underlay`, `overlay` |
| Different first-page background (letterhead) | `background.perPage` |
| Totals or signature at bottom of last page (new page if no room) | `anchor: 'bottomOfLastPage'` |
| Block at bottom of every page | footer or `anchor: 'bottomOfPage'` |

Engine rules (2.2d, adr/0064): `bottomOfPage` stands on the last lines of its page and the rest flows above it; `bottomOfLastPage` boxes wait and stand together at the foot of the last page, on a new page if there is no room. A roll (`continuous`, or Receipt58/80) is as long as its content, up to 14,400 pt, and has no orientation.

## Fitting and safety

Fit to pages (spacing, then font size, to minimums); page counts reserved at widest digits, last page re-laid out at most once; no blank pages from trailing breaks or empty sections; page and pass limits (fail clearly, unbilled); render report lists ignored keeps, scaled images, shrunk text, overflow. Golden tests for every case at, just before and just after a page boundary.

```ts
type HeaderFooterSet = { default?: Block[]; first?: Block[] | null; even?: Block[]; last?: Block[] };
type FlowOptions = {
  keepTogether?: boolean; keepWithNext?: boolean;
  breakBefore?: 'page' | 'oddPage' | 'evenPage' | 'column'; breakAfter?: 'page' | 'oddPage' | 'evenPage' | 'column';
  orphans?: number; widows?: number; allowSplit?: boolean;
  anchor?: 'flow' | 'bottomOfPage' | 'bottomOfLastPage';
  breakBeforeIfLessThan?: number | 'content';     // conditional page break, in points
};
type TableFlow = {
  footer?: 'lastPage' | 'everyPage' | 'none';                     // default lastPage
  carryForward?: string; continuationRows?: { top?: Run[]; bottom?: Run[] };
  allowRowSplit?: boolean;                                        // default true
  minRowsTop?: number; minRowsBottom?: number;                    // default 2
  whenEmpty?: 'row' | 'hide';                                     // default row
};
```

## Page formats

Per section, so documents can mix sizes and orientations.

| Family | Sizes |
|---|---|
| ISO A | A0 to A10 (A4 210 × 297 mm, A3 297 × 420 mm) |
| ISO B and C | B0 to B10; C4, C5, C6, DL envelopes |
| North American | Letter, Legal, Tabloid/Ledger, Executive, Statement |
| Other | JIS B4, B5; photo sizes; index cards |
| Labels and cards | Shipping labels, business cards, badges, tickets, label sheets |
| Receipts | 58 and 80 mm rolls with continuous height |
| Custom | Any size in mm, cm, in or pt |

Orientation per section; default Letter for US and other Letter countries, A4 elsewhere; changing size reflows document content, and canvases offer scale or keep positions.

## Margins

Presets (Normal, Narrow, Moderate, Wide, None); each side custom; header and footer distance; first-page margins; mirrored; gutter; bleed and crop marks later. Shown as guides, draggable on rulers; background may extend under margins; impossible setups rejected.

Engine rules (2.1b): a gutter is added to the margin on its edge, on the first page too. `mirrored` swaps left and right on even pages of the document (a section that starts on an even page starts swapped), so a left gutter sits at the inner edge; a `top` gutter does not flip. `firstPageMargins` is merged over `margins` and may move content sideways but not narrow it (left + right must add up to the same), because a section is laid out at one width; a different width waits for 2.2.

## Page setup in the editor

Prototype: `docs/prototypes/rich-text-editor-prototype.html`.

- **Page setup dialog** (toolbar, like Google Docs File → Page setup): paper size (A3, A4, A5, B5, Letter,
  Legal, Tabloid, Executive and the full list above) or Custom width and height; Portrait or Landscape
  (switching rotates margins too); margin presets Normal 25.4 mm, Narrow 12.7 mm, Moderate, Wide, or custom
  top, bottom, left, right; units mm or inches; live preview of page and content area.
- **Validation:** sides at least 51 mm and within PDF limits; margins leaving under 25 mm of content are refused
  with a clear message and Apply disabled.
- **Rulers:** horizontal ruler numbered from the left margin (cm or inches) with draggable left and right margin
  markers, also moved by arrow keys (Shift for larger steps); vertical ruler for top and bottom margins likewise.
- **Live reflow:** text, lists and tables reflow at once; page count and "Page X of Y" update; the content area
  shows as a faint dashed outline while editing (never printed).
- **Table refit:** columns scale to the new content width but never below the widest unbreakable word in each
  column (amounts never split); wider text columns give up space first.
- **Undo:** each setup change or margin drag is one undoable step.
- **Exact sizes** in points (A4 595.28 × 841.89), shown as 210 × 297 mm or 8.27 × 11.69 in.

```ts
type PageSetup = {
  size: PagePreset | { width: number; height: number };
  orientation: 'portrait' | 'landscape';
  continuous?: boolean;
  margins: { top: number; right: number; bottom: number; left: number };
  firstPageMargins?: Partial<Box>; mirrored?: boolean; gutter?: { size: number; edge: 'left' | 'top' };
  headerDistance: number; footerDistance: number;
  background?: { color?: string; image?: ImageSource; pdf?: PdfPageRef; perPage?: 'all' | 'first' | 'rest' };
  bleed?: number; cropMarks?: boolean;
};
```

# Core contracts

The interfaces every other part of Pageloom builds on. They are defined in code in Phase 0 (items 0.10 and
0.11) and proven by an end-to-end slice before any plugin is built. Changing one later needs an ADR.

```
Template JSON + Data JSON
  → validate (template, data, expressions, resources)
  → resolve (bindings, expressions, repeat/if, styles, components)
  → measure and lay out (text subsystem + Taffy) → LayoutTree
  → paginate (fragments, headers/footers, numbering) → Page[]
  → draw → DisplayList (per page)
  → PDF writer | canvas preview | SVG (later) | test snapshots
```

## 1. Package boundaries

| Package | Depends on | Must never depend on |
|---|---|---|
| `@pageloom/core` | nothing internal | anything below |
| `@pageloom/display-list` | nothing internal | engine, pdf, React |
| `@pageloom/pdf` | `display-list` | `engine` (never recalculates layout) |
| `@pageloom/engine` | `core`, `display-list`, `pdf` | `plugins` implementations, React, DOM |
| `@pageloom/plugins` | `core`, `display-list`, `engine` (plugin API types) | React (except `panel.tsx`) |
| `@pageloom/html` | `core`, `engine` | React, DOM |
| `@pageloom/print` | `core`, `display-list`, `pdf`, `engine`, `html`, `plugins` (adr/0091); `print-fonts-noto` from `src/server.ts` and `src/cli.ts` only (adr/0098) | React, DOM; `node:*`/`bun:*` outside its server files (`src/cli.ts`, `src/server.ts`, `src/default-printer.ts`, `src/pool.ts`, `src/worker.ts`, `src/http.ts`; adr/0110, adr/0111) |
| `@pageloom/print-fonts-noto` | none (adr/0097) | React, DOM; `node:*`/`bun:*` outside `src/server.ts` |
| `@pageloom/print-images` | none (adr/0108) | React, DOM; `node:*`/`bun:*` outside `src/server.ts` |
| `@pageloom/print-preview` | `display-list`, `engine`, `pdf`, `print` (adr/0112) | React; `node:*`/`bun:*`. Browser only: DOM and canvas |
| `@pageloom/designer` | `core`, `engine`, `plugins`, `display-list`, `ui` | `db` |
| `@pageloom/templates` | `core` (adr/0165) | everything else internal, React, DOM; `node:*`/`bun:*` |
| `@pageloom/net` | none (adr/0140); server only: the SSRF-safe fetcher | every internal package, React, DOM |
| `@pageloom/docx` | `core`, `engine`, `plugins` (adr/0217): Word export from resolved blocks | React, DOM; `node:*`/`bun:*` |
| `@pageloom/pricing` | none (adr/0211): the price list and plan limits | every internal package, React, DOM; `node:*`/`bun:*` |

The engine knows plugins only through the registry it is given at start-up; it never imports them.

## 2. Layout tree

```ts
// @pageloom/engine: the result of measuring and laying out, before pagination
interface LayoutBox<C = unknown> {
  id: string;                  // block id, or block id + suffix for generated boxes (rows, list items)
  kind: 'block' | 'line' | 'row' | 'cell' | 'inline' | 'atomic';
  type: string;                // block type that made it: selects the plugin that splits and draws it
  content?: C;                 // prepared by layout, read by draw; plain data only
  x: number; y: number;        // points, from the parent box's top-left (padding included)
  width: number; height: number;
  baseline?: number;           // for lines and atomic inline boxes
  children: LayoutBox[];
  opacity?: number;            // below 1: the box and its content are drawn faded, each part on its own (adr/0090)
  lines?: LineBox[];           // text content; a line's `map` leads each glyph back to the box's text (adr/0057)
  breaks: BreakOpportunity[];  // where this box may be split
  breakFoot?: number;          // room for rows the box adds under a break it is divided at (adr/0074)
  repeat?: LayoutBox[];        // rows shown again on later parts, such as table headers
  keep: KeepRules;             // the block's flow options, minRowsTop, minRowsBottom
  source: { blockId: string; path: string };   // for inspection and hit testing
}
// A box made for no block of its own may name its structure element: `tag?: { role; scope? }` (adr/0050)
interface LineBox {
  y: number; height: number; baseline: number; runs: GlyphRun[]; start: number; end: number;
  links?: { rect: Rect; target: LinkTarget }[];   // relative, like glyph positions
  images?: { assetId: string; x: number; y: number; width: number; height: number }[];   // pictures in the line (adr/0047)
  leaders?: { x: number; y: number; length: number; stroke: Stroke }[];   // tab leaders (adr/0023)
  decorations?: { x: number; y: number; length: number; stroke: Stroke }[];   // underline, strike (adr/0030)
  shapes?: { path: PathData; fill: Paint }[];   // colour glyph layers, drawn after the runs (adr/0124)
}
// GlyphRun is defined in @pageloom/display-list
interface GlyphRun {
  fontId: string; size: number; color: Paint;
  text: string;                // the characters drawn, in reading order
  glyphs: Uint16Array;         // glyph ids, in drawing order
  x: Float32Array; y: Float32Array;   // positions, struct-of-arrays
  clusters: Uint32Array;       // UTF-16 offset into text per glyph (selection, ToUnicode)
  direction: 'ltr' | 'rtl'; script: string; lang?: string;
}
```

A box placed on a page (in a fragment, header, footer, underlay or overlay) is positioned from the page's
top-left corner. The engine makes boxes of type `@group` to hold others, such as a header of several blocks;
they paint nothing.

Glyph positions in a layout tree are relative: x from the left of the box that holds the line, y from the top
of the line. In a display list they are in the current user space (section 4). A cluster's text runs from its offset to
the next larger offset in the run, or to the end of the text. In a run with glyphs, one has offset 0, and no
offset is inside a surrogate pair; a run may have no glyphs, such as one of invisible characters only. Gradient points of a run in a layout tree are measured like its glyph positions.

## 3. Fragment contract (pagination)

```ts
interface BreakOpportunity {
  at: number;                  // y offset within the box where a break may happen
  cost: number;                // 0 = ideal (between paragraphs), higher = worse (inside a table row)
  kind: 'between-children' | 'between-lines' | 'between-rows' | 'inside-row';
}
interface Fragment {
  box: LayoutBox;              // the part placed on this page
  continues: boolean;          // more of the block follows on the next page
  repeat?: LayoutBox[];        // content repeated at the top of the next fragment (table header rows)
}
interface Paginator {
  paginate(tree: LayoutBox[], section: SectionSetup, ctx: PaginateContext): Page[];
}
interface PaginateContext {
  firstPage: number;
  record(decision: BreakDecision): void;                               // the pagination trace
  split(box: LayoutBox, at: BreakOpportunity): [LayoutBox, LayoutBox]; // by the box's plugin
  notes?: { ids: ReadonlySet<string>; rule?: string };                 // footnote boxes and their rule (adr/0128)
}
type PageNumbers = Record<'document' | 'section' | 'record', { number: number; count: number }>;
interface RunningBox { height: number; layout(numbers: PageNumbers): LayoutBox; }
// SectionSetup holds header and footer variants (default, first, even, last), underlay and overlay
// as RunningBox
interface Page {
  index: number; size: Size; content: Fragment[];
  header?: LayoutBox; footer?: LayoutBox; underlay: LayoutBox[]; overlay: LayoutBox[];
  numbering: { number: number; label: string; scope: 'document' | 'section' | 'record' };
}
```

Plugins report boxes, break opportunities and keep rules; **only the paginator decides** where pages break.
Every decision is recorded in the pagination trace.

Headers, footers, underlays and overlays declare a height before pagination, so breaking pages does not depend on
page numbers. They are laid out for each page once the pages are counted, and a box of another height is
rejected. Page numbers in body text (cross-references, contents lists) are found by breaking the pages again
until each one shows the page its target stands on (adr/0079).

A box's `repeat` rows are positioned from its top-left corner. `fragment` leaves them out of the children of
later parts and keeps the list on them; the paginator copies them to `Fragment.repeat`, leaves room for them and
does not count them towards minimum rows. The paginator fills `Page.content`; after all sections' pages are
counted, the engine sets headers (at the header distance), footers (ending at the footer distance), both at the
left margin, and underlays and overlays where their boxes say.

`even` headers and footers are for pages with an even number in the document; `first` is for the section's first
page. If a box fits no page as the current one is, but the section's next page has more room and holds it, the
paginator moves it there, which can leave a page without body content.

## 4. Display list

```ts
// @pageloom/display-list: renderer-neutral, serializable, binary-encodable
type DisplayCommand =
  | { op: 'save' } | { op: 'restore' }
  | { op: 'transform'; m: [number, number, number, number, number, number] }
  | { op: 'clip'; path: PathData }
  | { op: 'opacity'; value: number }
  | { op: 'beginGroup'; softMask?: PathData | 'luminosity' } | { op: 'endGroup' }
  | { op: 'text'; run: GlyphRun }
  | { op: 'path'; path: PathData; fill?: Paint; stroke?: Stroke }
  | { op: 'image'; assetId: string; x: number; y: number; width: number; height: number; mask?: string }
  | { op: 'pdfPage'; id: string; x: number; y: number; width: number; height: number } // a page of an uploaded PDF (adr/0054)
  | { op: 'link'; rect: Rect; target: { url: string } | { blockId: string } }
  | { op: 'beginTag'; role: StructureRole; alt?: string; lang?: string } | { op: 'endTag' }
  | { op: 'anchor'; blockId: string; x: number; y: number }; // destinations for links and bookmarks
interface DisplayList { pageSize: Size; print?: { bleed: number; marks: 'none' | 'crop' }; commands: DisplayCommand[]; resources: { fonts: string[]; images: string[]; pdfPages?: string[] } }
```

Rules: positions in points, top-left origin (the PDF writer converts); no layout information beyond final
positions; deterministic order; a compact binary encoding for transfer between worker and main thread.

Every position, path, glyph and gradient point is in the current user space. It starts at the page's top-left
with y downwards, and `transform` applies a matrix before those already in force, until the matching `restore`.

Paints are resolved values: colours are sRGB components from 0 to 1.

```ts
type Paint =
  | { kind: 'solid'; color: Color; opacity?: number }
  | { kind: 'linear'; from: Point; to: Point; stops: ColorStop[] }
  | { kind: 'radial'; center: Point; radius: number; stops: ColorStop[] };
```

The glyphs of a cluster are next to each other in a run. Pattern fills are not in format version 5 (the current one; `pdfPage` came with 3, `print` with 4: bleed and crop marks, adr/0129; CMYK colours with 5, adr/0130). A `Color` is `[r, g, b]` or `[c, m, y, k]`. The binary form starts with a magic number and a version; adding or
reordering commands or fields raises the version. The decoder rejects anything that is not a whole list with
values in range. Neither direction checks that saves, groups and tags are balanced.

## 5. Plugin lifecycle

```ts
// B is the block as stored (built-in blocks keep their properties beside `t`); C is what boxes are drawn from
interface BlockPlugin<B extends StoredBlock, C = unknown> {
  apiVersion: 1; type: string; version: number;
  holdsChildren?: true | 'items' | 'cells'; // `children` are blocks, items with a `block`, or the blocks of `rows` cells; resolved by the engine (adr/0040, 0044, 0072)
  schema: TSchema; defaults: Omit<B, keyof BlockBase | 't'>; migrate?(block: unknown, from: number): B;
  validate(block: B, ctx: ValidationContext): ValidationIssue[];         // config and data checks
  dataPaths(block: B): string[];
  resources?(block: B, data: JsonValue, values: ValueReader): ResourceRequest[]; // loaded before measuring starts
  measure(block: B, ctx: MeasureContext, c: Constraints): { min: number; max: number; height?: number };
  layout(block: B, ctx: LayoutContext, width: number): LayoutBox<C>;     // boxes, breaks, keep rules
  fragment?(box: LayoutBox<C>, at: BreakOpportunity, ctx: LayoutContext): [LayoutBox<C>, LayoutBox<C>];
  draw(box: LayoutBox<C>, ctx: DrawContext): void;                       // emits DisplayCommands only
  tags(block: B): StructureRole;
  decorative?: true;     // draw paints background and border: an artifact, not content (adr/0049)
  alt?(block: B): string | undefined;   // the description a screen reader reads for a Figure (adr/0051)
  lint?(block: B, doc: TemplateDocument): LintIssue[];
  fromHtml?(element: HtmlElement, ctx: HtmlContext): B | null;
}
// What a block shows: the data and computed values, formatted if asked (adr/0037). ValidationContext has it too.
interface ValueReader { text(path: string, format?: Format): string; list(path: string): readonly unknown[];
  number(path: string): Decimal | null; /* exact (adr/0074) */ condition(source: string, path: string): boolean;
  eachItem(path: string): readonly ValueReader[]; /* adr/0071 */ }
interface MeasureContext {
  switches: Readonly<Record<string, string | number | boolean>>;  // of the compatibility profile in use (adr/0056)
  data: JsonValue; values: ValueReader; style: ResolvedStyle;
  resolveStyle(style: string | Style, base?: ResolvedStyle): ResolvedStyle;
  text: TextService;                                                     // measures and lays out runs
  resources: PreparedResources;                                          // synchronous, already loaded
  measureChildren(blocks: readonly Block[], c: Constraints): Measurement;
}
interface LayoutContext extends MeasureContext {
  layoutChildren(blocks: readonly Block[], width: number, frameHeight?: number): LayoutBox[];
  split(box: LayoutBox, at: BreakOpportunity): [LayoutBox, LayoutBox]; // a child's box, through its own plugin (adr/0073)
  frameHeight?: number; // of the canvas, underlay or overlay frame the block stands in (adr/0044)
  pageRoom?: number; // height for content on a page of the section; absent in headers and footers (adr/0044)
}
type ResourceRequest =
  | { kind: 'image'; source: ImageSource } | { kind: 'pdfPage'; ref: PdfPageRef }
  | { kind: 'text'; text: string; style?: string | Style }               // every string it will set
  | { kind: 'symbol'; value: string }                                   // every value it will encode (adr/0045)
  | { kind: 'math' };                                                   // a formula: loads the math font (adr/0117)
```

`PreparedResources.math()` gives the math font after a `math` request. A text run may carry a `formula` (LaTeX
and mode) in place of its one character `\uFFFC`; the text service lays it out on the baseline (adr/0117).

Before calling a plugin, the engine replaces `field`, `pageNumber`, `pageCount`, `now` and `break` runs with text runs (page
numbers anew for each page of running content, with provisional numbers when finding its height). A custom
block's own properties therefore cannot show page numbers. A plugin requests, as `text` resources, every string
it will set, including text from data and formatted values, so that fonts for all of it are loaded. It also
requests each paragraph style it sets text with, even without text of its own, since that style's first font
counts for every line (adr/0020).

The text service applies a style's alignment, justification, line height, letter spacing, indents and the space
before and after a paragraph; all of that space is inside the box the plugin makes (adr/0021). Tab characters
take the text to the style's tab stops, measured from the start of that box (adr/0022). A line box carries a
tab's leader as horizontal strokes in `leaders`, which are drawn with the line and are not text (adr/0023).

The engine validates blocks held inside other blocks and requests their resources, and copies each block's flow
options into its box's keep rules. Text that cannot be set, including a word wider than its space, is an error.

`draw` paints a box's own backgrounds, shapes and images; the engine then draws its text lines, then its child
boxes. `schema` is a TypeBox schema. Plugins never load fonts or shape text. `HtmlElement` and `HtmlContext` are
small shapes the engine declares itself, because it cannot depend on `html`.

## 6. Resource provider

```ts
interface ResourceProvider {
  font(ref: FontRef, face: { weight: number; style: 'normal' | 'italic' }): Promise<FontData>;   // cached by hash
  fallbackFonts(script: string, face: { weight: number; style: 'normal' | 'italic' }, lang?: string): Promise<FontData[]>;
  image(ref: ImageSource): Promise<PreparedImage>;   // already cleaned and normalized; assets only so far (adr/0046)
  pdfPage(ref: PdfPageRef): Promise<PdfPageData>;
  hash(): string;                                // identifies the exact resource set (determinism, repro bundles)
}
```

The engine asks `font` for a style's font and each of its `fallback` families, giving a family the template
does not list as a built-in reference. It asks `fallbackFonts` for the script of each letter, with the style's
language, and for shared characters no loaded font has, for the scripts that use them and then `Zsym` (symbols)
and `Zsye` (emoji). The order returned is the order of preference for that script. A line's height and
baseline come from the paragraph's first font and the fonts the paragraph is set in, at the largest size on that
line (adr/0020). A ligature, or a letter with its marks, takes the style of its first visible character; a
ligature is shaped apart where underline or strike changes before a cased letter (adr/0030).

A provider gives the nearest face of a family it has, marking it with `FontData.substitute`, and rejects with
`resource.font_missing` (as `error.code`) only for a family it lacks. The engine replaces a missing style font with the style's
fallback families, fails if none is there, and lists both cases in the laid-out document's `warnings`. No bold
or italic is synthesized.

A font whose `fsType` flags forbid embedding its outlines fails the render (`resource.font_forbidden`). One for
preview and print only, or one that may not be subset (embedded whole), is listed in the warnings. A file whose
flags cannot be read, such as a collection, fails with `resource.font_invalid`.

A provider may give a file's SHA-256 (64 lowercase hex characters) as `FontData.sha256`, and is trusted for it.
Font bytes are not changed once handed over. A host may pass the engine a `FontCache`, which keeps parsed fonts
between documents, known by their length and that hash.

Implementations: browser (workspace assets over HTTP, cached), Bun worker (object storage and local cache),
self-hosted (local disk or the customer's storage), partner apps (provided by the host). The engine never
fetches anything itself.

## 7. Validation stages and error catalog

| Stage | Checks | When |
|---|---|---|
| Template | Schema, supported block types and versions, `requires`, linter errors | Save, publish, every request |
| Data | Payload against the data schema and rules | Every request (free) |
| Expressions | Syntax, types, safe evaluation | Publish and every request |
| Resources | Fonts, images and background PDFs available and allowed | Every request (free) |
| Render (optional) | Layout-only dry run: measures and paginates, writes no PDF; returns page count and warnings | `POST …/validate?layout=true` |

```ts
interface PageloomError { code: string; message: string; path?: string; stage: ValidationStage; details?: Record<string, unknown> }
```

Codes are stable, namespaced and documented in one catalog (`packages/core/src/errors/catalog.ts`), for
example `data.required`, `data.pattern`, `expr.syntax`, `resource.font_missing`, `image.not_found`,
`render.page_limit`, `html.unsupported`. API, SDK and studio use the same codes; messages may change, codes never.

## 8. Determinism

Same template version, data, resource hash, options and engine version → byte-identical display lists and
PDFs in the browser and in Bun. No clock, randomness or unordered iteration in core, engine, display-list,
pdf or plugins; generation time, serial numbers and IDs are passed in.

Dates and numbers formatted with `Intl` are the exception (adr/0028): they are promised identical only on the same
pinned runtime, and a browser may word them differently from the server.

## 9. The Phase 0 proof

A two-page document with a heading, a mixed English, Hindi and Arabic paragraph, a table bound to data with
a repeated header row on page 2, and a footer with "Page X of Y", rendered through every contract above,
byte-identical in Bun and the browser, and visually identical between canvas and PDF.

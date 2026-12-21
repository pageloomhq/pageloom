# Template model v2

A template is a tree: sections hold page setup and a body of blocks; blocks hold blocks or styled text runs. All lengths are PDF points (1 pt = 1/72 in).

```ts
// packages/core/src/model/types.ts
export type TemplateDocument = {
  formatVersion: 2;
  sections: Section[];
  styles: Record<string, Style>;            // named styles: "Heading 1", "Body"
  components: Record<string, Block[]>;      // reusable blocks
  fonts: FontRef[];                         // see fonts.md
  computed: Record<string, string>;         // named calculations: grandTotal = subtotal + tax - discount
  dataSchema: DataSchema;                   // see data.md
  sampleData: Record<string, unknown>;
  sampleSets?: { id: string; name: string; data: Record<string, unknown> }[];   // named sets, also test cases (adr/0157)
};

export type Section = {
  id: string;
  page: PageSetup;                          // see pagination.md
  header?: HeaderFooterSet; footer?: HeaderFooterSet;   // default, first, even, last (null: none; last wins)
  underlay?: PageItem[];                    // fixed to the page behind content
  overlay?: PageItem[];                     // fixed to the page on top: watermarks, stamps
  body: Block[];
  orderBinding?: string;                    // data decides order and visibility of named blocks
  linkToPrevious?: boolean;                 // header/footer inherited from the previous section (default true)
  fitToPages?: number;
  when?: string;                            // include the section only when true
  forEach?: string;                         // one copy per record (merged documents)
  numbering?: 'document' | 'section' | 'record';
  firstNumber?: number;                     // number of the first page in section or record numbering (default 1)
};

export type Block = { id: string; name?: string; style?: string } & BlockCommon & (
  | { t: 'paragraph' | 'heading'; level?: 1 | 2 | 3 | 4 | 5 | 6; runs: Run[];
      paragraph?: ParagraphFormat }                          // direct formatting over the named style
  | { t: 'list'; ordered: boolean; items: Block[][]; binding?: string }
  | { t: 'table' } & TableBlock                              // see tables-lists.md
  | { t: 'stack' | 'row' | 'grid'; children: Block[]; gap: number; align?: Align; padding?: Box;
      background?: Fill; border?: Border; columns?: number;
      widths?: Width[] }                                    // columns of a row or grid (adr/0041)
  | { t: 'columns'; count: number; widths?: number[]; gap: number; children: Block[] }   // flows across pages
  | { t: 'canvas'; height: number | 'page'; children: CanvasItem[] }                     // design mode
  | { t: 'image'; source: ImageSource; fit: Fit; alt?: string }
  | { t: 'formula'; mode: 'math' | 'chem'; latex: string; display: 'block'; numbered?: boolean }
  | { t: 'qr' | 'barcode'; value: Value; symbology?: string }      // incl. Data Matrix, PDF417, Aztec (adr/0045)
  | { t: 'shape'; kind: 'line' | 'rect' | 'ellipse' | 'path'; d?: string; stroke?: Stroke; fill?: Paint }   // Paint, Stroke: extensions.md
  | { t: 'signature' | 'formField'; kind?: string; field: string }
  | { t: 'chart'; kind: 'bar' | 'line' | 'pie'; binding: string; props: ChartProps }
  | { t: 'keyValue'; layout: 'columns' | 'inline'; labelWidth?: number; binding?: string;
      items?: { label: Run[]; value: Run[] }[] }
  | { t: 'address'; binding: string; country?: string; lines: 'auto' | number }
  | { t: 'repeat'; binding: string; where?: string; sortBy?: string; groupBy?: string; children: Block[] }
  | { t: 'if'; when: string; children: Block[]; else?: Block[] }
  | { t: 'component'; ref: string }
  | { t: 'toc'; levels: number[] }
  | { t: 'pageBreak'; ifLessThan?: number }                      // conditional when ifLessThan is set (points)
  | { t: 'horizontalRule' | 'sectionBreak' }
);

type BlockCommon = {
  styleWhen?: { when: string; style: Partial<Style> }[];          // conditional formatting
  caption?: { kind: 'figure' | 'table' | 'equation'; position: 'above' | 'below'; runs: Run[]; numbered: boolean };  // a numbered paragraph the engine adds (adr/0078)
  bookmark?: boolean | string;                                     // PDF outline entry (adr/0080)
  effects?: Effect[];                                              // see extensions.md (rendered later, with policy)
} & FlowOptions;                                                   // see pagination.md

export type CanvasItem = { frame: { x: number; y: number; w: number; h: number; rotation: number };
  block: Block; pushDown?: boolean; locked?: boolean };              // locked: studio only (adr/0156)
export type PageItem = CanvasItem & { pages?: 'all' | 'first' | 'rest' | 'odd' | 'even' | 'last' };   // section's pages; odd/even of the document

export type Run =
  | { r: 'text'; text: string; marks?: Marks }
  | { r: 'field'; path: string; format?: Format; marks?: Marks }     // data chip
  | { r: 'formula'; mode: 'math' | 'chem'; latex: string }
  | { r: 'pageNumber' | 'pageCount'; format?: '1' | 'i' | 'I' | 'a' | 'A'; scope?: 'document' | 'section' | 'record' }
  | { r: 'runningTitle'; level: 1 | 2 | 3 }
  | { r: 'ref'; target: string; show: 'number' | 'title' | 'page' }  // cross-reference
  | { r: 'footnote'; runs: Run[] }                                  // note at the page foot (adr/0128)
// Colours are `#rrggbb` or `cmyk(c m y k)` with parts from 0 to 1 (adr/0130).
  | { r: 'now'; format: Format; timeZone?: string }                 // generation time (passed in, never the clock)
  | { r: 'image'; source: ImageSource; height: number }
  | { r: 'ruby'; base: string; text: string; marks?: Marks }   // adr/0226
  | { r: 'break' };
```

The stored shape, with every optional property, is `packages/core/src/model/types` (ADR 0006); the published
JSON Schema is `packages/core/schema/template-v2.schema.json`.

Paragraph styles and marks: see `editor.md` (`ParagraphFormat` is `ParagraphStyle` without the flow options). Page setup, header/footer sets, flow options and table flow: see `pagination.md`.

## Modes in the model

- Document mode: a section body of paragraphs, headings, lists, tables, stacks, columns.
- Design mode: a body of one `canvas` with `height: 'page'`.
- Mixed: a `canvas` header area followed by flowing blocks.
- Side by side: `row` (widths fixed, %, or fill; height = tallest side; moves whole at page breaks unless split is allowed). Text flowing column to column: `columns`.
- Labels and badges in bulk: `repeat` inside a `grid`.

## Rules

- Stable short IDs on every section and block; never array positions.
- Named styles applied by name; components by reference.
- Plugins own block props; unknown namespaced blocks (`x-acme/rating`) render a placeholder and warning.
- `formatVersion` with tested forward migrations; pdfme converts to sections whose body is a `canvas` per page.
- Editor commands (`insertBlock`, `updateBlock`, `moveBlock`, `removeBlock`, `wrapInStack`, `setRunMarks`, `insertField`, `updatePageSetup`; text editing: `insertText`, `deleteText`, `splitBlock`, `joinBlocks`, `insertBreak`; formatting: `toggleMark`, `clearFormatting`, `setParagraphFormat`, `setTextStyle`, `updateStyleToMatch`, `addFont`; lists and inline objects: `toggleList`, `indentList`, `insertInline`, `replaceInline`; tables: `insertTableRow`, `insertTableColumn`, `deleteTableRow`, `deleteTableColumn`, `mergeTableCells`, `splitTableCell`, `clearTableCells`, `setTableColumnWidths`; components (adr/0163): `createComponent`, `renameComponent`, `detachComponent`, `deleteComponent`) are pure functions in `packages/core`, shared by editors, undo and AI.
- Dynamic columns capped (about 60); wide tables shrink, repeat a key column, or warn.
- Cross-references and page references are filled in the second pagination pass (adr/0079).
- Address formats come from a country data pack.

## Planned extensions (not in v1 of the build)

Attachments for e-invoices (Phase 5, with PDF/A-3), data graphics (progress, sparkline, rating, KPI), print-only/screen-only layers, line numbering, code blocks (Phase 5); redaction of marked text (built, adr/0216), ruby annotations (built, adr/0226), vertical text (canvas frames, built, adr/0227), linked text frames (`flowInto`, built, adr/0225), footnotes, drop caps (built, adr/0218), text wrap beside pictures in the flow and around canvas frames (built, adr/0219, adr/0220) (after launch).

## Template JSON quality

| Rule | Meaning |
|---|---|
| One published schema | TypeBox types generate a JSON Schema with a stable ID; every save, load, import and API call validates |
| Strict | No unknown properties except an `x-` namespace and a free-form `meta` |
| Versioned | `formatVersion`, forward migrations tested with a stored example of every past version |
| Canonical form | Fixed key order, defaults omitted, lengths rounded to 0.01 pt, adjacent identical runs merged |
| Small | Styles and components instead of copies; assets by ID, never base64; sample data size-limited |
| Readable | Named blocks, styles by name, pretty-printed for Git |
| Clear values | Points, hex sRGB colours, ISO 8601 dates, enums |
| Separate concerns | Template, data, assets and fonts separate |
| Safe | No executable content; depth 64, 50,000 blocks, string length limits |
| Hash | Content hash for caching, determinism and change detection |

**Linter** (editor, publish, API, CI): unique IDs and resolvable references, no component cycles, links only to
`#blockId`, `https:`, `http:`, `mailto:` or `tel:`; bindings exist with compatible types, expressions parse; nothing off-page, keep-together taller than a page flagged; alt text, heading order, contrast; oversized images, too many fonts, deep nesting. Errors block publish; warnings show. The design-check rules (`docs/specs/design-check.md`) are part of the linter.

**Round trips:** `load(save(t))` equals `t`; saving twice is identical; migrations produce valid documents; pdfme and HTML imports pass schema and linter.

```json
{
  "formatVersion": 2,
  "sections": [{
    "id": "s1",
    "page": { "size": "A4", "orientation": "portrait", "margins": { "top": 56.69, "right": 56.69, "bottom": 56.69, "left": 56.69 } },
    "body": [
      { "id": "b1", "t": "heading", "level": 1, "runs": [{ "r": "text", "text": "Invoice " }, { "r": "field", "path": "invoice.number" }] },
      { "id": "b2", "t": "table", "binding": "items", "headerRows": 1,
        "columns": [{ "header": [{ "r": "text", "text": "Item" }], "path": "description" }, { "header": [{ "r": "text", "text": "Amount" }], "path": "amount", "format": "currency", "align": "end" }] }
    ]
  }],
  "styles": { "Body": { "font": "f1", "size": 10 } },
  "fonts": [{ "id": "f1", "family": "Inter", "source": "google" }]
}
```

## Block plugins

Every block type is a plugin (schema, measuring, splitting, drawing, accessibility, editor panel, tests), so new blocks never change the core model. Recipe: the `plugin-authoring` skill and `/new-block`.

| ID | Plugin | What it does | Phase |
|---|---|---|---|
| P.1 | Spacer, fill, column break | Fixed gaps, fill remaining space (pin to page bottom), forced column break | 1 |
| P.2 | Icon | Built-in vector icons (for example Lucide) and emoji, sized and coloured like text | 1 |
| P.3 | Image crop shapes | Circle, rounded or path masks with a focal point | 1 |
| P.4 | Markdown | Markdown from data or text into native blocks and runs | 2 |
| P.5 | Tax and totals summary | Totals by tax rate, discounts, rounding, amount in words, per country pack | 2 |
| P.6 | Serial number and verification seal | Sequences per template; seal with verification QR, ID and date | 2 and 3 |
| P.7 | Label sheet presets | Common label sheets with exact margins, cut and fold marks | 2 |
| P.8 | HTML snippet | HTML inside a designed template via the native HTML engine | 3 |

```ts
| { t: 'spacer'; size: number | 'fill' } | { t: 'columnBreak' }
| { t: 'icon'; set: 'lucide' | 'emoji'; name: string; size?: number; color?: string }
| { t: 'image'; /* ... */ mask?: 'circle' | 'rounded' | { path: string }; focal?: { x: number; y: number } }
| { t: 'markdown'; source: string | { binding: string } }
| { t: 'totals'; items: string; taxRateField: string; discounts?: string; rounding?: RoundingRule; words?: boolean; pack?: string }
| { t: 'serial'; sequence: string; format: string }          // 'CERT-{yyyy}-{n:6}'
| { t: 'verificationSeal'; show: ('qr' | 'id' | 'date')[] }
| { t: 'html'; source: string | { binding: string } }
```

Rules: Markdown and HTML use the shared safe converters; serial numbers come from the platform at generation time (deterministic); icon sets are bundled; totals use integer minor units.

Domain plugins (planned): Swiss QR-bill, SEPA EPC, GS1-128, GS1 Data Matrix, ISBN/EAN (Phase 5); multiple-choice, answer lines and grids, marks box, OMR sheet, timetable (Phase 5 with the exam app); borders, guilloche backgrounds, microtext (Phase 5); timeline, calendar, product card, citations, glossary, initials boxes, signature page, static maps (after launch).


## Plugin compatibility rules (existing templates must never change)

| Situation | Rule |
|---|---|
| New plugin | Purely additive; no edits to other plugins; the full golden suite must stay byte-identical |
| Needs shared engine changes | Treat as an engine change: compatibility profile, template corpus diff, published templates stay pinned |
| Changing an existing plugin's props | Bump `version`, add `migrate` from every older version, store a fixture per old shape, prove migrated templates render identically |
| Removing or renaming | Deprecate first (hidden from Add panel, linter warning), keep rendering for published versions, remove only in a major engine version with a migration |
| Older engine meets newer plugin | Published versions record `requires` (minimum engine and plugin versions); older engines refuse clearly; the editor shows unknown blocks as placeholders |
| HTML mappings | Declare a priority; conflicts resolved by the explicit precedence list, with import tests |
| New lint rules | Warnings only until reviewed against the corpus |
| Names | Built-in names reserved; third-party plugins use `x-vendor/name` |
| Speed and size | Plugin benchmarks and bundle budgets in CI; panels lazy-loaded |
| Contract changes | `BlockPlugin.apiVersion`; breaking changes bump it and ship an adapter |

```ts
requires: { engine: '1.6.0', plugins: { table: 3, icon: 1, 'x-acme/rating': 2 } }   // on every published version
```

Computed by `computeRequires` and checked by `checkRequires` in the engine (adr/0055); the backend stores it with a published version (3.2).

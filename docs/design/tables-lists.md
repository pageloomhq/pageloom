# Tables and lists

Working in the rich text editor prototype: `docs/prototypes/rich-text-editor-prototype.html`
(live: https://claude.ai/artifact/VA268dAqSM1j3wQUoTBtJv). Page-break rules: `pagination.md`.

## Tables: model

| Setting | Options | Default |
|---|---|---|
| Column widths | Fixed (pt), percentage, auto, fill; minimum per column | Equal fill |
| Header rows | 0–3; optional header column | 1 |
| **Repeat header rows on each page** | On or off per table | **On** |
| Footer row | Last page, every page, none | Last page |
| Merged cells | `colspan`/`rowspan` on the top-left cell; covered cells are `null` | None |
| Row height | Auto, minimum, exact | Auto |
| Cells | Rich text with line breaks, fields, formulas, images; padding; horizontal and vertical alignment; background; per-side borders | Padding 6 pt |
| Numbers | Right or decimal alignment | Right for amounts |
| Borders and styles | Collapsed borders with overrides; presets (plain, grid, zebra, header shading) | Grid |
| Data | Static or bound rows; computed columns, totals, grouping, dynamic columns | Static |
| Accessibility | Header cells tagged with scope | Automatic |

```ts
type TableBlock = {
  t: 'table';
  binding?: string;                    // bound rows; static tables use rows
  columns: { width?: number | `${number}%` | 'auto' | 'fill'; min?: number; header?: Run[]; path?: string;
             cell?: Run[]; footer?: Run[]; format?: Format; align?: Align }[];
  rows?: ({ blocks: Block[]; colspan?: number; rowspan?: number; align?: Align;
            valign?: 'top' | 'middle' | 'bottom'; background?: Paint;
            borders?: Partial<Record<'top' | 'right' | 'bottom' | 'left', Stroke>> } | null)[][];
  headerRows?: number;                 // default 1
  repeatHeaderRows?: boolean;          // default true
  headerColumn?: boolean;
  rowHeights?: { mode: 'auto' | 'min' | 'exact'; value?: number }[];
  columnsFrom?: { binding: string; header: Run[]; cell: Run[]; insertAfter?: string };  // dynamic columns
  rowStyleWhen?: { when: string; style: Style }[];
} & TableFlow;                         // see pagination.md
```

## Tables: editing

- Insert from a grid picker; a paragraph is kept after the table.
- Type in cells; Enter = line break in the cell; Tab / Shift+Tab = next / previous cell; **Tab in the last cell adds a row**; arrows move between lines and cells.
- Drag across cells to select them; formatting applies to all; Delete clears them.
- Insert rows above/below and columns left/right; delete row, column, table; merges grow or shrink correctly.
- Merge keeps all contents (joined by line breaks); selections cutting through a merge expand to include it; split restores single cells.
- Drag a column border to resize (neighbour gives up space; minimum width).
- When the page width or margins change, columns refit to the content width, never below each column's widest
  unbreakable word, so numbers and amounts never split.
- Paste tab-separated or HTML tables from Excel, Google Sheets or the web, adding rows as needed.

## Tables across pages

- Rows move to the next page whole; vertically merged rows move together.
- **Header rows repeat on every page by default**; the header never sits alone at a page bottom.
- A row taller than a page splits between lines inside its cells, with a render-report note.
- Every move and repeat is recorded in the pagination trace.

## Lists: nested levels

| Feature | Behaviour |
|---|---|
| Levels | Up to 6; Tab/Shift+Tab or indent buttons; 24 pt per level |
| Bullets | • – ‣ repeating every three levels (the bundled fonts lack ◦ ▪; set `format`); customisable |
| Numbering | 1. → a. → i. repeating; custom formats such as 1.1.1 |
| Counting | Per level; outer levels continue after nested items |
| Restart / continue | Restart at any number or continue an earlier list |
| Enter on empty item | Steps out one level; at level 0 ends the list |
| Backspace at start | Steps out one level, then becomes normal text |
| Markdown | `- `, `* `, `1. ` |
| Mixed | Bulleted and numbered levels in one list |
| Pages | Split between items; numbering continues |

```ts
list?: { kind: 'bullet' | 'number' | 'check'; level: number; format?: string; start?: number; restart?: boolean };
```

Engine rules (2.6a, adr/0077): a list is the run of list paragraphs in document order; any other block ends it. `start` sets where a list begins, `restart` begins again in the middle. `format` takes `%1`..`%6` (decimal) and `%n:a|A|i|I`. Right-to-left items are not built.

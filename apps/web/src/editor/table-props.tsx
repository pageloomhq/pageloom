// Table properties (build item 4.6, docs/design/tables-lists.md, "Tables: model"): header rows and
// column, row heights, and the look of cells (vertical alignment, background, borders, style presets).
// Text alignment in cells is the paragraphs' own, set from the format bar.
import {
  type Border,
  type CellFormat,
  type Paint,
  type RowHeight,
  type Stroke,
  setTableCellFormat,
  setTableRowHeights,
  type TableCell,
  type TemplateDocument,
  tableCells,
  updateBlock,
} from '@pageloom/core';
import { Button, Checkbox, cn, Label, NativeSelect } from '@pageloom/ui';
import { useId } from 'react';
import { t } from '../i18n';
import { announce } from './a11y';
import { UnitField } from './page-setup';
import { useEditor } from './store';
import { type CellRange, cellAt, cellRange, tableOf } from './tables';

type TableBlock = NonNullable<ReturnType<typeof tableOf>>;

/** The table and cells the properties act on: a cell selection, the caret's cell, or the whole table. */
export function tableTarget(
  template: TemplateDocument,
  selection: string | null,
): (CellRange & { scope: 'cells' | 'cell' | 'table' }) | null {
  const { text } = useEditor.getState();
  const range = cellRange(template, text);
  if (range) return { ...range, scope: 'cells' };
  const at = text
    ? cellAt(template, text.focus.block)
    : selection
      ? cellAt(template, selection)
      : undefined;
  if (at) {
    const table = tableOf(template, at.table) as TableBlock;
    const placed = tableCells(table).cells.find((c) => c.row === at.row && c.col === at.col);
    const to = placed
      ? { row: at.row + placed.rows - 1, col: at.col + placed.cols - 1 }
      : { row: at.row, col: at.col };
    return { table: at.table, from: { row: at.row, col: at.col }, to, scope: 'cell' };
  }
  const table = selection ? tableOf(template, selection) : undefined;
  if (!table || !selection) return null;
  const { rows, cols } = tableCells(table);
  return {
    table: selection,
    from: { row: 0, col: 0 },
    to: { row: rows - 1, col: cols - 1 },
    scope: 'table',
  };
}

const LINE = '#9aa1ad';
const stroke = (width: number): Stroke => ({ width, paint: { kind: 'solid', color: LINE } });
const ALL: Border = {
  top: stroke(0.5),
  right: stroke(0.5),
  bottom: stroke(0.5),
  left: stroke(0.5),
};
const NONE: Border = { top: stroke(0), right: stroke(0), bottom: stroke(0), left: stroke(0) };

export type Preset = 'grid' | 'lines' | 'plain' | 'zebra';
const STRIPE: Paint = { kind: 'solid', color: '#f3f4f6' };

/**
 * A style preset for every cell of a table: grid (the default lines and header shading), lines
 * (rows only), plain (no lines) or zebra (rows, every other body row shaded). One undo step.
 */
export function applyPreset(template: TemplateDocument, table: string, preset: Preset) {
  const found = tableOf(template, table);
  if (!found) return template;
  const { cells, rows, cols } = tableCells(found);
  const headers = found.headerRows ?? 1;
  const all = { from: { row: 0, col: 0 }, to: { row: rows - 1, col: cols - 1 } };
  let next = setTableCellFormat(template, { table, ...all, unset: ['borders', 'background'] });
  if (preset === 'grid') return next;
  const rowsOnly: Border = { ...NONE, top: stroke(0.5), bottom: stroke(0.5) };
  for (const cell of cells) {
    const place = { from: { row: cell.row, col: cell.col }, to: { row: cell.row, col: cell.col } };
    const set: CellFormat = { borders: preset === 'plain' ? NONE : rowsOnly };
    const body = cell.row - headers;
    if (preset === 'zebra' && body >= 0 && body % 2 === 1) set.background = STRIPE;
    next = setTableCellFormat(next, { table, ...place, set });
  }
  return next;
}

/** Borders for a range: every edge, only the outside, none, or the table's default. */
export function applyBorders(
  template: TemplateDocument,
  range: CellRange,
  kind: 'all' | 'outside' | 'none' | 'default',
) {
  const { table, from, to } = range;
  if (kind === 'default')
    return setTableCellFormat(template, { table, from, to, unset: ['borders'] });
  if (kind !== 'outside') {
    return setTableCellFormat(template, {
      table,
      from,
      to,
      set: { borders: kind === 'all' ? ALL : NONE },
    });
  }
  const found = tableOf(template, table);
  if (!found) return template;
  let next = template;
  for (const cell of tableCells(found).cells) {
    const last = { row: cell.row + cell.rows - 1, col: cell.col + cell.cols - 1 };
    if (cell.row < from.row || last.row > to.row || cell.col < from.col || last.col > to.col)
      continue;
    const borders: Border = {
      top: stroke(cell.row === from.row ? 0.5 : 0),
      bottom: stroke(last.row === to.row ? 0.5 : 0),
      left: stroke(cell.col === from.col ? 0.5 : 0),
      right: stroke(last.col === to.col ? 0.5 : 0),
    };
    next = setTableCellFormat(next, {
      table,
      from: { row: cell.row, col: cell.col },
      to: { row: cell.row, col: cell.col },
      set: { borders },
    });
  }
  return next;
}

/** The one value every cell of a range shares, if they share one. */
function shared<K extends keyof TableCell>(table: TableBlock, range: CellRange, key: K) {
  const values = tableCells(table)
    .cells.filter(
      (c) =>
        c.row >= range.from.row &&
        c.row <= range.to.row &&
        c.col >= range.from.col &&
        c.col <= range.to.col,
    )
    .map((c) => JSON.stringify(c.cell[key] ?? null));
  return new Set(values).size === 1
    ? (JSON.parse(values[0] as string) as TableCell[K] | null)
    : undefined;
}

function Choice<T extends string>({
  label,
  value,
  options,
  onPick,
}: {
  label: string;
  value: T | undefined;
  options: { value: T; label: string }[];
  onPick: (value: T) => void;
}) {
  return (
    <div className="grid gap-1">
      <span className="text-sm font-medium">{label}</span>
      {/* biome-ignore lint/a11y/useSemanticElements: a row of toggle buttons reads better than radios here */}
      <div role="group" aria-label={label} className="flex flex-wrap gap-1">
        {options.map((option) => (
          <Button
            key={option.value}
            size="sm"
            variant="outline"
            aria-pressed={value === option.value}
            className={cn(value === option.value && 'bg-primary/15')}
            onClick={() => onPick(option.value)}
          >
            {option.label}
          </Button>
        ))}
      </div>
    </div>
  );
}

const SCOPE = {
  cells: t('ed.tableProps.selectedCells', 'Selected cells'),
  cell: t('ed.tableProps.thisCell', 'This cell'),
  table: t('ed.tableProps.allCells', 'All cells'),
} as const;

export function TableProperties({ selection }: { selection: string }) {
  const template = useEditor((state) => state.template);
  useEditor((state) => state.text);
  const unit = useEditor((state) => state.unit);
  const run = useEditor((state) => state.run);
  const headerId = useId();
  const repeatId = useId();
  const columnId = useId();
  const colourId = useId();
  const heightId = useId();
  if (!template) return null;
  const target = tableTarget(template, selection);
  const table = target && tableOf(template, target.table);
  if (!target || !table) return null;
  const headers = table.headerRows ?? 1;
  const set = (change: Record<string, unknown>) =>
    run((t) => updateBlock(t, { id: target.table, set: change }));
  const unset = (key: string) => run((t) => updateBlock(t, { id: target.table, unset: [key] }));
  const valign = shared(table, target, 'valign') ?? undefined;
  const background = shared(table, target, 'background');
  const colour = background && background.kind === 'solid' ? background.color : '#ffffff';
  const rowsHeight = (() => {
    const heights = Array.from(
      { length: target.to.row - target.from.row + 1 },
      (_, i) => table.rowHeights?.[target.from.row + i] ?? { mode: 'auto' as const },
    );
    return heights.every((h) => JSON.stringify(h) === JSON.stringify(heights[0]))
      ? (heights[0] as RowHeight)
      : null;
  })();
  const setHeight = (height: RowHeight | undefined) =>
    run((t) =>
      setTableRowHeights(t, {
        table: target.table,
        from: target.from.row,
        to: target.to.row,
        ...(height && { height }),
      }),
    );
  return (
    <section className="grid gap-4 border-t pt-3" aria-label={t('ed.tableProps.table', 'Table')}>
      <h3 className="font-medium">{t('ed.tableProps.table', 'Table')}</h3>
      <div className="grid gap-1">
        <Label htmlFor={headerId}>{t('ed.tableProps.headerRows', 'Header rows')}</Label>
        <NativeSelect
          id={headerId}
          value={String(headers)}
          onChange={(event) => {
            const value = Number(event.target.value);
            if (value === 1) unset('headerRows');
            else set({ headerRows: value });
          }}
        >
          {[0, 1, 2, 3].map((n) => (
            <option key={n} value={n}>
              {n === 0 ? t('ed.tableProps.none', 'None') : n}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="flex items-center gap-2">
        <Checkbox
          id={repeatId}
          checked={table.repeatHeaderRows !== false}
          disabled={headers === 0}
          onCheckedChange={(on) =>
            on === true ? unset('repeatHeaderRows') : set({ repeatHeaderRows: false })
          }
        />
        <Label htmlFor={repeatId}>
          {t('ed.tableProps.repeatHeaderRowsOn', 'Repeat header rows on each page')}
        </Label>
      </div>
      <div className="flex items-center gap-2">
        <Checkbox
          id={columnId}
          checked={table.headerColumn === true}
          onCheckedChange={(on) =>
            on === true ? set({ headerColumn: true }) : unset('headerColumn')
          }
        />
        <Label htmlFor={columnId}>
          {t('ed.tableProps.firstColumnIsA', 'First column is a header')}
        </Label>
      </div>
      <Choice<Preset>
        label={t('ed.tableProps.style', 'Style')}
        value={undefined}
        options={[
          { value: 'grid', label: t('ed.tableProps.grid', 'Grid') },
          { value: 'lines', label: t('ed.tableProps.lines', 'Lines') },
          { value: 'zebra', label: t('ed.tableProps.zebra', 'Zebra') },
          { value: 'plain', label: t('ed.tableProps.plain', 'Plain') },
        ]}
        onPick={(preset) => {
          if (run((t) => applyPreset(t, target.table, preset)))
            announce(t('ed.tableProps.tableStyle', 'Table style {preset}', { preset }));
        }}
      />
      <fieldset className="grid gap-3">
        <legend className="mb-1 text-sm font-semibold" data-testid="cell-scope">
          {SCOPE[target.scope]}
        </legend>
        <Choice
          label={t('ed.tableProps.verticalAlignment', 'Vertical alignment')}
          value={valign ?? 'top'}
          options={[
            { value: 'top', label: t('ed.tableProps.top', 'Top') },
            { value: 'middle', label: t('ed.tableProps.middle', 'Middle') },
            { value: 'bottom', label: t('ed.tableProps.bottom', 'Bottom') },
          ]}
          onPick={(value) =>
            run((t) =>
              value === 'top'
                ? setTableCellFormat(t, { ...target, unset: ['valign'] })
                : setTableCellFormat(t, { ...target, set: { valign: value } }),
            )
          }
        />
        <div className="flex items-end gap-2">
          <div className="grid gap-1">
            <Label htmlFor={colourId}>{t('ed.tableProps.background', 'Background')}</Label>
            <input
              id={colourId}
              type="color"
              className="h-8 w-14 cursor-pointer rounded-sm border bg-surface"
              value={colour}
              onChange={(event) => {
                const color = event.target.value;
                run((t) =>
                  setTableCellFormat(t, {
                    ...target,
                    set: { background: { kind: 'solid', color } },
                  }),
                );
              }}
            />
          </div>
          <Button
            size="sm"
            variant="ghost"
            disabled={!background}
            onClick={() => run((t) => setTableCellFormat(t, { ...target, unset: ['background'] }))}
          >
            {t('ed.tableProps.noBackground', 'No background')}
          </Button>
        </div>
        <Choice<'all' | 'outside' | 'none' | 'default'>
          label={t('ed.tableProps.borders', 'Borders')}
          value={undefined}
          options={[
            { value: 'default', label: t('ed.tableProps.default', 'Default') },
            { value: 'all', label: t('ed.tableProps.all', 'All') },
            { value: 'outside', label: t('ed.tableProps.outside', 'Outside') },
            { value: 'none', label: t('ed.tableProps.none', 'None') },
          ]}
          onPick={(kind) => run((t) => applyBorders(t, target, kind))}
        />
        <div className="grid gap-1">
          <Label htmlFor={heightId}>{t('ed.tableProps.rowHeight', 'Row height')}</Label>
          <NativeSelect
            id={heightId}
            value={rowsHeight?.mode ?? ''}
            onChange={(event) => {
              const mode = event.target.value as RowHeight['mode'];
              if (mode === 'auto') setHeight(undefined);
              else setHeight({ mode, value: rowsHeight?.value ?? 24 });
            }}
          >
            {rowsHeight === null && <option value="">{t('ed.tableProps.mixed', 'Mixed')}</option>}
            <option value="auto">{t('ed.tableProps.fitTheContent', 'Fit the content')}</option>
            <option value="min">{t('ed.tableProps.atLeast', 'At least')}</option>
            <option value="exact">{t('ed.tableProps.exactly', 'Exactly')}</option>
          </NativeSelect>
          {rowsHeight && rowsHeight.mode !== 'auto' && (
            <UnitField
              label={t('ed.tableProps.height', 'Height')}
              points={rowsHeight.value ?? 24}
              unit={unit}
              min={4}
              onCommit={(value) => setHeight({ mode: rowsHeight.mode, value })}
            />
          )}
        </div>
      </fieldset>
    </section>
  );
}

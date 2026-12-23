// The table tools (docs/design/tables-lists.md, "Tables: editing"): the toolbar's table menu with its
// grid picker, the cell selection drawn over the page, and the handles that resize columns.
import { TABLE_PICKER } from '@pageloom/core';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@pageloom/ui';
import { Table } from 'lucide-react';
import { type KeyboardEvent, useRef, useState } from 'react';
import type { PageInfo } from '../engine/protocol';
import { t } from '../i18n';
import { useEditor } from './store';
import {
  canRun,
  cellAt,
  cellBoxes,
  cellRange,
  columnEdges,
  insertTableAtCaret,
  resizedWidths,
  setColumnWidths,
  type TableAction,
  tableAction,
  tableContext,
  tableOf,
} from './tables';

const backToText = () =>
  document.querySelector<HTMLElement>('[data-editor-input]')?.focus({ preventScroll: true });

const returnFocus = (event: Event) => {
  event.preventDefault();
  backToText();
};

const ACTIONS: { action: TableAction; label: string }[][] = [
  [
    { action: 'rowAbove', label: t('ed.tableMenu.insertRowAbove', 'Insert row above') },
    { action: 'rowBelow', label: t('ed.tableMenu.insertRowBelow', 'Insert row below') },
    { action: 'colLeft', label: t('ed.tableMenu.insertColumnLeft', 'Insert column left') },
    { action: 'colRight', label: t('ed.tableMenu.insertColumnRight', 'Insert column right') },
  ],
  [
    { action: 'merge', label: t('ed.tableMenu.mergeCells', 'Merge cells') },
    { action: 'split', label: t('ed.tableMenu.splitCell', 'Split cell') },
  ],
  [
    { action: 'headerRow', label: t('ed.tableMenu.headerRow', 'Header row') },
    {
      action: 'repeatHeader',
      label: t('ed.tableMenu.repeatHeaderRowOn', 'Repeat header row on each page'),
    },
  ],
  [
    { action: 'deleteRow', label: t('ed.tableMenu.deleteRow', 'Delete row') },
    { action: 'deleteCol', label: t('ed.tableMenu.deleteColumn', 'Delete column') },
    { action: 'deleteTable', label: t('ed.tableMenu.deleteTable', 'Delete table') },
  ],
];

/** Rows and columns picked by pointing at a grid, or with the arrow keys and Enter. */
function GridPicker({ onPick }: { onPick: (rows: number, cols: number) => void }) {
  const [size, setSize] = useState({ rows: 1, cols: 1 });
  const cells = useRef(new Map<string, HTMLButtonElement>());
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const moves: Record<string, [number, number]> = {
      ArrowRight: [0, 1],
      ArrowLeft: [0, -1],
      ArrowDown: [1, 0],
      ArrowUp: [-1, 0],
    };
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    event.stopPropagation();
    const rows = Math.min(TABLE_PICKER.rows, Math.max(1, size.rows + move[0]));
    const cols = Math.min(TABLE_PICKER.cols, Math.max(1, size.cols + move[1]));
    setSize({ rows, cols });
    cells.current.get(`${rows}x${cols}`)?.focus();
  };
  return (
    <div className="p-2">
      <div
        className="grid gap-0.5"
        style={{ gridTemplateColumns: `repeat(${TABLE_PICKER.cols}, 1rem)` }}
        data-testid="table-picker"
      >
        {Array.from({ length: TABLE_PICKER.rows }, (_, r) =>
          Array.from({ length: TABLE_PICKER.cols }, (_, c) => {
            const rows = r + 1;
            const cols = c + 1;
            const on = rows <= size.rows && cols <= size.cols;
            return (
              <button
                key={`${rows}x${cols}`}
                ref={(element) => {
                  if (element) cells.current.set(`${rows}x${cols}`, element);
                  else cells.current.delete(`${rows}x${cols}`);
                }}
                type="button"
                aria-label={`${rows} by ${cols} table`}
                tabIndex={rows === size.rows && cols === size.cols ? 0 : -1}
                className={`size-4 rounded-[2px] border ${on ? 'border-primary bg-primary/20' : 'bg-surface'}`}
                onPointerEnter={() => setSize({ rows, cols })}
                onFocus={() => setSize({ rows, cols })}
                onKeyDown={onKeyDown}
                onClick={() => onPick(rows, cols)}
              />
            );
          }),
        )}
      </div>
      <p className="mt-1 text-center text-sm text-fg-muted" aria-live="polite">
        {size.rows} × {size.cols}
      </p>
    </div>
  );
}

export function TableMenu({ disabled }: { disabled: boolean }) {
  const [open, setOpen] = useState(false);
  // The menu reads the caret's table when it opens.
  const context = open ? tableContext() : null;
  const pick = (rows: number, cols: number) => {
    setOpen(false);
    insertTableAtCaret(rows, cols);
    backToText();
  };
  return (
    <DropdownMenu modal={false} open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild disabled={disabled}>
        <Button
          variant="ghost"
          size="icon"
          className="size-7"
          aria-label={t('ed.tableMenu.table', 'Table')}
          title={t('ed.tableMenu.table', 'Table')}
        >
          <Table />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent onCloseAutoFocus={returnFocus} className="w-60">
        <DropdownMenuLabel>{t('ed.tableMenu.insertTable', 'Insert table')}</DropdownMenuLabel>
        <GridPicker onPick={pick} />
        {context &&
          ACTIONS.map((group) => (
            <div key={group[0]?.action}>
              <DropdownMenuSeparator />
              {group.map(({ action, label }) => {
                const checked =
                  action === 'headerRow'
                    ? (context.table.headerRows ?? 1) > 0
                    : action === 'repeatHeader'
                      ? context.table.repeatHeaderRows !== false
                      : undefined;
                return (
                  <DropdownMenuItem
                    key={action}
                    disabled={!canRun(action)}
                    onSelect={() => tableAction(action)}
                    {...(checked !== undefined && {
                      role: 'menuitemcheckbox',
                      'aria-checked': checked,
                    })}
                  >
                    {label}
                    {checked && (
                      <span className="ms-auto text-fg-muted">{t('ed.tableMenu.on', 'On')}</span>
                    )}
                  </DropdownMenuItem>
                );
              })}
            </div>
          ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The selected cells on one page, drawn over the page. */
export function CellSelection({ page, scale }: { page: PageInfo; scale: number }) {
  const text = useEditor((state) => state.text);
  const template = useEditor((state) => state.template);
  if (!template) return null;
  const range = cellRange(template, text);
  if (!range) return null;
  const px = (points: number) => points * scale;
  const shown = cellBoxes(page.boxes, range.table).filter(
    ({ place }) =>
      place.row >= range.from.row &&
      place.row <= range.to.row &&
      place.col >= range.from.col &&
      place.col <= range.to.col,
  );
  return (
    <>
      {shown.map(({ box }) => (
        <div
          key={`${box.id}-${box.y}`}
          data-testid="cell-selection"
          className="absolute bg-primary/25 mix-blend-multiply"
          style={{ left: px(box.x), top: px(box.y), width: px(box.width), height: px(box.height) }}
        />
      ))}
    </>
  );
}

/**
 * Handles on the inner column edges of the table the caret is in. Dragging one moves the edge: the
 * neighbouring column gives up the space, down to a minimum width; the widths are set on release.
 */
export function ColumnHandles({ page, scale }: { page: PageInfo; scale: number }) {
  const text = useEditor((state) => state.text);
  const template = useEditor((state) => state.template);
  const [drag, setDrag] = useState<{ edge: number; start: number; dx: number } | null>(null);
  const place = template && text ? cellAt(template, text.focus.block) : undefined;
  const table = place && template ? tableOf(template, place.table) : undefined;
  if (!table) return null;
  const edges = columnEdges(table, page.boxes);
  const cells = cellBoxes(page.boxes, table.id);
  if (cells.length === 0) return null;
  const top = Math.min(...cells.map(({ box }) => box.y));
  const bottom = Math.max(...cells.map(({ box }) => box.y + box.height));
  const px = (points: number) => points * scale;
  return (
    <>
      {edges.map((x, edge) => {
        if (x === undefined || edge === 0 || edge === edges.length - 1) return null;
        const shift = drag?.edge === edge ? drag.dx : 0;
        return (
          // biome-ignore lint/a11y/useSemanticElements: a focusable splitter, which an hr cannot be
          <div
            // biome-ignore lint/suspicious/noArrayIndexKey: an edge is a position
            key={edge}
            role="separator"
            aria-orientation="vertical"
            aria-label={t('ed.tableMenu.resizeColumn', 'Resize column {edge}', { edge })}
            data-testid="column-handle"
            aria-valuenow={Math.round(x)}
            tabIndex={0}
            className="pointer-events-auto absolute -ms-1 w-2 cursor-col-resize hover:bg-primary/30 focus-visible:bg-primary/40 focus-visible:outline-none"
            style={{ left: px(x + shift), top: px(top), height: px(bottom - top) }}
            onPointerDown={(event) => {
              event.stopPropagation();
              event.preventDefault();
              event.currentTarget.setPointerCapture(event.pointerId);
              setDrag({ edge, start: event.clientX, dx: 0 });
            }}
            onPointerMove={(event) => {
              if (drag?.edge !== edge) return;
              const dx = (event.clientX - drag.start) / scale;
              const widths = resizedWidths(edges, edge, dx);
              // The edge stops where a column would get too narrow.
              if (widths) {
                const left = edges[edge - 1] as number;
                setDrag({ ...drag, dx: left + (widths[edge - 1] as number) - x });
              }
            }}
            onPointerUp={() => {
              if (drag?.edge !== edge) return;
              const widths = resizedWidths(edges, edge, drag.dx);
              setDrag(null);
              if (widths && Math.abs(drag.dx) > 0.5) setColumnWidths(table.id, widths);
              backToText();
            }}
            onPointerCancel={() => setDrag(null)}
            onKeyDown={(event) => {
              const step = event.key === 'ArrowLeft' ? -6 : event.key === 'ArrowRight' ? 6 : 0;
              if (!step) return;
              event.preventDefault();
              const widths = resizedWidths(edges, edge, step);
              if (widths) setColumnWidths(table.id, widths);
            }}
          />
        );
      })}
    </>
  );
}

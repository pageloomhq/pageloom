// Tables filled from data (build item 4.6, docs/design/tables-lists.md, "Data"): rows from a list in the
// data, each column showing a field of the row's item with a format and alignment, a footer row,
// columns added from another list (`columnsFrom`), and row styles when a condition holds
// (`rowStyleWhen`). Conditions are checked with the expression parser, never run here.
import {
  type Align,
  type Block,
  type Column,
  type DataSchemaNode,
  type Format,
  type JsonValue,
  parseExpression,
  type Run,
  type StyleRule,
  type TemplateDocument,
  updateBlock,
} from '@pageloom/core';
import { Button, Checkbox, Input, Label, NativeSelect } from '@pageloom/ui';
import { Plus, Trash2 } from 'lucide-react';
import { useId, useState } from 'react';
import { announce } from './a11y';
import { useEditor } from './store';
import { tableOf } from './tables';
import { shownText } from './text-view';

type TableBlock = Extract<Block, { t: 'table' }>;

export interface ListPath {
  path: string;
  /** The fields of the list's items, as far as the schema and the sample data tell. */
  keys: string[];
  /** The item fields that hold lists themselves (for a column per entry). */
  arrays: string[];
}

/** The lists in the data a table can take its rows from, with their items' fields. */
export function listPaths(template: TemplateDocument): ListPath[] {
  const found = new Map<string, { keys: Set<string>; arrays: Set<string> }>();
  const add = (path: string, keys: Iterable<string>, arrays: Iterable<string> = []) => {
    const entry = found.get(path) ?? { keys: new Set<string>(), arrays: new Set<string>() };
    for (const key of keys) entry.keys.add(key);
    for (const key of arrays) entry.arrays.add(key);
    found.set(path, entry);
  };
  const fromSchema = (node: DataSchemaNode | undefined, at: string, depth: number) => {
    if (!node || depth > 8) return;
    if (node.items && at) {
      const fields = Object.entries(node.items.properties ?? {});
      add(
        at,
        fields.map(([key]) => key),
        fields.filter(([, child]) => child.items).map(([key]) => key),
      );
    }
    for (const [key, child] of Object.entries(node.properties ?? {})) {
      fromSchema(child, at ? `${at}.${key}` : key, depth + 1);
    }
  };
  const fromData = (value: JsonValue | undefined, at: string, depth: number) => {
    if (depth > 8 || value === null || typeof value !== 'object') return;
    if (Array.isArray(value)) {
      if (!at) return;
      const first = value.find((item) => item && typeof item === 'object' && !Array.isArray(item));
      const fields = first ? Object.entries(first as object) : [];
      add(
        at,
        fields.map(([key]) => key),
        fields.filter(([, child]) => Array.isArray(child)).map(([key]) => key),
      );
      return;
    }
    for (const [key, child] of Object.entries(value)) {
      fromData(child as JsonValue, at ? `${at}.${key}` : key, depth + 1);
    }
  };
  fromSchema(template.dataSchema, '', 0);
  fromData(template.sampleData as JsonValue | undefined, '', 0);
  return [...found]
    .map(([path, entry]) => ({ path, keys: [...entry.keys], arrays: [...entry.arrays] }))
    .sort((a, b) => a.path.localeCompare(b.path));
}

const text = (value: string): Run[] => (value ? [{ r: 'text', text: value }] : []);

/**
 * Turns a static table into one whose rows come from a list: each column keeps its header text (from
 * the first row) and shows the item field of the same name, else the field in its place.
 */
export function bindTable(template: TemplateDocument, id: string, list: ListPath) {
  const table = tableOf(template, id);
  if (!table) return template;
  const first = table.rows?.[0] ?? [];
  const headers = table.columns.map((_, c) =>
    (first[c]?.blocks ?? [])
      .map((block) => ('runs' in block ? shownText(block.runs as Run[]) : ''))
      .join(' ')
      .trim(),
  );
  const byName = headers.map((header) =>
    list.keys.find((key) => header && key.toLowerCase() === header.toLowerCase()),
  );
  const used = new Set(byName.filter(Boolean));
  const columns = table.columns.map((column, c): Column => {
    const header = headers[c] ?? '';
    const path = byName[c] ?? list.keys.find((key) => !used.has(key));
    if (path) used.add(path);
    return {
      ...column,
      header: text(header || path || `Column ${c + 1}`),
      ...(path && { path }),
    };
  });
  return updateBlock(template, {
    id,
    set: { binding: list.path, columns },
    unset: ['rows', 'headerRows', 'rowHeights', 'headerColumn'],
  });
}

const DEFAULT_CURRENCY = 'EUR';

const FORMATS = [
  { value: '', label: 'As it is' },
  { value: 'number', label: 'Number' },
  { value: 'integer', label: 'Whole number' },
  { value: 'currency', label: 'Currency' },
  { value: 'percent', label: 'Percent' },
  { value: 'date', label: 'Date' },
] as const;

/** Whether a condition parses; the reason it does not, if not. */
export function conditionProblem(source: string): string | null {
  if (!source.trim()) return 'Write a condition, such as qty > 10.';
  try {
    parseExpression(source);
    return null;
  } catch (error) {
    return (error as Error).message;
  }
}

/** Static tables: fill the rows from a list in the data. */
export function RowsFromData({ table }: { table: string }) {
  const template = useEditor((state) => state.template);
  const run = useEditor((state) => state.run);
  const selectId = useId();
  const [picked, setPicked] = useState('');
  if (!template) return null;
  const lists = listPaths(template);
  const list = lists.find((l) => l.path === picked) ?? lists[0];
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-1 text-sm font-semibold">Rows from data</legend>
      {lists.length === 0 ? (
        <p className="text-sm text-fg-muted">The sample data has no list to take rows from.</p>
      ) : (
        <>
          <Label htmlFor={selectId}>List</Label>
          <NativeSelect
            id={selectId}
            value={list?.path ?? ''}
            onChange={(event) => setPicked(event.target.value)}
          >
            {lists.map((l) => (
              <option key={l.path} value={l.path}>
                {l.path}
              </option>
            ))}
          </NativeSelect>
          <Button
            variant="outline"
            size="sm"
            className="w-fit"
            onClick={() => {
              if (list && run((t) => bindTable(t, table, list))) {
                // The cells (and the caret in them) are gone: the table itself stays selected.
                useEditor.getState().select(table);
                announce(`The table's rows now come from ${list.path}`);
              }
            }}
          >
            Fill rows from {list?.path}
          </Button>
        </>
      )}
    </fieldset>
  );
}

function ColumnEditor({
  column,
  index,
  keys,
  onChange,
  onRemove,
}: {
  column: Column;
  index: number;
  keys: string[];
  onChange: (column: Column) => void;
  onRemove?: () => void;
}) {
  const id = useId();
  const paths = column.path && !keys.includes(column.path) ? [column.path, ...keys] : keys;
  const format = typeof column.format === 'string' ? column.format : (column.format?.type ?? '');
  const currency =
    (typeof column.format === 'object' && column.format.currency) || DEFAULT_CURRENCY;
  return (
    <li className="grid gap-1.5 rounded-md border p-2" aria-label={`Column ${index + 1}`}>
      <div className="flex items-center gap-1">
        <Input
          aria-label={`Column ${index + 1} header`}
          className="h-8"
          defaultValue={shownText(column.header ?? [])}
          key={shownText(column.header ?? [])}
          onBlur={(event) => onChange({ ...column, header: text(event.target.value) })}
        />
        {onRemove && (
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Remove column ${index + 1}`}
            onClick={onRemove}
          >
            <Trash2 aria-hidden />
          </Button>
        )}
      </div>
      <div className="grid grid-cols-2 gap-1">
        <NativeSelect
          aria-label={`Column ${index + 1} value`}
          id={id}
          value={column.path ?? ''}
          onChange={(event) => {
            const { path: _, ...rest } = column;
            onChange(event.target.value ? { ...rest, path: event.target.value } : rest);
          }}
        >
          <option value="">(empty)</option>
          {paths.map((key) => (
            <option key={key} value={key}>
              {key}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect
          aria-label={`Column ${index + 1} format`}
          value={format}
          onChange={(event) => {
            const { format: _, ...rest } = column;
            const value = event.target.value;
            // A currency format cannot be set without a code: start from euros.
            if (value === 'currency') onChange({ ...rest, format: { type: 'currency', currency } });
            else onChange(value ? { ...rest, format: value as Format } : rest);
          }}
        >
          {FORMATS.map((f) => (
            <option key={f.value} value={f.value}>
              {f.label}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect
          aria-label={`Column ${index + 1} alignment`}
          value={column.align ?? 'start'}
          onChange={(event) => {
            const { align: _, ...rest } = column;
            const value = event.target.value as Align;
            onChange(value === 'start' ? rest : { ...rest, align: value });
          }}
        >
          <option value="start">Left</option>
          <option value="center">Centre</option>
          <option value="end">Right</option>
        </NativeSelect>
        {format === 'currency' && (
          <Input
            aria-label={`Column ${index + 1} currency code`}
            className="h-8 uppercase"
            maxLength={3}
            defaultValue={currency}
            key={`c-${currency}`}
            onBlur={(event) => {
              const code = event.target.value.trim().toUpperCase();
              if (!/^[A-Z]{3}$/.test(code)) {
                event.target.value = currency;
                return;
              }
              const options = typeof column.format === 'object' ? column.format : {};
              onChange({ ...column, format: { ...options, type: 'currency', currency: code } });
            }}
          />
        )}
        <Input
          aria-label={`Column ${index + 1} footer`}
          placeholder="Footer"
          className="h-8"
          defaultValue={shownText(column.footer ?? [])}
          key={`f-${shownText(column.footer ?? [])}`}
          onBlur={(event) => {
            const { footer: _, ...rest } = column;
            onChange(event.target.value ? { ...rest, footer: text(event.target.value) } : rest);
          }}
        />
      </div>
    </li>
  );
}

/** A row style rule: a condition on the row's item, and the look it gives the row. */
function RuleEditor({
  rule,
  index,
  onChange,
  onRemove,
}: {
  rule: StyleRule;
  index: number;
  onChange: (rule: StyleRule) => void;
  onRemove: () => void;
}) {
  const [draft, setDraft] = useState(rule.when);
  const problem = conditionProblem(draft);
  const boldId = useId();
  const style = rule.style as { bold?: boolean; color?: string; highlight?: string };
  const restyle = (change: Record<string, unknown>) => {
    const next = { ...style, ...change } as Record<string, unknown>;
    for (const [key, value] of Object.entries(next)) if (value === undefined) delete next[key];
    onChange({ ...rule, style: next as StyleRule['style'] });
  };
  return (
    <li className="grid gap-1.5 rounded-md border p-2" aria-label={`Rule ${index + 1}`}>
      <div className="flex items-center gap-1">
        <Input
          aria-label={`Rule ${index + 1} condition`}
          aria-invalid={problem !== null}
          className="h-8 font-mono text-xs"
          value={draft}
          placeholder="qty > 10"
          onChange={(event) => setDraft(event.target.value)}
          onBlur={() => {
            if (!conditionProblem(draft)) onChange({ ...rule, when: draft.trim() });
          }}
        />
        <Button
          variant="ghost"
          size="icon"
          aria-label={`Remove rule ${index + 1}`}
          onClick={onRemove}
        >
          <Trash2 aria-hidden />
        </Button>
      </div>
      {problem && draft && <p className="text-xs text-danger">{problem}</p>}
      <div className="flex items-center gap-3 text-sm">
        <span className="flex items-center gap-1.5">
          <Checkbox
            id={boldId}
            checked={style.bold === true}
            onCheckedChange={(on) => restyle({ bold: on === true ? true : undefined })}
          />
          <label htmlFor={boldId}>Bold</label>
        </span>
        <label className="flex items-center gap-1.5">
          Text
          <input
            type="color"
            aria-label={`Rule ${index + 1} text colour`}
            className="h-7 w-10 rounded-sm border"
            value={style.color ?? '#000000'}
            onChange={(event) => restyle({ color: event.target.value })}
          />
        </label>
        <label className="flex items-center gap-1.5">
          Shade
          <input
            type="color"
            aria-label={`Rule ${index + 1} shade`}
            className="h-7 w-10 rounded-sm border"
            value={style.highlight ?? '#ffffff'}
            onChange={(event) => restyle({ highlight: event.target.value })}
          />
        </label>
      </div>
    </li>
  );
}

/** Tables filled from data: the list, columns, footer row, columns from data and row styles. */
export function BoundTableProperties({ block }: { block: TableBlock }) {
  const template = useEditor((state) => state.template);
  const run = useEditor((state) => state.run);
  const listId = useId();
  const footerId = useId();
  const dynamicId = useId();
  if (!template) return null;
  const lists = listPaths(template);
  const keys = lists.find((l) => l.path === block.binding)?.keys ?? [];
  const set = (change: Record<string, unknown>) =>
    run((t) => updateBlock(t, { id: block.id, set: change }));
  const unset = (key: string) => run((t) => updateBlock(t, { id: block.id, unset: [key] }));
  const setColumns = (columns: Column[]) => set({ columns });
  const rules = block.rowStyleWhen ?? [];
  const setRules = (next: StyleRule[]) =>
    next.length ? set({ rowStyleWhen: next }) : unset('rowStyleWhen');
  const from = block.columnsFrom;
  const fromKeys = lists.find((l) => l.path === from?.binding)?.keys ?? [];
  const firstField = (runs: Run[]) => runs.find((r) => r.r === 'field')?.path ?? '';
  const arrayKeys = lists.find((l) => l.path === block.binding)?.arrays ?? [];
  const hasFooter = block.columns.some((c) => c.footer?.length);
  return (
    <section className="grid gap-4 border-t pt-3" aria-label="Table data">
      <h3 className="font-medium">Rows from data</h3>
      <div className="grid gap-1">
        <Label htmlFor={listId}>List</Label>
        <NativeSelect
          id={listId}
          value={block.binding ?? ''}
          onChange={(event) => set({ binding: event.target.value })}
        >
          {[...new Set([block.binding ?? '', ...lists.map((l) => l.path)])]
            .filter(Boolean)
            .map((path) => (
              <option key={path} value={path}>
                {path}
              </option>
            ))}
        </NativeSelect>
      </div>
      <fieldset className="grid gap-2">
        <legend className="mb-1 text-sm font-semibold">Columns</legend>
        <ul className="grid gap-2">
          {block.columns.map((column, i) => (
            <ColumnEditor
              // biome-ignore lint/suspicious/noArrayIndexKey: columns are positions
              key={i}
              column={column}
              index={i}
              keys={keys}
              onChange={(next) => setColumns(block.columns.map((c, at) => (at === i ? next : c)))}
              {...(block.columns.length > 1 && {
                onRemove: () => setColumns(block.columns.filter((_, at) => at !== i)),
              })}
            />
          ))}
        </ul>
        <Button
          variant="outline"
          size="sm"
          className="w-fit"
          onClick={() => {
            const unused = keys.find((key) => !block.columns.some((c) => c.path === key));
            setColumns([
              ...block.columns,
              { header: text(unused ?? 'Column'), ...(unused && { path: unused }) },
            ]);
          }}
        >
          <Plus aria-hidden /> Add column
        </Button>
      </fieldset>
      <div className="grid gap-1">
        <Label htmlFor={footerId}>Footer row</Label>
        <NativeSelect
          id={footerId}
          value={block.footer ?? 'lastPage'}
          disabled={!hasFooter}
          onChange={(event) =>
            event.target.value === 'lastPage'
              ? unset('footer')
              : set({ footer: event.target.value })
          }
        >
          <option value="lastPage">On the last page</option>
          <option value="everyPage">On every page</option>
          <option value="none">Hidden</option>
        </NativeSelect>
      </div>
      <fieldset className="grid gap-2">
        <legend className="mb-1 text-sm font-semibold">Columns from data</legend>
        <div className="flex items-center gap-2">
          <Checkbox
            id={dynamicId}
            checked={from !== undefined}
            disabled={lists.length === 0}
            onCheckedChange={(on) => {
              if (on !== true) {
                unset('columnsFrom');
                return;
              }
              const list = lists.find((l) => l.path !== block.binding) ?? lists[0];
              if (!list) return;
              set({
                columnsFrom: {
                  binding: list.path,
                  header: [{ r: 'field', path: list.keys[0] ?? 'label' }],
                  cell: [{ r: 'field', path: `${arrayKeys[0] ?? 'values'}.$column` }],
                },
              });
            }}
          />
          <Label htmlFor={dynamicId}>A column for each item of a list</Label>
        </div>
        {from && (
          <div className="grid grid-cols-2 gap-1">
            <NativeSelect
              aria-label="Columns list"
              value={from.binding}
              onChange={(event) => set({ columnsFrom: { ...from, binding: event.target.value } })}
            >
              {lists.map((l) => (
                <option key={l.path} value={l.path}>
                  {l.path}
                </option>
              ))}
            </NativeSelect>
            <NativeSelect
              aria-label="Column header field"
              value={firstField(from.header)}
              onChange={(event) =>
                set({
                  columnsFrom: { ...from, header: [{ r: 'field', path: event.target.value }] },
                })
              }
            >
              {[...new Set([firstField(from.header), ...fromKeys])].filter(Boolean).map((key) => (
                <option key={key} value={key}>
                  {key}
                </option>
              ))}
            </NativeSelect>
            <NativeSelect
              aria-label="Row values list"
              value={firstField(from.cell).replace(/\.\$column$/, '')}
              onChange={(event) =>
                set({
                  columnsFrom: {
                    ...from,
                    cell: [{ r: 'field', path: `${event.target.value}.$column` }],
                  },
                })
              }
            >
              {[
                ...new Set([
                  firstField(from.cell).replace(/\.\$column$/, ''),
                  ...(arrayKeys.length ? arrayKeys : keys),
                ]),
              ]
                .filter(Boolean)
                .map((key) => (
                  <option key={key} value={key}>
                    {key}
                  </option>
                ))}
            </NativeSelect>
            <NativeSelect
              aria-label="Columns go after"
              value={from.insertAfter ?? ''}
              onChange={(event) => {
                const { insertAfter: _, ...rest } = from;
                set({
                  columnsFrom: event.target.value
                    ? { ...rest, insertAfter: event.target.value }
                    : rest,
                });
              }}
            >
              <option value="">At the end</option>
              {block.columns
                .filter((c) => c.path)
                .map((c) => (
                  <option key={c.path} value={c.path}>
                    After {c.path}
                  </option>
                ))}
            </NativeSelect>
          </div>
        )}
      </fieldset>
      <fieldset className="grid gap-2">
        <legend className="mb-1 text-sm font-semibold">Row styles</legend>
        <p className="text-xs text-fg-muted">
          When a row's condition holds, it takes the style. Conditions read the row's fields.
        </p>
        <ul className="grid gap-2">
          {rules.map((rule, i) => (
            <RuleEditor
              // biome-ignore lint/suspicious/noArrayIndexKey: rules are positions
              key={`${i}:${rule.when}`}
              rule={rule}
              index={i}
              onChange={(next) => setRules(rules.map((r, at) => (at === i ? next : r)))}
              onRemove={() => setRules(rules.filter((_, at) => at !== i))}
            />
          ))}
        </ul>
        <Button
          variant="outline"
          size="sm"
          className="w-fit"
          onClick={() =>
            setRules([...rules, { when: `${keys[0] ?? 'value'} != null`, style: { bold: true } }])
          }
        >
          <Plus aria-hidden /> Add row style
        </Button>
      </fieldset>
    </section>
  );
}

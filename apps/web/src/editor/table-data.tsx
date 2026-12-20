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
import { t } from '../i18n';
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
      header: text(header || path || t('ed.tableData.column2', 'Column {n}', { n: c + 1 })),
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
  { value: '', label: t('ed.tableData.asItIs', 'As it is') },
  { value: 'number', label: t('ed.tableData.number', 'Number') },
  { value: 'integer', label: t('ed.tableData.wholeNumber', 'Whole number') },
  { value: 'currency', label: t('ed.tableData.currency', 'Currency') },
  { value: 'percent', label: t('ed.tableData.percent', 'Percent') },
  { value: 'date', label: t('ed.tableData.date', 'Date') },
] as const;

/** Whether a condition parses; the reason it does not, if not. */
export function conditionProblem(source: string): string | null {
  if (!source.trim())
    return t('ed.tableData.writeAConditionSuch', 'Write a condition, such as qty > 10.');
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
      <legend className="mb-1 text-sm font-semibold">
        {t('ed.tableData.rowsFromData', 'Rows from data')}
      </legend>
      {lists.length === 0 ? (
        <p className="text-sm text-fg-muted">
          {t('ed.tableData.theSampleDataHas', 'The sample data has no list to take rows from.')}
        </p>
      ) : (
        <>
          <Label htmlFor={selectId}>{t('ed.tableData.list', 'List')}</Label>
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
                announce(
                  t('ed.tableData.theTableSRows', "The table's rows now come from {path}", {
                    path: list.path,
                  }),
                );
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
          aria-label={t('ed.tableData.columnHeader', 'Column {n} header', { n: index + 1 })}
          className="h-8"
          defaultValue={shownText(column.header ?? [])}
          key={shownText(column.header ?? [])}
          onBlur={(event) => onChange({ ...column, header: text(event.target.value) })}
        />
        {onRemove && (
          <Button
            variant="ghost"
            size="icon"
            aria-label={t('ed.tableData.removeColumn', 'Remove column {n}', { n: index + 1 })}
            onClick={onRemove}
          >
            <Trash2 aria-hidden />
          </Button>
        )}
      </div>
      <div className="grid grid-cols-2 gap-1">
        <NativeSelect
          aria-label={t('ed.tableData.columnValue', 'Column {n} value', { n: index + 1 })}
          id={id}
          value={column.path ?? ''}
          onChange={(event) => {
            const { path: _, ...rest } = column;
            onChange(event.target.value ? { ...rest, path: event.target.value } : rest);
          }}
        >
          <option value="">{t('ed.tableData.empty', '(empty)')}</option>
          {paths.map((key) => (
            <option key={key} value={key}>
              {key}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect
          aria-label={t('ed.tableData.columnFormat', 'Column {n} format', { n: index + 1 })}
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
          aria-label={t('ed.tableData.columnAlignment', 'Column {n} alignment', { n: index + 1 })}
          value={column.align ?? 'start'}
          onChange={(event) => {
            const { align: _, ...rest } = column;
            const value = event.target.value as Align;
            onChange(value === 'start' ? rest : { ...rest, align: value });
          }}
        >
          <option value="start">{t('ed.tableData.left', 'Left')}</option>
          <option value="center">{t('ed.tableData.centre', 'Centre')}</option>
          <option value="end">{t('ed.tableData.right', 'Right')}</option>
        </NativeSelect>
        {format === 'currency' && (
          <Input
            aria-label={t('ed.tableData.columnCurrencyCode', 'Column {n} currency code', {
              n: index + 1,
            })}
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
          aria-label={t('ed.tableData.columnFooter', 'Column {n} footer', { n: index + 1 })}
          placeholder={t('ed.tableData.footer', 'Footer')}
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
          aria-label={t('ed.tableData.ruleCondition', 'Rule {n} condition', { n: index + 1 })}
          aria-invalid={problem !== null}
          className="h-8 font-mono text-xs"
          value={draft}
          placeholder={t('ed.tableData.qty10', 'qty > 10')}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={() => {
            if (!conditionProblem(draft)) onChange({ ...rule, when: draft.trim() });
          }}
        />
        <Button
          variant="ghost"
          size="icon"
          aria-label={t('ed.tableData.removeRule', 'Remove rule {n}', { n: index + 1 })}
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
          <label htmlFor={boldId}>{t('ed.tableData.bold', 'Bold')}</label>
        </span>
        <label className="flex items-center gap-1.5">
          {t('ed.tableData.text', 'Text')}
          <input
            type="color"
            aria-label={t('ed.tableData.ruleTextColour', 'Rule {n} text colour', { n: index + 1 })}
            className="h-7 w-10 rounded-sm border"
            value={style.color ?? '#000000'}
            onChange={(event) => restyle({ color: event.target.value })}
          />
        </label>
        <label className="flex items-center gap-1.5">
          {t('ed.tableData.shade', 'Shade')}
          <input
            type="color"
            aria-label={t('ed.tableData.ruleShade', 'Rule {n} shade', { n: index + 1 })}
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
    <section
      className="grid gap-4 border-t pt-3"
      aria-label={t('ed.tableData.tableData', 'Table data')}
    >
      <h3 className="font-medium">{t('ed.tableData.rowsFromData', 'Rows from data')}</h3>
      <div className="grid gap-1">
        <Label htmlFor={listId}>{t('ed.tableData.list', 'List')}</Label>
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
        <legend className="mb-1 text-sm font-semibold">
          {t('ed.tableData.columns', 'Columns')}
        </legend>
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
              {
                header: text(unused ?? t('ed.tableData.column', 'Column')),
                ...(unused && { path: unused }),
              },
            ]);
          }}
        >
          <Plus aria-hidden /> {t('ed.tableData.addColumn', 'Add column')}
        </Button>
      </fieldset>
      <div className="grid gap-1">
        <Label htmlFor={footerId}>{t('ed.tableData.footerRow', 'Footer row')}</Label>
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
          <option value="lastPage">{t('ed.tableData.onTheLastPage', 'On the last page')}</option>
          <option value="everyPage">{t('ed.tableData.onEveryPage', 'On every page')}</option>
          <option value="none">{t('ed.tableData.hidden', 'Hidden')}</option>
        </NativeSelect>
      </div>
      <fieldset className="grid gap-2">
        <legend className="mb-1 text-sm font-semibold">
          {t('ed.tableData.columnsFromData', 'Columns from data')}
        </legend>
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
          <Label htmlFor={dynamicId}>
            {t('ed.tableData.aColumnForEach', 'A column for each item of a list')}
          </Label>
        </div>
        {from && (
          <div className="grid grid-cols-2 gap-1">
            <NativeSelect
              aria-label={t('ed.tableData.columnsList', 'Columns list')}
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
              aria-label={t('ed.tableData.columnHeaderField', 'Column header field')}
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
              aria-label={t('ed.tableData.rowValuesList', 'Row values list')}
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
              aria-label={t('ed.tableData.columnsGoAfter', 'Columns go after')}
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
              <option value="">{t('ed.tableData.atTheEnd', 'At the end')}</option>
              {block.columns
                .filter((c) => c.path)
                .map((c) => (
                  <option key={c.path} value={c.path}>
                    {t('ed.tableData.after', 'After {path}', { path: c.path ?? '' })}
                  </option>
                ))}
            </NativeSelect>
          </div>
        )}
      </fieldset>
      <fieldset className="grid gap-2">
        <legend className="mb-1 text-sm font-semibold">
          {t('ed.tableData.rowStyles', 'Row styles')}
        </legend>
        <p className="text-xs text-fg-muted">
          {t(
            'ed.tableData.whenARowS',
            "When a row's condition holds, it takes the style. Conditions read the row's fields.",
          )}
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
          <Plus aria-hidden /> {t('ed.tableData.addRowStyle', 'Add row style')}
        </Button>
      </fieldset>
    </section>
  );
}

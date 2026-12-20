// The form-fill form (docs/design/data.md, "Form-fill pages"; adr/0163): drawn from `formFromSchema`,
// with inputs for values, a table for a list of rows, and groups for objects. Problems from `validateData`
// show at their fields. Used by the studio's fill page and the public form page.
import {
  concretePath,
  type DataSchemaNode,
  type FormField,
  type JsonValue,
  validateData,
} from '@pageloom/core';
import { Button, Checkbox, cn, Input, Label, NativeSelect, useScrollStop } from '@pageloom/ui';
import { Plus, Trash2 } from 'lucide-react';
import { createContext, type ReactNode, useContext, useId, useRef } from 'react';
import { t } from '../i18n';
import { appendAt, getAt, removeAt, setAt } from './form-data';

export interface FormProblem {
  path?: string;
  message: string;
}

interface Shared {
  value: JsonValue;
  onChange(value: JsonValue): void;
  problems: ReadonlyMap<string, string[]>;
}

const FormContext = createContext<Shared | null>(null);
const useShared = () => useContext(FormContext) as Shared;

type Group = Extract<FormField, { kind: 'group' }>;
type List = Extract<FormField, { kind: 'list' }>;
type Scalar = Exclude<FormField, Group | List>;

const isScalar = (field: FormField): field is Scalar =>
  field.kind !== 'group' && field.kind !== 'list';

/** A new item for a list: an object for rows, else nothing yet. */
const newItem = (item: FormField): JsonValue => (item.kind === 'group' ? {} : '');

function Problems({ id, messages }: { id: string; messages: string[] | undefined }) {
  if (!messages?.length) return null;
  return (
    <p id={id} className="text-xs text-danger">
      {messages.join(' ')}
    </p>
  );
}

/** One value's input; `label` is shown, or only named for a cell of a table. */
function ScalarInput({
  field,
  path,
  label,
  cell = false,
}: {
  field: Scalar;
  path: string;
  label: string;
  cell?: boolean;
}) {
  const { value, onChange, problems } = useShared();
  const id = useId();
  const current = getAt(value, path);
  const messages = problems.get(path);
  const problemId = `${id}-problem`;
  const helpId = `${id}-help`;
  const described =
    [messages?.length ? problemId : '', field.help && !cell ? helpId : '']
      .filter(Boolean)
      .join(' ') || undefined;
  const set = (next: JsonValue | undefined) => onChange(setAt(value, path, next));
  const common = {
    id,
    'aria-invalid': messages?.length ? true : undefined,
    'aria-describedby': described,
    'aria-required': field.required || undefined,
    ...(cell && { 'aria-label': label }),
  } as const;
  let input: React.ReactNode;
  if (field.kind === 'boolean') {
    input = (
      <Checkbox
        {...common}
        checked={current === true}
        onCheckedChange={(checked) => set(checked === true)}
      />
    );
  } else if (field.kind === 'choice') {
    const index = field.options.indexOf(current as never);
    input = (
      <NativeSelect
        {...common}
        value={index < 0 ? '' : String(index)}
        onChange={(event) =>
          set(event.target.value === '' ? undefined : field.options[Number(event.target.value)])
        }
      >
        <option value="">
          {field.required ? t('formFill.choose', 'Choose…') : t('formFill.none', 'None')}
        </option>
        {field.options.map((option, i) => (
          <option key={JSON.stringify(option)} value={i}>
            {String(option)}
          </option>
        ))}
      </NativeSelect>
    );
  } else if (field.kind === 'number') {
    input = (
      <Input
        {...common}
        inputMode="decimal"
        className={cn(cell && 'text-end')}
        value={current === undefined || current === null ? '' : String(current)}
        onChange={(event) => {
          const text = event.target.value.trim();
          if (text === '') return set(undefined);
          const number = Number(text);
          // Not a number yet: kept as typed, so the check says what is wrong.
          set(Number.isFinite(number) && /^-?\d*\.?\d*(e-?\d+)?$/i.test(text) ? number : text);
        }}
      />
    );
  } else {
    const text = typeof current === 'string' ? current : current == null ? '' : String(current);
    // A cleared optional text stays an empty string, so a template that shows it still renders.
    const change = (next: string) =>
      set(next === '' ? (field.required || field.format ? undefined : '') : next);
    input =
      field.multiline && !cell ? (
        <textarea
          {...common}
          rows={3}
          maxLength={field.maxLength}
          className="w-full rounded-md border bg-surface px-3 py-2 text-sm"
          value={text}
          onChange={(event) => change(event.target.value)}
        />
      ) : (
        <Input
          {...common}
          type={field.format === 'email' ? 'email' : field.format === 'date' ? 'date' : 'text'}
          placeholder={field.format === 'date-time' ? '2026-12-31T09:30:00Z' : undefined}
          maxLength={field.maxLength}
          value={text}
          onChange={(event) => change(event.target.value)}
        />
      );
  }
  if (cell) {
    return (
      <div className="grid gap-1">
        {input}
        <Problems id={problemId} messages={messages} />
      </div>
    );
  }
  return (
    <div
      className={cn('grid gap-1.5', field.kind === 'boolean' && 'flex items-center gap-2')}
      data-field={path}
    >
      {field.kind === 'boolean' ? (
        <>
          {input}
          <Label htmlFor={id}>{label}</Label>
        </>
      ) : (
        <>
          <Label htmlFor={id}>
            {label}
            {field.required ? null : (
              <span className="font-normal text-fg-muted">
                {' '}
                {t('formFill.optional', '(optional)')}
              </span>
            )}
          </Label>
          {input}
        </>
      )}
      {field.help ? (
        <p id={helpId} className="text-xs text-fg-muted">
          {field.help}
        </p>
      ) : null}
      <Problems id={problemId} messages={messages} />
    </div>
  );
}

function ListInput({ field, path }: { field: List; path: string }) {
  const { value, onChange, problems } = useShared();
  const items = getAt(value, path);
  const rows = Array.isArray(items) ? items : [];
  const headingId = useId();
  const messages = problems.get(path);
  const full = field.maxItems !== undefined && rows.length >= field.maxItems;
  const item = field.item;
  const columns: Scalar[] | null =
    item.kind === 'group' && item.fields.every(isScalar) ? (item.fields as Scalar[]) : null;
  const add = (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="justify-self-start"
      disabled={full}
      onClick={() => onChange(appendAt(value, path, newItem(item)))}
    >
      <Plus /> {columns ? t('formFill.addRow', 'Add a row') : t('formFill.addItem', 'Add an item')}
    </Button>
  );
  const remove = (index: number) => (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label={`Remove ${field.label.toLowerCase()} ${index + 1}`}
      onClick={() => onChange(removeAt(value, path, index))}
    >
      <Trash2 />
    </Button>
  );
  return (
    <section className="grid gap-2" aria-labelledby={headingId} data-field={path}>
      <h3 id={headingId} className="text-sm font-medium">
        {field.label}
      </h3>
      {columns ? (
        <ScrollBox>
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr>
                {columns.map((column) => (
                  <th key={column.name} scope="col" className="px-1 pb-1 text-start font-medium">
                    {column.label}
                  </th>
                ))}
                <th>
                  <span className="sr-only">{t('formFill.remove', 'Remove')}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((_, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: rows are positions in the list.
                <tr key={index}>
                  {columns.map((column) => (
                    <td key={column.name} className="px-1 py-0.5 align-top">
                      <ScalarInput
                        field={column}
                        cell
                        path={concretePath(`${path}[].${column.name}`, [index])}
                        label={`${column.label}, row ${index + 1}`}
                      />
                    </td>
                  ))}
                  <td className="w-9 align-top">{remove(index)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollBox>
      ) : (
        <ol className="grid gap-2">
          {rows.map((_, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: items are positions in the list.
            <li key={index} className="flex items-start gap-2 rounded-md border p-2">
              <div className="min-w-0 flex-1">
                <FieldInput
                  field={item}
                  path={`${path}[${index}]`}
                  label={`${field.label} ${index + 1}`}
                />
              </div>
              {remove(index)}
            </li>
          ))}
        </ol>
      )}
      {rows.length === 0 ? (
        <p className="text-xs text-fg-muted">{t('formFill.noneYet', 'None yet.')}</p>
      ) : null}
      {add}
      <Problems id={`${headingId}-problem`} messages={messages} />
    </section>
  );
}

function FieldInput({ field, path, label }: { field: FormField; path: string; label: string }) {
  const { problems } = useShared();
  if (field.kind === 'list') return <ListInput field={field} path={path} />;
  if (field.kind === 'group') {
    return (
      <fieldset className="grid gap-3 rounded-md border p-3" data-field={path}>
        <legend className="px-1 text-sm font-medium">{label}</legend>
        {field.fields.map((child) => (
          <FieldInput
            key={child.name}
            field={child}
            path={path ? `${path}.${child.name}` : child.name}
            label={child.label}
          />
        ))}
        <Problems id={`${path}-problem`} messages={problems.get(path)} />
      </fieldset>
    );
  }
  return <ScalarInput field={field} path={path} label={label} />;
}

/** The schema's problems with paths as the form names them (`$` is the record itself). */
export function formProblems(schema: DataSchemaNode | undefined, data: JsonValue): FormProblem[] {
  return validateData(schema, data).errors.map((problem) => ({
    message: problem.message,
    ...(problem.path && problem.path !== '$' && { path: problem.path }),
  }));
}

/** Problems by data path; ones without a path are the record's own. */
export function problemsByPath(problems: readonly FormProblem[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const problem of problems) {
    const path = problem.path ?? '';
    out.set(path, [...(out.get(path) ?? []), problem.message]);
  }
  return out;
}

export function FormFill({
  form,
  value,
  onChange,
  problems,
}: {
  form: Group;
  value: JsonValue;
  onChange(value: JsonValue): void;
  problems: readonly FormProblem[];
}) {
  const byPath = problemsByPath(problems);
  return (
    <FormContext.Provider value={{ value, onChange, problems: byPath }}>
      <div className="grid gap-4">
        {form.fields.map((field) => (
          <FieldInput key={field.name} field={field} path={field.name} label={field.label} />
        ))}
        {form.fields.length === 0 ? (
          <p className="text-sm text-fg-muted">
            {t('formFill.thisTemplateAsksFor', 'This template asks for no data.')}
          </p>
        ) : null}
      </div>
    </FormContext.Provider>
  );
}

/** A box that scrolls sideways when a list's columns are wider than the form, reachable by Tab then. */
function ScrollBox({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  return (
    <div ref={box} tabIndex={useScrollStop(box)} className="overflow-x-auto">
      {children}
    </div>
  );
}

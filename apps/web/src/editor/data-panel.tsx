// The Data tab's editors (build item 4.7): the data schema as fields with their rules, the sample data
// with the problems the API would report for it, and the template's calculations with their values.
import {
  calculationProblem,
  type DataSchemaNode,
  type JsonObject,
  setTemplateData,
  validateData,
} from '@pageloom/core';
import { Button, Checkbox, Input, NativeSelect } from '@pageloom/ui';
import { Plus, Trash2 } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { announce } from './a11y';
import {
  calculationValues,
  changeKind,
  type FieldKind,
  type FieldPath,
  fieldsOf,
  freshName,
  isRequired,
  kindOf,
  nodeAt,
  removeField,
  renameField,
  schemaFromSample,
  setField,
  setRequired,
} from './data-model';
import { useEditor } from './store';

const KINDS: { kind: FieldKind; label: string }[] = [
  { kind: 'string', label: 'Text' },
  { kind: 'number', label: 'Number' },
  { kind: 'integer', label: 'Whole number' },
  { kind: 'boolean', label: 'Yes or no' },
  { kind: 'object', label: 'Group' },
  { kind: 'array', label: 'List of groups' },
  { kind: 'list', label: 'List of values' },
];

const EMPTY: DataSchemaNode = { type: 'object', properties: {} };

function saveSchema(schema: DataSchemaNode) {
  return useEditor.getState().run((t) => setTemplateData(t, { dataSchema: schema }), 'schema');
}

/** The data schema as a tree of fields. */
export function SchemaEditor() {
  const template = useEditor((state) => state.template);
  if (!template) return null;
  const schema = template.dataSchema ?? EMPTY;
  const fields = Object.keys(fieldsOf(schema));
  return (
    <section className="grid gap-2" aria-label="Data schema">
      <h3 className="text-sm font-semibold">Fields and rules</h3>
      {fields.length === 0 && (
        <p className="text-xs text-fg-muted">
          No schema yet: data is not checked. Make one from the sample data, or add fields.
        </p>
      )}
      <ul className="grid gap-1">
        {fields.map((name) => (
          <FieldRow key={name} schema={schema} path={[name]} />
        ))}
      </ul>
      <div className="flex flex-wrap gap-1">
        <Button
          variant="outline"
          size="sm"
          onClick={() => saveSchema(setField(schema, [freshName(schema)], { type: 'string' }))}
        >
          <Plus aria-hidden /> Add field
        </Button>
        {fields.length === 0 && template.sampleData && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              if (saveSchema(schemaFromSample(template.sampleData)))
                announce('Schema made from the sample data');
            }}
          >
            Make from sample data
          </Button>
        )}
      </div>
    </section>
  );
}

function FieldRow({ schema, path }: { schema: DataSchemaNode; path: FieldPath }) {
  const node = nodeAt(schema, path) as DataSchemaNode;
  const name = path.at(-1) as string;
  const label = path.join('.');
  const kind = kindOf(node);
  const requiredId = useId();
  const children = kind === 'object' || kind === 'array' ? Object.keys(fieldsOf(node)) : [];
  const set = (next: DataSchemaNode) => saveSchema(setField(schema, path, next));
  return (
    <li className="grid gap-1 rounded-md border p-1.5" aria-label={`Field ${label}`}>
      <div className="flex items-center gap-1">
        <Input
          aria-label={`Name of ${label}`}
          className="h-7 min-w-0 flex-1 font-mono text-xs"
          defaultValue={name}
          key={name}
          onBlur={(event) => {
            const to = event.target.value.trim();
            if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(to)) saveSchema(renameField(schema, path, to));
            else event.target.value = name;
          }}
        />
        <Button
          variant="ghost"
          size="icon"
          className="size-7"
          aria-label={`Remove ${label}`}
          onClick={() => saveSchema(removeField(schema, path))}
        >
          <Trash2 aria-hidden />
        </Button>
      </div>
      <div className="flex items-center gap-1">
        <NativeSelect
          aria-label={`Type of ${label}`}
          className="h-7 flex-1 text-xs"
          value={kind}
          onChange={(event) => set(changeKind(node, event.target.value as FieldKind))}
        >
          {KINDS.map((k) => (
            <option key={k.kind} value={k.kind}>
              {k.label}
            </option>
          ))}
        </NativeSelect>
        <Checkbox
          id={requiredId}
          aria-label={`${label} is required`}
          checked={isRequired(schema, path)}
          onCheckedChange={(on) => saveSchema(setRequired(schema, path, on === true))}
        />
        <label htmlFor={requiredId} className="text-xs">
          Required
        </label>
      </div>
      <details>
        <summary className="cursor-pointer text-xs text-fg-muted">Rules</summary>
        <Rules node={node} label={label} kind={kind} onChange={set} />
      </details>
      {children.length > 0 && (
        <ul className="ml-2 grid gap-1 border-l pl-2">
          {children.map((child) => (
            <FieldRow key={child} schema={schema} path={[...path, child]} />
          ))}
        </ul>
      )}
      {(kind === 'object' || kind === 'array') && (
        <Button
          variant="ghost"
          size="sm"
          className="w-fit text-xs"
          onClick={() =>
            saveSchema(setField(schema, [...path, freshName(node)], { type: 'string' }))
          }
        >
          <Plus aria-hidden /> Add field to {name}
        </Button>
      )}
    </li>
  );
}

type NumberKey =
  | 'minLength'
  | 'maxLength'
  | 'minimum'
  | 'maximum'
  | 'decimals'
  | 'minItems'
  | 'maxItems';

/** A field's rules, by kind: lengths, ranges, decimals, allowed values, row counts, unique values. */
function Rules({
  node,
  label,
  kind,
  onChange,
}: {
  node: DataSchemaNode;
  label: string;
  kind: FieldKind;
  onChange: (node: DataSchemaNode) => void;
}) {
  const put = (key: keyof DataSchemaNode, value: unknown) => {
    const next = { ...node } as Record<string, unknown>;
    if (value === undefined || value === '') delete next[key];
    else next[key] = value;
    onChange(next as DataSchemaNode);
  };
  const number = (key: NumberKey, text: string, whole = true) => (
    <div key={key} className="grid gap-0.5 text-xs">
      {text}
      <Input
        aria-label={`${text} of ${label}`}
        className="h-7 text-xs"
        inputMode="decimal"
        defaultValue={node[key] ?? ''}
        key={`${key}-${node[key] ?? ''}`}
        onBlur={(event) => {
          const raw = event.target.value.trim();
          const value = raw === '' ? undefined : Number(raw);
          if (
            value !== undefined &&
            (!Number.isFinite(value) || (whole && !Number.isInteger(value)) || (whole && value < 0))
          ) {
            event.target.value = String(node[key] ?? '');
            return;
          }
          if (value !== node[key]) put(key, value);
        }}
      />
    </div>
  );
  const itemFields = kind === 'array' ? Object.keys(fieldsOf(node)) : [];
  return (
    <div className="mt-1 grid grid-cols-2 gap-1">
      {kind === 'string' && [number('minLength', 'Shortest'), number('maxLength', 'Longest')]}
      {kind === 'string' && (
        <div className="col-span-2 grid gap-0.5 text-xs">
          Format
          <NativeSelect
            aria-label={`Format of ${label}`}
            className="h-7 text-xs"
            value={node.format ?? ''}
            onChange={(event) => put('format', event.target.value || undefined)}
          >
            <option value="">Any text</option>
            <option value="date">Date</option>
            <option value="date-time">Date and time</option>
            <option value="email">Email address</option>
            <option value="latex">Formula (LaTeX)</option>
            <option value="latex-chem">Chemistry (LaTeX)</option>
          </NativeSelect>
        </div>
      )}
      {(kind === 'number' || kind === 'integer') && [
        number('minimum', 'Smallest', false),
        number('maximum', 'Largest', false),
      ]}
      {kind === 'number' && number('decimals', 'Decimals at most')}
      {(kind === 'array' || kind === 'list') && [
        number('minItems', 'Fewest rows'),
        number('maxItems', 'Most rows'),
      ]}
      {(kind === 'array' || kind === 'list') && (
        <div className="col-span-2 grid gap-0.5 text-xs">
          Unique
          <NativeSelect
            aria-label={`Unique values in ${label}`}
            className="h-7 text-xs"
            value={node.uniqueBy ?? ''}
            onChange={(event) => put('uniqueBy', event.target.value || undefined)}
          >
            <option value="">Repeats allowed</option>
            {kind === 'list' && <option value=".">Every value differs</option>}
            {itemFields.map((field) => (
              <option key={field} value={field}>
                Every {field} differs
              </option>
            ))}
          </NativeSelect>
        </div>
      )}
      {(kind === 'string' || kind === 'integer' || kind === 'number') && (
        <div className="col-span-2 grid gap-0.5 text-xs">
          Allowed values (comma separated)
          <Input
            aria-label={`Allowed values of ${label}`}
            className="h-7 text-xs"
            defaultValue={(node.enum ?? []).join(', ')}
            key={`enum-${(node.enum ?? []).join(',')}`}
            onBlur={(event) => {
              const parts = event.target.value
                .split(',')
                .map((part) => part.trim())
                .filter(Boolean);
              const values = kind === 'string' ? parts : parts.map(Number);
              if (values.some((v) => typeof v === 'number' && !Number.isFinite(v))) return;
              put('enum', values.length ? values : undefined);
            }}
          />
        </div>
      )}
      <div className="col-span-2 grid gap-0.5 text-xs">
        Message when wrong
        <Input
          aria-label={`Message for ${label}`}
          className="h-7 text-xs"
          defaultValue={node.message ?? ''}
          key={`m-${node.message ?? ''}`}
          onBlur={(event) => put('message', event.target.value.trim() || undefined)}
        />
      </div>
    </div>
  );
}

/** The sample data as JSON, and the problems the API would report for it. */
export function SampleEditor() {
  const template = useEditor((state) => state.template);
  const run = useEditor((state) => state.run);
  const text = useMemo(
    () => JSON.stringify(template?.sampleData ?? {}, null, 2),
    [template?.sampleData],
  );
  const [draft, setDraft] = useState<{ base: string; value: string } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const problems = useMemo(
    () =>
      template?.dataSchema
        ? validateData(template.dataSchema, template.sampleData ?? {}).errors
        : [],
    [template?.dataSchema, template?.sampleData],
  );
  if (!template) return null;
  const value = draft && draft.base === text ? draft.value : text;
  const apply = () => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(value);
    } catch (error) {
      setProblem((error as Error).message);
      return;
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      setProblem('Sample data is an object, in braces.');
      return;
    }
    if (run((t) => setTemplateData(t, { sampleData: parsed as JsonObject }))) {
      setProblem(null);
      setDraft(null);
      announce('Sample data applied');
    }
  };
  return (
    <section className="grid gap-2" aria-label="Sample data">
      <h3 className="text-sm font-semibold">Sample data</h3>
      <textarea
        aria-label="Sample data JSON"
        spellCheck={false}
        className="h-48 w-full resize-y rounded-md border bg-surface p-2 font-mono text-xs"
        value={value}
        onChange={(event) => setDraft({ base: text, value: event.target.value })}
      />
      {problem && <p className="text-xs text-danger">{problem}</p>}
      <Button
        variant="outline"
        size="sm"
        className="w-fit"
        disabled={value === text}
        onClick={apply}
      >
        Apply sample data
      </Button>
      {template.dataSchema && (
        <div aria-live="polite">
          {problems.length === 0 ? (
            <p className="text-xs text-fg-muted" data-testid="data-ok">
              The sample data meets every rule.
            </p>
          ) : (
            <ul
              className="grid gap-0.5 text-xs"
              data-testid="data-problems"
              aria-label="Problems in the sample data"
            >
              {problems.map((p) => (
                <li key={`${p.path}-${p.code}`} data-code={p.code} data-path={p.path}>
                  <span className="font-mono">{p.path || '(data)'}</span>: {p.message}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

/** Named calculations, usable in any expression, with their values on the sample data. */
export function CalculationsEditor() {
  const template = useEditor((state) => state.template);
  const run = useEditor((state) => state.run);
  const [name, setName] = useState('');
  const [expression, setExpression] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const values = useMemo(() => (template ? calculationValues(template) : new Map()), [template]);
  if (!template) return null;
  const computed = template.computed ?? {};
  const save = (next: Record<string, string>) => run((t) => setTemplateData(t, { computed: next }));
  return (
    <section className="grid gap-2" aria-label="Calculations">
      <h3 className="text-sm font-semibold">Calculations</h3>
      <ul className="grid gap-1">
        {Object.entries(computed).map(([key, source]) => {
          const result = values.get(key);
          return (
            <li
              key={key}
              className="grid gap-0.5 rounded-md border p-1.5"
              aria-label={`Calculation ${key}`}
            >
              <div className="flex items-center gap-1">
                <span className="font-mono text-xs">{key} =</span>
                <Input
                  aria-label={`Expression of ${key}`}
                  className="h-7 min-w-0 flex-1 font-mono text-xs"
                  defaultValue={source}
                  key={source}
                  onBlur={(event) => {
                    const next = event.target.value.trim();
                    if (next === source) return;
                    if (calculationProblem(key, next)) {
                      event.target.value = source;
                      return;
                    }
                    save({ ...computed, [key]: next });
                  }}
                />
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-7"
                  aria-label={`Remove ${key}`}
                  onClick={() => {
                    const { [key]: _, ...rest } = computed;
                    save(rest);
                  }}
                >
                  <Trash2 aria-hidden />
                </Button>
              </div>
              {result && 'value' in result && (
                <p className="text-xs text-fg-muted" data-testid={`value-${key}`}>
                  = {result.value}
                </p>
              )}
              {result && 'problem' in result && (
                <p className="text-xs text-danger">{result.problem}</p>
              )}
            </li>
          );
        })}
      </ul>
      <div className="grid gap-1">
        <Input
          aria-label="New calculation name"
          placeholder="total"
          className="h-7 font-mono text-xs"
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <Input
          aria-label="New calculation expression"
          placeholder="subtotal + tax"
          className="h-7 font-mono text-xs"
          value={expression}
          onChange={(event) => setExpression(event.target.value)}
        />
        {problem && <p className="text-xs text-danger">{problem}</p>}
        <Button
          variant="outline"
          size="sm"
          className="w-fit"
          onClick={() => {
            const found =
              (Object.hasOwn(computed, name) && 'That name is taken.') ||
              calculationProblem(name, expression);
            if (found) {
              setProblem(found);
              return;
            }
            if (save({ ...computed, [name]: expression.trim() })) {
              setName('');
              setExpression('');
              setProblem(null);
            }
          }}
        >
          <Plus aria-hidden /> Add calculation
        </Button>
      </div>
    </section>
  );
}

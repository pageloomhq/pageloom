// The Data tab's editors (build item 4.7): the data schema as fields with their rules, the sample data
// with the problems the API would report for it, and the template's calculations with their values.
import {
  calculationProblem,
  type DataSchemaNode,
  type JsonObject,
  type JsonValue,
  type SampleSet,
  setTemplateData,
  validateData,
} from '@pageloom/core';
import { Button, Checkbox, Input, NativeSelect } from '@pageloom/ui';
import { Plus, Trash2 } from 'lucide-react';
import { lazy, Suspense, useId, useMemo, useState } from 'react';
import { getEngine } from '../engine/shared';
import { t } from '../i18n';
import { announce } from './a11y';
import {
  calculationValues,
  changeKind,
  type FieldKind,
  type FieldPath,
  fieldsOf,
  freshName,
  freshSetId,
  isRequired,
  kindOf,
  nodeAt,
  previewData,
  removeField,
  renameField,
  schemaFromSample,
  setField,
  setRequired,
} from './data-model';
import { relayoutPreview } from './pages';
import { useEditor } from './store';

const KINDS: { kind: FieldKind; label: string }[] = [
  { kind: 'string', label: t('ed.dataPanel.text', 'Text') },
  { kind: 'number', label: t('ed.dataPanel.number', 'Number') },
  { kind: 'integer', label: t('ed.dataPanel.wholeNumber', 'Whole number') },
  { kind: 'boolean', label: t('ed.dataPanel.yesOrNo', 'Yes or no') },
  { kind: 'object', label: t('ed.dataPanel.group', 'Group') },
  { kind: 'array', label: t('ed.dataPanel.listOfGroups', 'List of groups') },
  { kind: 'list', label: t('ed.dataPanel.listOfValues', 'List of values') },
];

// The pattern rule (presets, custom patterns, a box to try values) loads with the first text field shown.
const PatternRule = lazy(() =>
  import('./pattern-rule').then((module) => ({ default: module.PatternRule })),
);

const EMPTY: DataSchemaNode = { type: 'object', properties: {} };

function saveSchema(schema: DataSchemaNode) {
  return useEditor.getState().run((t) => setTemplateData(t, { dataSchema: schema }), 'schema');
}

/** The data schema as a tree of fields. */
function SchemaEditor() {
  const template = useEditor((state) => state.template);
  if (!template) return null;
  const schema = template.dataSchema ?? EMPTY;
  const fields = Object.keys(fieldsOf(schema));
  return (
    <section className="grid gap-2" aria-label={t('ed.dataPanel.dataSchema', 'Data schema')}>
      <h3 className="text-sm font-semibold">
        {t('ed.dataPanel.fieldsAndRules', 'Fields and rules')}
      </h3>
      {fields.length === 0 && (
        <p className="text-xs text-fg-muted">
          {t(
            'ed.dataPanel.noSchemaYetData',
            'No schema yet: data is not checked. Make one from the sample data, or add fields.',
          )}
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
          <Plus aria-hidden /> {t('ed.dataPanel.addField', 'Add field')}
        </Button>
        {fields.length === 0 && template.sampleData && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              if (saveSchema(schemaFromSample(template.sampleData)))
                announce(t('ed.dataPanel.schemaMadeFromThe', 'Schema made from the sample data'));
            }}
          >
            {t('ed.dataPanel.makeFromSampleData', 'Make from sample data')}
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
          aria-label={t('ed.dataPanel.nameOf', 'Name of {label}', { label })}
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
          aria-label={t('ed.dataPanel.remove', 'Remove {label}', { label })}
          onClick={() => saveSchema(removeField(schema, path))}
        >
          <Trash2 aria-hidden />
        </Button>
      </div>
      <div className="flex items-center gap-1">
        <NativeSelect
          aria-label={t('ed.dataPanel.typeOf', 'Type of {label}', { label })}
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
          {t('ed.dataPanel.required', 'Required')}
        </label>
      </div>
      <details>
        <summary className="cursor-pointer text-xs text-fg-muted">
          {t('ed.dataPanel.rules', 'Rules')}
        </summary>
        <Rules node={node} label={label} kind={kind} onChange={set} />
      </details>
      {children.length > 0 && (
        <ul className="ms-2 grid gap-1 border-l ps-2">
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
          <Plus aria-hidden /> {t('ed.dataPanel.addFieldTo', 'Add field to {name}', { name })}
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
      {kind === 'string' && [
        number('minLength', t('ed.dataPanel.shortest', 'Shortest')),
        number('maxLength', t('ed.dataPanel.longest', 'Longest')),
      ]}
      {kind === 'string' && (
        <div className="col-span-2 grid gap-0.5 text-xs">
          {t('ed.dataPanel.format', 'Format')}
          <NativeSelect
            aria-label={t('ed.dataPanel.formatOf', 'Format of {label}', { label })}
            className="h-7 text-xs"
            value={node.format ?? ''}
            onChange={(event) => put('format', event.target.value || undefined)}
          >
            <option value="">{t('ed.dataPanel.anyText', 'Any text')}</option>
            <option value="date">{t('ed.dataPanel.date', 'Date')}</option>
            <option value="date-time">{t('ed.dataPanel.dateAndTime', 'Date and time')}</option>
            <option value="email">{t('ed.dataPanel.emailAddress', 'Email address')}</option>
            <option value="latex">{t('ed.dataPanel.formulaLatex', 'Formula (LaTeX)')}</option>
            <option value="latex-chem">
              {t('ed.dataPanel.chemistryLatex', 'Chemistry (LaTeX)')}
            </option>
          </NativeSelect>
        </div>
      )}
      {kind === 'string' && (
        <Suspense fallback={null}>
          <PatternRule node={node} label={label} onChange={onChange} />
        </Suspense>
      )}
      {(kind === 'number' || kind === 'integer') && [
        number('minimum', t('ed.dataPanel.smallest', 'Smallest'), false),
        number('maximum', t('ed.dataPanel.largest', 'Largest'), false),
      ]}
      {kind === 'number' &&
        number('decimals', t('ed.dataPanel.decimalsAtMost', 'Decimals at most'))}
      {(kind === 'array' || kind === 'list') && [
        number('minItems', t('ed.dataPanel.fewestRows', 'Fewest rows')),
        number('maxItems', t('ed.dataPanel.mostRows', 'Most rows')),
      ]}
      {(kind === 'array' || kind === 'list') && (
        <div className="col-span-2 grid gap-0.5 text-xs">
          {t('ed.dataPanel.unique', 'Unique')}
          <NativeSelect
            aria-label={t('ed.dataPanel.uniqueValuesIn', 'Unique values in {label}', { label })}
            className="h-7 text-xs"
            value={node.uniqueBy ?? ''}
            onChange={(event) => put('uniqueBy', event.target.value || undefined)}
          >
            <option value="">{t('ed.dataPanel.repeatsAllowed', 'Repeats allowed')}</option>
            {kind === 'list' && (
              <option value=".">
                {t('ed.dataPanel.everyValueDiffers', 'Every value differs')}
              </option>
            )}
            {itemFields.map((field) => (
              <option key={field} value={field}>
                {t('ed.dataPanel.everyDiffers', 'Every {field} differs', { field })}
              </option>
            ))}
          </NativeSelect>
        </div>
      )}
      {(kind === 'string' || kind === 'integer' || kind === 'number') && (
        <div className="col-span-2 grid gap-0.5 text-xs">
          {t('ed.dataPanel.allowedValuesCommaSeparated', 'Allowed values (comma separated)')}
          <Input
            aria-label={t('ed.dataPanel.allowedValuesOf', 'Allowed values of {label}', { label })}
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
        {t('ed.dataPanel.messageWhenWrong', 'Message when wrong')}
        <Input
          aria-label={t('ed.dataPanel.messageFor', 'Message for {label}', { label })}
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
function SampleEditor() {
  const template = useEditor((state) => state.template);
  const run = useEditor((state) => state.run);
  const chosen = useEditor((state) => state.dataSet);
  const setDataSet = useEditor((state) => state.setDataSet);
  const pickId = useId();
  const sets = template?.sampleSets ?? [];
  const current = sets.find((set) => set.id === chosen);
  const data = current ? current.data : template?.sampleData;
  const text = useMemo(() => JSON.stringify(data ?? {}, null, 2), [data]);
  const [draft, setDraft] = useState<{ base: string; value: string } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const problems = useMemo(
    () => (template?.dataSchema ? validateData(template.dataSchema, data ?? {}).errors : []),
    [template?.dataSchema, data],
  );
  if (!template) return null;
  const value = draft && draft.base === text ? draft.value : text;
  const saveSets = (next: SampleSet[]) => run((t) => setTemplateData(t, { sampleSets: next }));
  const apply = () => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(value);
    } catch (error) {
      setProblem((error as Error).message);
      return;
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      setProblem(t('ed.dataPanel.sampleDataIsAn', 'Sample data is an object, in braces.'));
      return;
    }
    const done = current
      ? saveSets(
          sets.map((set) => (set.id === current.id ? { ...set, data: parsed as JsonObject } : set)),
        )
      : run((t) => setTemplateData(t, { sampleData: parsed as JsonObject }));
    if (done) {
      setProblem(null);
      setDraft(null);
      announce(t('ed.dataPanel.sampleDataApplied', 'Sample data applied'));
    }
  };
  return (
    <section className="grid gap-2" aria-label={t('ed.dataPanel.sampleData', 'Sample data')}>
      <h3 className="text-sm font-semibold">{t('ed.dataPanel.sampleData', 'Sample data')}</h3>
      <div className="grid gap-1">
        <label htmlFor={pickId} className="text-xs">
          {t('ed.dataPanel.previewWith', 'Preview with')}
        </label>
        <NativeSelect
          id={pickId}
          className="h-7 text-xs"
          value={current?.id ?? ''}
          onChange={(event) => setDataSet(event.target.value || null)}
        >
          <option value="">{t('ed.dataPanel.defaultSample', 'Default sample')}</option>
          {sets.map((set) => (
            <option key={set.id} value={set.id}>
              {set.name}
            </option>
          ))}
        </NativeSelect>
        <div className="flex flex-wrap gap-1">
          <Button
            variant="outline"
            size="sm"
            disabled={sets.length >= 20}
            onClick={() => {
              const id = freshSetId(template);
              const name = t('ed.dataPanel.set', 'Set {count}', { count: sets.length + 1 });
              if (saveSets([...sets, { id, name, data: (data ?? {}) as JsonObject }])) {
                setDataSet(id);
                announce(`${name} made from the data shown`);
              }
            }}
          >
            <Plus aria-hidden /> {t('ed.dataPanel.newSet', 'New set')}
          </Button>
          {current && (
            <>
              <Input
                aria-label={t('ed.dataPanel.setName', 'Set name')}
                className="h-8 w-28 text-xs"
                defaultValue={current.name}
                key={current.id + current.name}
                onBlur={(event) => {
                  const name = event.target.value.trim();
                  if (name && name !== current.name)
                    saveSets(sets.map((set) => (set.id === current.id ? { ...set, name } : set)));
                  else event.target.value = current.name;
                }}
              />
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  if (saveSets(sets.filter((set) => set.id !== current.id))) setDataSet(null);
                }}
              >
                <Trash2 aria-hidden /> {t('ed.dataPanel.deleteSet', 'Delete set')}
              </Button>
            </>
          )}
        </div>
      </div>
      <textarea
        aria-label={t('ed.dataPanel.sampleDataJson', 'Sample data JSON')}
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
        {t('ed.dataPanel.applySampleData', 'Apply sample data')}
      </Button>
      {template.dataSchema && (
        <div aria-live="polite">
          {problems.length === 0 ? (
            <p className="text-xs text-fg-muted" data-testid="data-ok">
              {t('ed.dataPanel.theSampleDataMeets', 'The sample data meets every rule.')}
            </p>
          ) : (
            <ul
              className="grid gap-0.5 text-xs"
              data-testid="data-problems"
              aria-label={t('ed.dataPanel.problemsInTheSample', 'Problems in the sample data')}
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
      <CheckSets />
    </section>
  );
}

interface SetResult {
  id: string;
  name: string;
  problems: number;
  pages?: number;
  error?: string;
}

/**
 * Every sample set as a test case: its data checked against the schema, then laid out by the
 * preview's engine. Problems and page counts per set.
 */
function CheckSets() {
  const template = useEditor((state) => state.template);
  const [results, setResults] = useState<SetResult[] | null>(null);
  const [busy, setBusy] = useState(false);
  if (!template) return null;
  const check = async () => {
    setBusy(true);
    const all = [
      {
        id: '',
        name: t('ed.dataPanel.defaultSample', 'Default sample'),
        data: template.sampleData ?? {},
      },
      ...(template.sampleSets ?? []),
    ];
    const found: SetResult[] = [];
    try {
      for (const set of all) {
        const errors = template.dataSchema
          ? validateData(template.dataSchema, set.data).errors
          : [];
        const result: SetResult = { id: set.id, name: set.name, problems: errors.length };
        if (errors.length === 0) {
          try {
            const laid = await getEngine().layout(template, set.data as JsonValue);
            result.pages = laid.pages.length;
          } catch (error) {
            result.error = (error as Error).message;
          }
        }
        found.push(result);
      }
    } finally {
      // The checks took the worker's place: the preview lays out again.
      relayoutPreview();
      setBusy(false);
    }
    setResults(found);
    const failing = found.filter((r) => r.problems || r.error).length;
    announce(
      failing
        ? `${failing} of ${found.length} sets have problems`
        : t('ed.dataPanel.allSetsPass', 'All {count} sets pass', { count: found.length }),
    );
  };
  return (
    <div className="grid gap-1">
      <Button variant="outline" size="sm" className="w-fit" disabled={busy} onClick={check}>
        {t('ed.dataPanel.checkEverySet', 'Check every set')}
      </Button>
      {results && (
        <table
          className="text-xs"
          aria-label={t('ed.dataPanel.sampleSetResults', 'Sample set results')}
          data-testid="set-results"
        >
          <tbody>
            {results.map((r) => (
              <tr key={r.id || 'default'} data-set={r.id || 'default'}>
                <th scope="row" className="pe-2 text-left font-normal">
                  {r.name}
                </th>
                <td className={r.problems || r.error ? 'text-danger' : 'text-fg-muted'}>
                  {r.problems
                    ? `${r.problems} ${r.problems === 1 ? 'problem' : 'problems'}`
                    : r.error
                      ? r.error
                      : `${r.pages} ${r.pages === 1 ? 'page' : 'pages'}`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

/** Named calculations, usable in any expression, with their values on the sample data. */
function CalculationsEditor() {
  const template = useEditor((state) => state.template);
  const run = useEditor((state) => state.run);
  const [name, setName] = useState('');
  const [expression, setExpression] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const dataSet = useEditor((state) => state.dataSet);
  const values = useMemo(
    () => (template ? calculationValues(template, previewData(template, dataSet)) : new Map()),
    [template, dataSet],
  );
  if (!template) return null;
  const computed = template.computed ?? {};
  const save = (next: Record<string, string>) => run((t) => setTemplateData(t, { computed: next }));
  return (
    <section className="grid gap-2" aria-label={t('ed.dataPanel.calculations', 'Calculations')}>
      <h3 className="text-sm font-semibold">{t('ed.dataPanel.calculations', 'Calculations')}</h3>
      <ul className="grid gap-1">
        {Object.entries(computed).map(([key, source]) => {
          const result = values.get(key);
          return (
            <li
              key={key}
              className="grid gap-0.5 rounded-md border p-1.5"
              aria-label={t('ed.dataPanel.calculation', 'Calculation {key}', { key })}
            >
              <div className="flex items-center gap-1">
                <span className="font-mono text-xs">{key} =</span>
                <Input
                  aria-label={t('ed.dataPanel.expressionOf', 'Expression of {key}', { key })}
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
                  aria-label={t('ed.dataPanel.remove2', 'Remove {key}', { key })}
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
          aria-label={t('ed.dataPanel.newCalculationName', 'New calculation name')}
          placeholder={t('ed.dataPanel.total', 'total')}
          className="h-7 font-mono text-xs"
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <Input
          aria-label={t('ed.dataPanel.newCalculationExpression', 'New calculation expression')}
          placeholder={t('ed.dataPanel.subtotalTax', 'subtotal + tax')}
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
              (Object.hasOwn(computed, name) &&
                t('ed.dataPanel.thatNameIsTaken', 'That name is taken.')) ||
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
          <Plus aria-hidden /> {t('ed.dataPanel.addCalculation', 'Add calculation')}
        </Button>
      </div>
    </section>
  );
}

export default function DataEditors() {
  return (
    <>
      <SampleEditor />
      <SchemaEditor />
      <CalculationsEditor />
    </>
  );
}

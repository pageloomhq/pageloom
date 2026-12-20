// Properties of a chart (adr/0178): its kind, the list it draws and the fields of each item, a title
// and what a screen reader says of it.
import { type Block, type JsonObject, updateBlock } from '@pageloom/core';
import { Input, Label, NativeSelect } from '@pageloom/ui';
import { useId } from 'react';
import { t } from '../i18n';
import { useEditor } from './store';

type ChartBlock = Extract<Block, { t: 'chart' }>;

const KINDS = () =>
  [
    ['bar', t('ed.chart.bar', 'Bars')],
    ['line', t('ed.chart.line', 'Lines')],
    ['pie', t('ed.chart.pie', 'Pie')],
    ['progress', t('ed.chart.progress', 'Progress bar')],
    ['sparkline', t('ed.chart.sparkline', 'Sparkline')],
    ['rating', t('ed.chart.rating', 'Star rating')],
    ['kpi', t('ed.chart.kpi', 'Key figure')],
  ] as const;

/** Kinds that show one number rather than a list (adr/0179). */
const ONE_NUMBER = new Set(['progress', 'rating', 'kpi']);

export function ChartProperties({ block }: { block: ChartBlock }) {
  const run = useEditor((state) => state.run);
  const id = useId();
  const props = (block.props ?? {}) as JsonObject;
  const set = (change: Record<string, unknown>) =>
    run((template) => updateBlock(template, { id: block.id, set: change }));
  const setProp = (key: string, value: JsonObject[string] | undefined) => {
    const next: JsonObject = { ...props };
    if (value === undefined) delete next[key];
    else next[key] = value;
    set({ props: next });
  };
  const textProp = (key: string, label: string, fallback = '') => (
    <div className="grid gap-1">
      <Label htmlFor={`${id}-${key}`}>{label}</Label>
      <Input
        id={`${id}-${key}`}
        key={`${key}-${block.id}`}
        defaultValue={typeof props[key] === 'string' ? (props[key] as string) : fallback}
        onBlur={(event) => {
          const value = event.target.value.trim();
          if (value !== (props[key] ?? fallback)) setProp(key, value || undefined);
        }}
      />
    </div>
  );
  const values = Array.isArray(props.values) ? (props.values as string[]) : ['value'];
  return (
    <div className="grid gap-3" data-testid="chart-properties">
      <div className="grid gap-1">
        <Label htmlFor={`${id}-kind`}>{t('ed.chart.kind', 'Kind')}</Label>
        <NativeSelect
          id={`${id}-kind`}
          value={block.kind}
          onChange={(event) => set({ kind: event.target.value })}
        >
          {KINDS().map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="grid gap-1">
        <Label htmlFor={`${id}-binding`}>
          {ONE_NUMBER.has(block.kind)
            ? t('ed.chart.number', 'Number in the data')
            : t('ed.chart.list', 'List in the data')}
        </Label>
        <Input
          id={`${id}-binding`}
          key={`binding-${block.id}`}
          defaultValue={block.binding}
          onBlur={(event) => {
            const value = event.target.value.trim();
            if (value && value !== block.binding) set({ binding: value });
          }}
        />
      </div>
      {!ONE_NUMBER.has(block.kind) &&
        block.kind !== 'sparkline' &&
        textProp('label', t('ed.chart.labelField', 'Field that names each item'), 'label')}
      {block.kind === 'kpi' && textProp('compare', t('ed.chart.compare', 'Number to compare with'))}
      <div className={ONE_NUMBER.has(block.kind) ? 'hidden' : 'grid gap-1'}>
        <Label htmlFor={`${id}-values`}>
          {t('ed.chart.valueFields', 'Fields with the numbers, one per line')}
        </Label>
        <textarea
          id={`${id}-values`}
          key={`values-${block.id}`}
          className="min-h-16 rounded-md border bg-surface p-2 text-sm"
          defaultValue={values.join('\n')}
          onBlur={(event) => {
            const next = event.target.value
              .split('\n')
              .map((line) => line.trim())
              .filter(Boolean)
              .slice(0, 8);
            if (next.length > 0 && next.join('\n') !== values.join('\n')) setProp('values', next);
          }}
        />
      </div>
      {textProp('title', t('ed.chart.title', 'Title'))}
      {textProp('alt', t('ed.chart.alt', 'Description for screen readers'))}
    </div>
  );
}

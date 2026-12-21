// Properties of a form field or signature field (adr/0176): the data field it starts from and is named
// by, what it is called for screen readers, its kind, choices and rules.
import { type Block, updateBlock } from '@pageloom/core';
import { Checkbox, Input, Label, NativeSelect } from '@pageloom/ui';
import { useId } from 'react';
import { t } from '../i18n';
import { useEditor } from './store';

type FieldBlock = Extract<Block, { t: 'formField' | 'signature' }>;

const KINDS = () =>
  [
    ['text', t('ed.field.kindText', 'One line of text')],
    ['multiline', t('ed.field.kindMultiline', 'Several lines of text')],
    ['checkbox', t('ed.field.kindCheckbox', 'Check box')],
    ['choice', t('ed.field.kindChoice', 'Choice from a list')],
    ['radio', t('ed.field.kindRadio', 'Radio buttons')],
  ] as const;

export function FieldProperties({ block }: { block: FieldBlock }) {
  const run = useEditor((state) => state.run);
  const id = useId();
  const set = (change: Record<string, unknown>) => {
    const unset = Object.keys(change).filter((key) => change[key] === undefined);
    const kept = Object.fromEntries(Object.entries(change).filter(([, v]) => v !== undefined));
    run((template) => updateBlock(template, { id: block.id, set: kept, unset }));
  };
  const kind = block.t === 'signature' ? 'signature' : (block.kind ?? 'text');
  return (
    <div className="grid gap-3" data-testid="field-properties">
      <div className="grid gap-1">
        <Label htmlFor={`${id}-field`}>{t('ed.field.dataField', 'Data field')}</Label>
        <Input
          id={`${id}-field`}
          key={`field-${block.id}`}
          defaultValue={block.field}
          onBlur={(event) => {
            const value = event.target.value.trim();
            if (value && value !== block.field) set({ field: value });
          }}
        />
      </div>
      <div className="grid gap-1">
        <Label htmlFor={`${id}-label`}>{t('ed.field.label', 'Label for screen readers')}</Label>
        <Input
          id={`${id}-label`}
          key={`label-${block.id}`}
          defaultValue={block.label ?? ''}
          onBlur={(event) => {
            const value = event.target.value.trim();
            if (value !== (block.label ?? '')) set({ label: value || undefined });
          }}
        />
      </div>
      {kind !== 'signature' && (
        <div className="grid gap-1">
          <Label htmlFor={`${id}-kind`}>{t('ed.field.kind', 'Kind')}</Label>
          <NativeSelect
            id={`${id}-kind`}
            value={kind}
            onChange={(event) => {
              const next = event.target.value;
              set({
                kind: next === 'text' ? undefined : next,
                options:
                  next === 'choice' || next === 'radio' ? (block.options ?? ['A', 'B']) : undefined,
              });
            }}
          >
            {KINDS().map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </NativeSelect>
        </div>
      )}
      {(kind === 'choice' || kind === 'radio') && (
        <div className="grid gap-1">
          <Label htmlFor={`${id}-options`}>{t('ed.field.choices', 'Choices, one per line')}</Label>
          <textarea
            id={`${id}-options`}
            key={`options-${block.id}`}
            className="min-h-20 rounded-md border bg-surface p-2 text-sm"
            defaultValue={(block.options ?? []).join('\n')}
            onBlur={(event) => {
              const options = event.target.value
                .split('\n')
                .map((line) => line.trim())
                .filter(Boolean);
              // A radio group takes each choice once (adr/0231).
              const unique = [...new Set(options)];
              if (unique.length > 0) set({ options: unique });
            }}
          />
        </div>
      )}
      {kind !== 'signature' && (
        <div className="flex flex-wrap gap-4">
          {(
            [
              ['required', t('ed.field.required', 'Required')],
              ['readOnly', t('ed.field.readOnly', 'Read only')],
            ] as const
          ).map(([key, label]) => (
            <div key={key} className="flex items-center gap-2">
              <Checkbox
                id={`${id}-${key}`}
                checked={block[key] === true}
                onCheckedChange={(on) => set({ [key]: on === true ? true : undefined })}
              />
              <Label htmlFor={`${id}-${key}`} className="font-normal">
                {label}
              </Label>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

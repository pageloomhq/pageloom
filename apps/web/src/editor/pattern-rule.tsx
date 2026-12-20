// A text field's pattern rule in the Data tab (build item 4.7, adr/0166): a preset (IBAN, postcodes, phone
// numbers, tax IDs…) or a custom re2 pattern that the whole value must match, the normalizing done
// first, and a box to try a value. Patterns that cannot run are explained and not saved. Loaded with the
// first opened text field, as re2js is its own chunk.
import {
  type DataSchemaNode,
  matchesPattern,
  matchesPreset,
  NORMALIZE,
  type Normalize,
  normalizeValue,
  PRESETS,
  type Preset,
  patternProblem,
  presetById,
} from '@pageloom/core';
import { Checkbox, Input, NativeSelect } from '@pageloom/ui';
import { useId, useState } from 'react';
import { t } from '../i18n';

const GROUPS: { group: Preset['group']; label: string }[] = [
  { group: 'global', label: t('ed.patternRule.common', 'Common') },
  { group: 'postal', label: t('ed.patternRule.postcodes', 'Postcodes') },
  { group: 'phone', label: t('ed.patternRule.phoneNumbers', 'Phone numbers') },
  { group: 'tax', label: t('ed.patternRule.taxIds', 'Tax IDs') },
];

const STEP_LABELS: Record<Normalize, string> = {
  trim: t('ed.patternRule.trimSpacesAtThe', 'Trim spaces at the ends'),
  removeSpaces: t('ed.patternRule.removeAllSpaces', 'Remove all spaces'),
  upper: t('ed.patternRule.upperCase', 'Upper case'),
};

const CUSTOM = '__custom';

/** What trying `value` gives: nothing to say, a match, or why it does not match. */
export function tryValue(
  node: DataSchemaNode,
  value: string,
): { ok: boolean; text: string } | null {
  if (value === '' || (node.pattern === undefined && node.preset === undefined)) return null;
  const seen = normalizeValue(value, node.normalize);
  const preset = node.preset === undefined ? undefined : presetById(node.preset);
  if (preset && !matchesPreset(preset, seen))
    return {
      ok: false,
      text: t(
        'ed.patternRule.doesNotMatchExpected',
        'Does not match: expected {label}, such as {example}.',
        { label: preset.label, example: preset.example },
      ),
    };
  if (
    node.pattern !== undefined &&
    !patternProblem(node.pattern) &&
    !matchesPattern(node.pattern, seen)
  )
    return { ok: false, text: t('ed.patternRule.doesNotMatchThe', 'Does not match the pattern.') };
  return {
    ok: true,
    text:
      seen === value
        ? t('ed.patternRule.matches', 'Matches.')
        : t('ed.patternRule.matchesCheckedAs', 'Matches (checked as {seen}).', { seen }),
  };
}

export function PatternRule({
  node,
  label,
  onChange,
}: {
  node: DataSchemaNode;
  label: string;
  onChange: (node: DataSchemaNode) => void;
}) {
  const id = useId();
  const [custom, setCustom] = useState(node.pattern !== undefined);
  const [draft, setDraft] = useState<string | null>(null);
  const [trial, setTrial] = useState('');
  const shownPattern = draft ?? node.pattern ?? '';
  const problem = draft === null ? undefined : draft === '' ? undefined : patternProblem(draft);
  const preset = node.preset === undefined ? undefined : presetById(node.preset);
  const change = (patch: Partial<Record<'pattern' | 'preset' | 'normalize', unknown>>) => {
    const next = { ...node } as Record<string, unknown>;
    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined) delete next[key];
      else next[key] = value;
    }
    onChange(next as DataSchemaNode);
  };
  const choice = preset ? preset.id : custom ? CUSTOM : '';
  const result = tryValue(node, trial);
  const steps = node.normalize ?? [];
  return (
    <fieldset className="col-span-2 m-0 grid gap-1 border-0 p-0 text-xs">
      <legend className="sr-only">
        {t('ed.patternRule.patternOf', 'Pattern of {label}', { label })}
      </legend>
      <span>{t('ed.patternRule.pattern', 'Pattern')}</span>
      <NativeSelect
        aria-label={t('ed.patternRule.patternOf2', 'Pattern of {label}', { label })}
        className="h-7 text-xs"
        value={choice}
        onChange={(event) => {
          const value = event.target.value;
          setDraft(null);
          if (value === CUSTOM) {
            setCustom(true);
            change({ preset: undefined });
          } else {
            setCustom(false);
            change({ preset: value || undefined, pattern: undefined });
          }
        }}
      >
        <option value="">{t('ed.patternRule.none', 'None')}</option>
        <option value={CUSTOM}>{t('ed.patternRule.customPattern', 'Custom pattern…')}</option>
        {GROUPS.map(({ group, label: name }) => (
          <optgroup key={group} label={name}>
            {PRESETS.filter((p) => p.group === group).map((p) => (
              <option key={p.id} value={p.id}>
                {p.label.replace(/^an? /, '').replace(/^./, (c) => c.toUpperCase())}
              </option>
            ))}
          </optgroup>
        ))}
      </NativeSelect>
      {preset && (
        <span className="text-fg-muted">
          {t('ed.patternRule.forExample', 'For example {example}', { example: preset.example })}
        </span>
      )}
      {choice === CUSTOM && (
        <>
          <Input
            aria-label={t('ed.patternRule.customPatternOf', 'Custom pattern of {label}', { label })}
            aria-describedby={`${id}-help`}
            aria-invalid={problem ? true : undefined}
            className="h-7 font-mono text-xs"
            placeholder="INV-\d{4}"
            spellCheck={false}
            value={shownPattern}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={() => {
              if (draft === null) return;
              if (draft === '') {
                setDraft(null);
                change({ pattern: undefined });
              } else if (!patternProblem(draft)) {
                setDraft(null);
                if (draft !== node.pattern) change({ pattern: draft });
              }
            }}
          />
          <span id={`${id}-help`} className={problem ? 'text-danger' : 'text-fg-muted'}>
            {problem ??
              t(
                'ed.patternRule.theWholeValueMust',
                'The whole value must match. (?i) at the start ignores case.',
              )}
          </span>
        </>
      )}
      {choice !== '' && (
        <>
          {NORMALIZE.map((step) => (
            <div key={step} className="flex items-center gap-2">
              <Checkbox
                id={`${id}-${step}`}
                checked={steps.includes(step)}
                onCheckedChange={(on) => {
                  const next = NORMALIZE.filter((s) =>
                    s === step ? on === true : steps.includes(s),
                  );
                  change({ normalize: next.length > 0 ? next : undefined });
                }}
              />
              <label htmlFor={`${id}-${step}`}>{STEP_LABELS[step]}</label>
            </div>
          ))}
          <span>{t('ed.patternRule.tryAValue', 'Try a value')}</span>
          <Input
            aria-label={t('ed.patternRule.tryAValueFor', 'Try a value for {label}', { label })}
            aria-describedby={`${id}-try`}
            className="h-7 text-xs"
            value={trial}
            onChange={(event) => setTrial(event.target.value)}
          />
          <span
            id={`${id}-try`}
            role="status"
            className={result?.ok === false ? 'text-danger' : 'text-fg-muted'}
          >
            {result?.text ?? ''}
          </span>
        </>
      )}
    </fieldset>
  );
}

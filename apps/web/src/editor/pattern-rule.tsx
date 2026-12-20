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

const GROUPS: { group: Preset['group']; label: string }[] = [
  { group: 'global', label: 'Common' },
  { group: 'postal', label: 'Postcodes' },
  { group: 'phone', label: 'Phone numbers' },
  { group: 'tax', label: 'Tax IDs' },
];

const STEP_LABELS: Record<Normalize, string> = {
  trim: 'Trim spaces at the ends',
  removeSpaces: 'Remove all spaces',
  upper: 'Upper case',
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
      text: `Does not match: expected ${preset.label}, such as ${preset.example}.`,
    };
  if (
    node.pattern !== undefined &&
    !patternProblem(node.pattern) &&
    !matchesPattern(node.pattern, seen)
  )
    return { ok: false, text: 'Does not match the pattern.' };
  return { ok: true, text: seen === value ? 'Matches.' : `Matches (checked as ${seen}).` };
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
      <legend className="sr-only">Pattern of {label}</legend>
      <span>Pattern</span>
      <NativeSelect
        aria-label={`Pattern of ${label}`}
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
        <option value="">None</option>
        <option value={CUSTOM}>Custom pattern…</option>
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
      {preset && <span className="text-fg-muted">For example {preset.example}</span>}
      {choice === CUSTOM && (
        <>
          <Input
            aria-label={`Custom pattern of ${label}`}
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
            {problem ?? 'The whole value must match. (?i) at the start ignores case.'}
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
          <span>Try a value</span>
          <Input
            aria-label={`Try a value for ${label}`}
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

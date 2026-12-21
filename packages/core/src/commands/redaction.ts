// Redaction (adr/0216): text marked with a label, such as `pii`, is drawn as a black bar when a
// render asks for that label, and shown as it is otherwise. `redactTemplate` runs before layout and
// leaves only the marks of the labels asked for, so the engine treats every `redact` mark it sees
// as text to hide.
import type { TemplateDocument } from '../model/types';

/** Every redaction label a template uses, sorted. */
export function redactionLabels(template: TemplateDocument): string[] {
  const found = new Set<string>();
  const walk = (value: unknown): void => {
    if (Array.isArray(value)) {
      for (const item of value) walk(item);
      return;
    }
    if (value === null || typeof value !== 'object') return;
    for (const [key, child] of Object.entries(value)) {
      if (key === 'redact' && typeof child === 'string') found.add(child);
      else walk(child);
    }
  };
  walk(template);
  return [...found].sort();
}

/**
 * The template with only the `redact` marks whose label is in `labels`; `*` keeps them all. With no
 * labels every mark goes, and the template shows all of its text.
 */
export function redactTemplate(
  template: TemplateDocument,
  labels: readonly string[] | undefined,
): TemplateDocument {
  const all = labels?.includes('*') ?? false;
  const wanted = new Set(labels ?? []);
  const keep = (label: string) => all || wanted.has(label);
  const map = (value: unknown): unknown => {
    if (Array.isArray(value)) {
      let same = true;
      const out = value.map((item) => {
        const next = map(item);
        if (next !== item) same = false;
        return next;
      });
      return same ? value : out;
    }
    if (value === null || typeof value !== 'object') return value;
    let out: Record<string, unknown> | undefined;
    for (const [key, child] of Object.entries(value)) {
      if (key === 'redact' && typeof child === 'string') {
        if (keep(child)) continue;
        out ??= { ...(value as Record<string, unknown>) };
        delete out[key];
        continue;
      }
      const next = map(child);
      if (next !== child) {
        out ??= { ...(value as Record<string, unknown>) };
        out[key] = next;
      }
    }
    return out ?? value;
  };
  return map(template) as TemplateDocument;
}

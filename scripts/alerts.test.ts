// The alert rules (adr/0213): each has a severity and a runbook that exists, and uses only
// figures the api defines.
import { describe, expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dir, '..');
const rules = Bun.YAML.parse(
  readFileSync(join(root, 'ops/prometheus/pageloom-alerts.yml'), 'utf8'),
) as {
  groups: {
    rules: {
      alert: string;
      expr: string;
      labels: { severity: string };
      annotations: Record<string, string>;
    }[];
  }[];
};
const defined = new Set(
  [
    ...readFileSync(join(root, 'apps/api/src/common/metrics.ts'), 'utf8').matchAll(
      /'(pageloom_[a-z_]+)'/g,
    ),
  ].map((m) => m[1]),
);

describe('alert rules', () => {
  const all = rules.groups.flatMap((g) => g.rules);

  test('each has a severity and a runbook that exists and names it', () => {
    expect(all.length).toBeGreaterThan(0);
    for (const rule of all) {
      expect(['page', 'ticket']).toContain(rule.labels.severity);
      const runbook = rule.annotations.runbook_url as string;
      expect(existsSync(join(root, runbook))).toBe(true);
      expect(readFileSync(join(root, runbook), 'utf8')).toContain(`# ${rule.alert}`);
      expect(readFileSync(join(root, 'docs/runbooks/README.md'), 'utf8')).toContain(rule.alert);
    }
  });

  test('uses only figures the api defines', () => {
    for (const rule of all) {
      for (const [name] of rule.expr.matchAll(/pageloom_[a-z_]+/g)) {
        const base = name.replace(/_(bucket|count|sum)$/, '');
        expect(defined.has(base)).toBe(true);
      }
    }
  });
});

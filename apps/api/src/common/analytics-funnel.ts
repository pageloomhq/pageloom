// Product analytics without tracking (build item 6.5, adr/0214): each workspace's first time
// reaching each step, grouped by the week it was made. Counts only; no person, no content.

export const STEPS = [
  'template',
  'published',
  'deployed',
  'key',
  'testPdf',
  'livePdf',
  'paid',
] as const;
export type FunnelStep = (typeof STEPS)[number];

export interface WorkspaceMilestones {
  createdAt: Date;
  /** When the workspace first reached each step; missing when it has not. */
  reached: Partial<Record<FunnelStep, Date>>;
}

export interface CohortRow {
  /** Monday of the week the workspaces were made, YYYY-MM-DD (UTC). */
  week: string;
  workspaces: number;
  steps: Record<FunnelStep, number>;
}

/** The Monday (UTC) of a date's week, as YYYY-MM-DD. */
export function weekOf(date: Date): string {
  const day = (date.getUTCDay() + 6) % 7;
  const monday = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() - day),
  );
  return monday.toISOString().slice(0, 10);
}

/** Weekly cohorts, newest first, with every week in the range even when empty. */
export function cohorts(
  rows: readonly WorkspaceMilestones[],
  weeks: number,
  now: Date,
): CohortRow[] {
  const out = new Map<string, CohortRow>();
  const thisWeek = new Date(`${weekOf(now)}T00:00:00Z`);
  for (let i = 0; i < weeks; i++) {
    const week = new Date(thisWeek.getTime() - i * 7 * 86_400_000).toISOString().slice(0, 10);
    out.set(week, {
      week,
      workspaces: 0,
      steps: Object.fromEntries(STEPS.map((s) => [s, 0])) as Record<FunnelStep, number>,
    });
  }
  for (const row of rows) {
    const cohort = out.get(weekOf(row.createdAt));
    if (!cohort) continue;
    cohort.workspaces += 1;
    for (const step of STEPS) if (row.reached[step]) cohort.steps[step] += 1;
  }
  return [...out.values()];
}

/** The median hours from a workspace being made to its first PDF (test or live), or null. */
export function medianHoursToFirstPdf(rows: readonly WorkspaceMilestones[]): number | null {
  const hours = rows
    .map((r) => {
      const first = [r.reached.testPdf, r.reached.livePdf]
        .filter((d): d is Date => d !== undefined)
        .sort((a, b) => a.getTime() - b.getTime())[0];
      return first ? (first.getTime() - r.createdAt.getTime()) / 3_600_000 : null;
    })
    .filter((h): h is number => h !== null)
    .sort((a, b) => a - b);
  if (hours.length === 0) return null;
  const mid = Math.floor(hours.length / 2);
  const median =
    hours.length % 2
      ? (hours[mid] as number)
      : ((hours[mid - 1] as number) + (hours[mid] as number)) / 2;
  return Math.round(median * 10) / 10;
}

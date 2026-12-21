// Product analytics (build item 6.5, adr/0214): cohorts from what workspaces hold, counts only,
// staff only.
import { describe, expect, it } from 'bun:test';
import { SQL } from 'bun';
import { hasDatabase } from '../../../test/env';
import { json, type Session, signUp } from '../../../test/helpers';
import { cohorts, medianHoursToFirstPdf, weekOf } from '../../common/analytics-funnel';

describe('funnel', () => {
  const now = new Date('2027-01-13T12:00:00Z'); // a Wednesday
  it('weeks start on Monday (UTC)', () => {
    expect(weekOf(now)).toBe('2027-01-11');
    expect(weekOf(new Date('2027-01-11T00:00:00Z'))).toBe('2027-01-11');
    expect(weekOf(new Date('2027-01-10T23:59:59Z'))).toBe('2027-01-04');
  });

  it('groups workspaces by week, newest first, and counts each step reached', () => {
    const d = (s: string) => new Date(s);
    const rows = [
      { createdAt: d('2027-01-12T00:00Z'), reached: { template: d('2027-01-12T01:00Z') } },
      {
        createdAt: d('2027-01-05T00:00Z'),
        reached: { template: d('2027-01-05T00:10Z'), testPdf: d('2027-01-05T02:00Z') },
      },
      { createdAt: d('2026-10-01T00:00Z'), reached: { template: d('2026-10-01T00:00Z') } },
    ];
    const out = cohorts(rows, 3, now);
    expect(out.map((c) => [c.week, c.workspaces])).toEqual([
      ['2027-01-11', 1],
      ['2027-01-04', 1],
      ['2026-12-28', 0],
    ]);
    expect(out[1]?.steps.testPdf).toBe(1);
    expect(out[1]?.steps.livePdf).toBe(0);
    expect(medianHoursToFirstPdf(rows)).toBe(2);
    expect(medianHoursToFirstPdf([])).toBeNull();
  });
});

async function makeAdmin(s: Session) {
  const sql = new SQL(process.env.DATABASE_URL as string, { max: 1 });
  await sql`update "user" set role = 'admin' where id = ${s.userId}`;
  await sql.close();
}

describe.skipIf(!hasDatabase)('analytics report', () => {
  it('counts this week’s new workspaces and their steps, for staff only', async () => {
    const ann = await signUp('Ann');
    const ws = `/v1/workspaces/${ann.workspaceId}`;
    expect((await ann.call('/v1/admin/analytics')).status).toBe(403);
    await ann.call(`${ws}/templates`, {
      body: { name: 'A', template: { kind: 'html', html: '<p>Hi</p>' } },
    });
    await makeAdmin(ann);
    const answer = await ann.call('/v1/admin/analytics?weeks=2');
    expect(answer.status).toBe(200);
    const report = await json(answer);
    expect(report.cohorts).toHaveLength(2);
    const week = report.cohorts[0];
    expect(week.workspaces).toBeGreaterThanOrEqual(1);
    expect(week.steps.template).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(report)).not.toContain(ann.workspaceId);
    expect(JSON.stringify(report)).not.toContain(ann.email);
  });
});

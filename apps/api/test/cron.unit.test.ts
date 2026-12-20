import { describe, expect, it } from 'bun:test';
import { CronError, checkTimeZone, nextRun, parseCron } from '../src/common/cron';

const next = (expr: string, zone: string, after: string) =>
  nextRun(parseCron(expr), zone, new Date(after))?.toISOString() ?? null;

describe('cron', () => {
  it('finds the next run in UTC and in a time zone', () => {
    expect(next('0 9 * * *', 'UTC', '2026-12-20T08:59:30Z')).toBe('2026-12-20T09:00:00.000Z');
    expect(next('0 9 * * *', 'UTC', '2026-12-20T09:00:00Z')).toBe('2026-12-21T09:00:00.000Z');
    expect(next('30 9 * * 1-5', 'Asia/Kolkata', '2026-12-19T00:00:00Z')).toBe(
      '2026-12-21T04:00:00.000Z',
    );
    expect(next('0 6 1 * *', 'Europe/Berlin', '2026-12-20T00:00:00Z')).toBe(
      '2027-01-01T05:00:00.000Z',
    );
    expect(next('15 */6 * * *', 'UTC', '2026-12-20T06:16:00Z')).toBe('2026-12-20T12:15:00.000Z');
    // Day of month or day of week, as in Vixie cron; 7 is Sunday.
    expect(next('0 0 13 * 7', 'UTC', '2026-12-14T00:00:00Z')).toBe('2026-12-20T00:00:00.000Z');
    expect(next('0 0 29 2 *', 'UTC', '2026-03-01T00:00:00Z')).toBe(null);
  });

  it('follows daylight saving time: 9:00 in New York moves in UTC', () => {
    expect(next('0 9 * * *', 'America/New_York', '2026-03-07T15:00:00Z')).toBe(
      '2026-03-08T13:00:00.000Z',
    );
    expect(next('0 9 * * *', 'America/New_York', '2026-03-06T15:00:00Z')).toBe(
      '2026-03-07T14:00:00.000Z',
    );
  });

  it('refuses what it cannot read, and more than one run an hour', () => {
    for (const bad of [
      '* * * * *',
      '0,30 * * * *',
      '0 24 * * *',
      '0 9 * *',
      '0 9 * * mon',
      '0 9 1-x * *',
      '0 9 */0 * *',
    ]) {
      expect(() => parseCron(bad)).toThrow(CronError);
    }
    expect(() => checkTimeZone('Mars/Olympus')).toThrow(CronError);
    checkTimeZone('Asia/Kolkata');
  });
});

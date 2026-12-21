import { describe, expect, test } from 'bun:test';
import { probe, stateOf } from './status-probe';

describe('status probe', () => {
  test('states from answers and times', () => {
    expect(stateOf(true, 100, 2000)).toBe('operational');
    expect(stateOf(true, 3000, 2000)).toBe('degraded');
    expect(stateOf(false, 10, 2000)).toBe('down');
  });

  test('mock marks every component operational', async () => {
    const s = await probe({ mock: true, now: new Date('2027-01-01T00:00:00Z') });
    expect(s.checkedAt).toBe('2027-01-01T00:00:00.000Z');
    expect(s.components.every((c) => c.state === 'operational')).toBe(true);
  });

  test('checks the api, the studio and a test PDF; never-checked parts are unknown', async () => {
    const seen: string[] = [];
    const fake = (async (url: string | URL | Request, init?: RequestInit) => {
      seen.push(`${init?.method ?? 'GET'} ${String(url)}`);
      if (String(url).endsWith('/ready')) return new Response('ok');
      return new Response('down', { status: 503 });
    }) as typeof fetch;
    const s = await probe({ api: 'https://api.test', studio: 'https://app.test', fetch: fake });
    expect(seen).toEqual(['GET https://api.test/ready', 'GET https://app.test']);
    expect(Object.fromEntries(s.components.map((c) => [c.id, c.state]))).toEqual({
      api: 'operational',
      generate: 'unknown',
      studio: 'down',
    });
  });
});

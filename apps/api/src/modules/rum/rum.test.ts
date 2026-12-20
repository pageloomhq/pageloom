// Real-user monitoring (build item 4.1, adr/0152): the studio's beacon is stored without anything
// personal, odd input is refused, rows are never changed and old ones are cleaned up.
import { describe, expect, it } from 'bun:test';
import { SQL } from 'bun';
import { hasDatabase } from '../../../test/env';
import { json, request, startApp } from '../../../test/helpers';
import { rumService } from './rum.service';

const beacon = {
  release: 'web-test-1',
  device: 'desktop',
  samples: [
    { name: 'LCP', value: 812.5, rating: 'good', route: '/' },
    { name: 'studio.usable', value: 640, route: '/templates/$templateId' },
  ],
};

async function owner<T>(query: (sql: SQL) => Promise<T>): Promise<T> {
  const url = (process.env.DATABASE_URL as string).replace(
    'pageloom_app:pageloom_app',
    'pageloom:pageloom',
  );
  const sql = new SQL(url, { max: 1 });
  try {
    return await query(sql);
  } finally {
    await sql.close();
  }
}

describe.skipIf(!hasDatabase)('rum', () => {
  startApp();

  it('stores a beacon without signing in', async () => {
    const response = await request('/v1/rum', { body: beacon });
    expect(response.status).toBe(201);
    expect(await json(response)).toEqual({ accepted: 2 });
    const rows = await owner(
      (sql) =>
        sql`select name, value, rating, route, device from rum_metric where release = 'web-test-1' order by name`,
    );
    expect(rows).toContainEqual({
      name: 'LCP',
      value: 812.5,
      rating: 'good',
      route: '/',
      device: 'desktop',
    });
    expect(rows).toContainEqual({
      name: 'studio.usable',
      value: 640,
      rating: null,
      route: '/templates/$templateId',
      device: 'desktop',
    });
  });

  it('refuses unknown metrics, filled-in paths, extra samples and huge values', async () => {
    const bad = [
      { ...beacon, samples: [{ name: 'email', value: 1, route: '/' }] },
      {
        ...beacon,
        samples: [{ name: 'LCP', value: 1, route: '/templates/42?name=ann@example.com' }],
      },
      { ...beacon, samples: Array.from({ length: 31 }, () => beacon.samples[0]) },
      { ...beacon, samples: [{ name: 'LCP', value: 1e9, route: '/' }] },
      { ...beacon, device: 'watch' },
    ];
    for (const body of bad) {
      expect((await request('/v1/rum', { body })).status).toBe(400);
    }
  });

  it('never changes a row, and deletes rows older than 90 days', async () => {
    const id = Bun.randomUUIDv7();
    await owner(
      (sql) => sql`insert into rum_metric (id, name, value, route, device, release, created_at)
        values (${id}, 'LCP', 1, '/', 'phone', 'web-test-old', now() - interval '91 days')`,
    );
    await expect(
      owner((sql) => sql`update rum_metric set value = 2 where id = ${id}`),
    ).rejects.toThrow();
    expect(await rumService.cleanup()).toBeGreaterThanOrEqual(1);
    const left = await owner((sql) => sql`select id from rum_metric where id = ${id}`);
    expect(left).toHaveLength(0);
  });
});

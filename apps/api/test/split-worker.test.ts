// The api with RUN_JOBS=false only adds jobs; the worker process (`src/worker.ts`) runs them
// (adr/0136). Runs only as `RUN_JOBS=false REDIS_URL=… bun test test/split-worker.test.ts`.

import { afterAll, describe, expect, it } from 'bun:test';
import { build } from '@pageloom/core';
import { hasDatabase } from './env';
import { json, type Session, signUp } from './helpers';

const split = hasDatabase && process.env.RUN_JOBS === 'false' && !!process.env.REDIS_URL;
const template = build.template([build.section([build.heading(1, [build.field('number')])])], {
  fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }],
});

let worker: ReturnType<typeof Bun.spawn> | undefined;
afterAll(() => worker?.kill());

async function status(s: Session, id: string, want: string, ms: number): Promise<string> {
  const end = Date.now() + ms;
  for (;;) {
    const job = await json(await s.call(`/v1/workspaces/${s.workspaceId}/jobs/${id}`));
    if (job.status === want || Date.now() > end) return job.status;
    await Bun.sleep(100);
  }
}

describe.skipIf(!split)('separate worker', () => {
  it('leaves jobs queued until the worker runs them', async () => {
    const ann = await signUp('Ann');
    const base = `/v1/workspaces/${ann.workspaceId}`;
    const created = await json(
      await ann.call(`${base}/templates`, { body: { name: 'Invoice', template } }),
    );
    await ann.call(`${base}/templates/${created.id}/publish`, { method: 'POST' });
    const job = await json(
      await ann.call(`${base}/jobs`, {
        body: { templateId: created.id, version: 1, output: 'zip', records: [{ number: '1' }] },
      }),
    );
    // The api runs nothing: the job waits.
    expect(await status(ann, job.id, 'succeeded', 1_500)).toBe('queued');

    worker = Bun.spawn(['bun', 'src/worker.ts'], {
      env: { ...process.env, WORKER_PORT: String(Number(process.env.PAGELOOM_TEST_PORT) + 1) },
      stdout: 'ignore',
      stderr: 'inherit',
    });
    expect(await status(ann, job.id, 'succeeded', 15_000)).toBe('succeeded');
  }, 20_000);
});

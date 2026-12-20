// A self-hosted deployment (adr/0190) needs its own environment, read when the app starts, so the
// scenario runs in a second `bun test` process with DEPLOYMENT_MODE=self-hosted.
import { describe, expect, it } from 'bun:test';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { signLicence } from '../scripts/licence';
import { hasDatabase } from './env';

describe.skipIf(!hasDatabase)('self-hosted deployment', () => {
  it('takes plans from the licence, debits nothing and turns read-only after the grace', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pageloom-licence-'));
    const file = join(dir, 'licence.txt');
    const now = Date.now();
    writeFileSync(
      file,
      await signLicence({
        id: 'lic-test',
        keyId: 'dev-2026',
        customer: 'Acme',
        plan: 'business',
        issuedAt: new Date(now - 86_400_000).toISOString(),
        expiresAt: new Date(now + 86_400_000).toISOString(),
      }),
    );
    const run = Bun.spawn(['bun', 'test', './test/self-hosted.scenario.ts'], {
      cwd: join(import.meta.dir, '..'),
      env: {
        ...process.env,
        DEPLOYMENT_MODE: 'self-hosted',
        LICENCE_FILE: file,
        PAGELOOM_TEST_PORT: String(Number(process.env.PAGELOOM_TEST_PORT) + 1),
        BETTER_AUTH_URL: '',
        PAGELOOM_TEST_FONTS_PORT: String(Number(process.env.PAGELOOM_TEST_FONTS_PORT) + 1),
      },
      stdout: 'pipe',
      stderr: 'pipe',
    });
    const code = await run.exited;
    const output = await new Response(run.stderr).text();
    if (code !== 0) console.error(output.slice(-4000));
    expect(code).toBe(0);
  }, 120_000);
});

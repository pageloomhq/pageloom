// Checks Pageloom from outside and writes status.json for the status page (build item 6.5,
// adr/0213). Run it every minute from somewhere other than the cluster it checks.
//
//   bun scripts/status-probe.ts --api https://api.example.com --studio https://app.example.com \
//     [--template <id> --workspace <id>] --out status.json      (PAGELOOM_STATUS_KEY: a test key)
//   bun scripts/status-probe.ts --mock --out status.json         (every component operational)
import { writeFile } from 'node:fs/promises';

export type State = 'operational' | 'degraded' | 'down' | 'unknown';

export interface StatusFile {
  checkedAt: string;
  components: { id: string; name: string; state: State; ms?: number }[];
}

export const COMPONENTS = [
  { id: 'api', name: 'API' },
  { id: 'generate', name: 'PDF generation' },
  { id: 'studio', name: 'Studio' },
] as const;

/** A check's state from its answer and time: slow is degraded, an error or a timeout is down. */
export function stateOf(ok: boolean, ms: number, slowMs: number): State {
  if (!ok) return 'down';
  return ms > slowMs ? 'degraded' : 'operational';
}

async function timed(fetcher: typeof fetch, url: string, init: RequestInit, slowMs: number) {
  const start = performance.now();
  try {
    const answer = await fetcher(url, { ...init, signal: AbortSignal.timeout(15_000) });
    await answer.arrayBuffer();
    const ms = Math.round(performance.now() - start);
    return { state: stateOf(answer.ok, ms, slowMs), ms };
  } catch {
    return { state: 'down' as State, ms: Math.round(performance.now() - start) };
  }
}

export async function probe(options: {
  api?: string | undefined;
  studio?: string | undefined;
  workspace?: string | undefined;
  template?: string | undefined;
  key?: string | undefined;
  mock?: boolean;
  now?: Date;
  fetch?: typeof fetch;
}): Promise<StatusFile> {
  const now = (options.now ?? new Date()).toISOString();
  if (options.mock) {
    return { checkedAt: now, components: COMPONENTS.map((c) => ({ ...c, state: 'operational' })) };
  }
  const f = options.fetch ?? fetch;
  const result = new Map<string, { state: State; ms?: number }>();
  if (options.api) result.set('api', await timed(f, `${options.api}/ready`, {}, 2_000));
  if (options.studio) result.set('studio', await timed(f, options.studio, {}, 3_000));
  if (options.api && options.key && options.workspace && options.template) {
    result.set(
      'generate',
      await timed(
        f,
        `${options.api}/v1/workspaces/${options.workspace}/templates/${options.template}/generate`,
        {
          method: 'POST',
          headers: { authorization: `Bearer ${options.key}`, 'content-type': 'application/json' },
          body: JSON.stringify({ environment: 'production', data: {} }),
        },
        10_000,
      ),
    );
  }
  return {
    checkedAt: now,
    components: COMPONENTS.map((c) => ({ ...c, ...(result.get(c.id) ?? { state: 'unknown' }) })),
  };
}

if (import.meta.main) {
  const arg = (name: string) => {
    const i = process.argv.indexOf(`--${name}`);
    return i > 0 ? process.argv[i + 1] : undefined;
  };
  const status = await probe({
    api: arg('api'),
    studio: arg('studio'),
    workspace: arg('workspace'),
    template: arg('template'),
    key: process.env.PAGELOOM_STATUS_KEY,
    mock: process.argv.includes('--mock'),
  });
  const out = arg('out') ?? 'status.json';
  await writeFile(out, `${JSON.stringify(status, null, 2)}\n`);
  console.log(status.components.map((c) => `${c.id}: ${c.state}`).join(', '));
}

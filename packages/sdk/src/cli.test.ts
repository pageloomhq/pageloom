import { afterAll, describe, expect, it } from 'bun:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { main } from './cli';

const dir = await mkdtemp(join(tmpdir(), 'pageloom-cli-'));
afterAll(() => rm(dir, { recursive: true, force: true }));

function run(argv: string[], answers: Response[]) {
  const out: string[] = [];
  const err: string[] = [];
  const seen: Array<{ url: string; body: unknown }> = [];
  const fetch = (async (input: URL | string, init: RequestInit = {}) => {
    seen.push({ url: String(input), body: init.body });
    return answers.shift() ?? new Response('{}');
  }) as typeof globalThis.fetch;
  const io = {
    env: {
      PAGELOOM_API_KEY: 'sk_test_x',
      PAGELOOM_WORKSPACE_ID: 'w1',
      PAGELOOM_BASE_URL: 'https://api.test',
    },
    out: (t: string) => out.push(t),
    err: (t: string) => err.push(t),
    fetch,
  };
  return { done: main(argv, io), out, err, seen };
}

const pdf = () =>
  new Response(new Uint8Array([37, 80, 68, 70]), {
    headers: { 'content-disposition': 'attachment; filename="a.pdf"' },
  });

describe('pageloom CLI', () => {
  it('prints help', async () => {
    const r = run(['--help'], []);
    expect(await r.done).toBe(0);
    expect(r.out[0]).toContain('Usage: pageloom');
  });

  it('generates a PDF from data', async () => {
    await writeFile(join(dir, 'data.json'), '{"name":"Ada"}');
    const out = join(dir, 'out.pdf');
    const r = run(
      ['generate', 't1', '--data', join(dir, 'data.json'), '--version', '2', '-o', out],
      [pdf()],
    );
    expect(await r.done).toBe(0);
    expect(r.seen[0]?.url).toBe('https://api.test/v1/workspaces/w1/templates/t1/generate');
    expect(JSON.parse(String(r.seen[0]?.body))).toEqual({ version: 2, data: { name: 'Ada' } });
    expect(await readFile(out, 'utf8')).toBe('%PDF');
  });

  it('renders an HTML file with a stylesheet', async () => {
    await writeFile(join(dir, 'doc.html'), '<p>{{name}}</p>');
    await writeFile(join(dir, 'doc.css'), 'p { color: red }');
    const out = join(dir, 'doc.pdf');
    const r = run(
      [
        'render',
        join(dir, 'doc.html'),
        '--css',
        join(dir, 'doc.css'),
        '--data',
        join(dir, 'data.json'),
        '--out',
        out,
      ],
      [pdf()],
    );
    expect(await r.done).toBe(0);
    expect(JSON.parse(String(r.seen[0]?.body))).toEqual({
      document: { html: '<p>{{name}}</p>', css: 'p { color: red }' },
      data: { name: 'Ada' },
    });
  });

  it('reports data problems and exits 1', async () => {
    const answer = new Response(
      JSON.stringify({
        statusCode: 422,
        code: 'DATA_INVALID',
        message: 'The data does not match the template; every problem is listed.',
        requestId: 'req_9',
        details: {
          errors: [{ code: 'data.required', path: '/name', message: 'Required', stage: 'data' }],
        },
      }),
      { status: 422 },
    );
    const r = run(['generate', 't1', '--data', join(dir, 'data.json')], [answer]);
    expect(await r.done).toBe(1);
    expect(r.err).toContain('error data.required at /name: Required');
    expect(r.err).toContain('request id: req_9');
  });

  it('refuses bad usage with exit 2', async () => {
    expect(await run(['generate', 't1'], []).done).toBe(2);
    expect(await run(['generate', 't1', '--data', 'x', '--env', 'dev'], []).done).toBe(2);
    expect(await run(['nope'], []).done).toBe(2);
  });

  it('previews until stopped', async () => {
    const out = join(dir, 'preview.pdf');
    const err: string[] = [];
    const code = main(['preview', join(dir, 'doc.html'), '--out', out], {
      env: {
        PAGELOOM_API_KEY: 'k',
        PAGELOOM_WORKSPACE_ID: 'w',
        PAGELOOM_BASE_URL: 'https://api.test',
      },
      out: () => {},
      err: (t) => err.push(t),
      fetch: (async () => pdf()) as unknown as typeof fetch,
      signal: AbortSignal.timeout(400),
    });
    await Bun.sleep(100);
    await writeFile(join(dir, 'doc.html'), '<p>changed</p>');
    expect(await code).toBe(0);
    expect(err.filter((l) => l.startsWith('wrote')).length).toBe(2);
  });
});

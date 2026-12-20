// The SDKs in other languages (build item 5.14, adr/0193) run one shared scenario (sdks/README.md)
// against the real api: create, publish, validate, generate, HTML, a job, a bundle, credits, a typed
// error and webhook signatures. A language whose tools are not installed is skipped with a note.
import { describe, expect, it } from 'bun:test';
import { createHmac } from 'node:crypto';
import { build } from '@pageloom/core';
import { hasDatabase } from './env';
import { json, signUp, startApp } from './helpers';

const root = new URL('../../../', import.meta.url).pathname;
const has = (tool: string) => Bun.which(tool) !== null;

const STEPS = [
  'create',
  'publish',
  'validate',
  'generate',
  'html',
  'job',
  'bundle',
  'credits',
  'error',
  'webhook',
  'webhook-tampered',
];

/** Each language: whether its tools are here, and the commands that run its scenario. */
const LANGUAGES: { name: string; ready: () => boolean; commands: string[][] }[] = [
  {
    name: 'python',
    ready: () => has('python3'),
    commands: [['python3', '-I', 'sdks/python/conformance.py']],
  },
  { name: 'php', ready: () => has('php'), commands: [['php', 'sdks/php/conformance.php']] },
  {
    name: 'java',
    ready: () => has('javac') && has('java'),
    commands: [
      [
        'sh',
        '-c',
        'javac --release 17 -d /tmp/pageloom-java-sdk $(find sdks/java/src -name "*.java")',
      ],
      ['java', '-cp', '/tmp/pageloom-java-sdk', 'dev.pageloom.Conformance'],
    ],
  },
  {
    name: 'dotnet',
    ready: () => has('dotnet'),
    commands: [['dotnet', 'run', '--project', 'sdks/dotnet/Conformance', '-c', 'Release']],
  },
];

async function scenarioEnv(): Promise<Record<string, string>> {
  const ann = await signUp('Ann');
  const made = await ann.call(`/v1/workspaces/${ann.workspaceId}/api-keys`, {
    body: { name: 'SDKs', mode: 'test', scopes: ['read', 'generate', 'templates', 'release'] },
  });
  expect(made.status).toBe(201);
  const { key } = await json(made);
  const secret = 'whsec_conformance';
  const now = 1_800_000_000;
  const body = JSON.stringify({ id: 'evt_1', type: 'template.published', data: { version: 1 } });
  const signature = createHmac('sha256', secret).update(`${now}.${body}`).digest('hex');
  return {
    PAGELOOM_BASE_URL: startApp(),
    PAGELOOM_API_KEY: key,
    PAGELOOM_WORKSPACE_ID: ann.workspaceId,
    PAGELOOM_TEMPLATE: JSON.stringify(
      build.template(
        [build.section([build.heading(1, [build.text('Invoice '), build.field('number')])])],
        { fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }] },
      ),
    ),
    WEBHOOK_SECRET: secret,
    WEBHOOK_BODY: body,
    WEBHOOK_HEADER: `t=${now},v1=${signature}`,
    WEBHOOK_NOW: String(now),
  };
}

describe.skipIf(!hasDatabase)('sdks in other languages', () => {
  for (const language of LANGUAGES) {
    it(`${language.name} runs the shared scenario`, async () => {
      if (!language.ready()) {
        console.warn(`skipped: the ${language.name} tools are not installed`);
        return;
      }
      const env = { ...process.env, ...(await scenarioEnv()) };
      let output = '';
      for (const command of language.commands) {
        const run = Bun.spawn(command, { cwd: root, env, stdout: 'pipe', stderr: 'pipe' });
        const [out, err, code] = await Promise.all([
          new Response(run.stdout).text(),
          new Response(run.stderr).text(),
          run.exited,
        ]);
        output += out;
        if (code !== 0) throw new Error(`${command.join(' ')} exited ${code}\n${out}\n${err}`);
      }
      const passed = output
        .split('\n')
        .filter((line) => line.startsWith('ok '))
        .map((line) => line.slice(3));
      expect(passed).toEqual(STEPS);
    }, 240_000);
  }
});

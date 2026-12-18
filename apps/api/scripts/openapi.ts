// Writes the OpenAPI document of the api to docs/api/openapi.json (or checks it with --check).
// The document comes from the app itself: routes, schemas and documented errors (adr/0149).
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

// Quiet request logs; the document does not depend on it.
process.env.NODE_ENV ??= 'test';
const out = resolve(import.meta.dir, '../../../docs/api/openapi.json');
const { app } = await import('../src/app');
const res = await app.handle(new Request('http://localhost/docs/json'));
if (!res.ok) throw new Error(`/docs/json answered ${res.status}`);
const text = `${JSON.stringify(await res.json(), null, 2)}\n`;
if (process.argv.includes('--check')) {
  const old = await readFile(out, 'utf8').catch(() => '');
  if (old !== text) {
    console.error('docs/api/openapi.json is out of date: run `bun run openapi` in apps/api');
    process.exit(1);
  }
} else await writeFile(out, text);
process.exit(0);

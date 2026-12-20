// Builds the starter templates (build item 4.16, adr/0165, docs/specs/templates-as-code.md): every layout
// × style × sample data set is validated (schema, linter, data schema), laid out with the design check,
// and printed. Writes dist/templates/<id>.json, an index, and one PDF per combination to review; the
// SHA-256 of each PDF is the golden preview in packages/templates/goldens.json.
//
//   bun run build:templates            build, and fail if a golden changed
//   bun run build:templates --update   build and write the new goldens
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import {
  canonicalTemplate,
  hashTemplate,
  type JsonValue,
  lintTemplate,
  saveTemplate,
  validateData,
  validateTemplate,
} from '@pageloom/core';
import { LATEST_PROFILE } from '@pageloom/engine';
import { starters } from '@pageloom/templates';
import { layoutVersion, renderVersion } from '@pageloom/worker/render';

const root = resolve(import.meta.dir, '../../..');
const out = join(root, 'dist/templates');
const goldensFile = join(root, 'packages/templates/goldens.json');
const update = process.argv.includes('--update');
const now = new Date(Date.UTC(2026, 0, 1));

const problems: string[] = [];
const goldens: Record<string, string> = {};
const index: unknown[] = [];

await rm(out, { recursive: true, force: true });
await mkdir(join(out, 'previews'), { recursive: true });

const sha256 = (bytes: Uint8Array | string) =>
  new Bun.CryptoHasher('sha256').update(bytes).digest('hex');

for (const starter of starters()) {
  const doc = starter.template;
  const fail = (message: string) => problems.push(`${starter.id}: ${message}`);
  const checked = validateTemplate(doc);
  if (!checked.ok) fail(`schema: ${JSON.stringify(checked.errors.slice(0, 3))}`);
  if (JSON.stringify(canonicalTemplate(doc)) !== JSON.stringify(doc)) fail('not canonical');
  for (const issue of lintTemplate(doc)) fail(`lint ${issue.code}: ${issue.message}`);

  const sets = [
    { id: 'short', data: doc.sampleData as JsonValue },
    ...(doc.sampleSets ?? []).map((set) => ({ id: set.id, data: set.data as JsonValue })),
  ];
  const previews: { set: string; pages: number; sha256: string }[] = [];
  for (const set of sets) {
    const where = `${starter.id} [${set.id}]`;
    for (const error of validateData(doc.dataSchema, set.data).errors) {
      problems.push(`${where}: data ${error.path}: ${error.message}`);
    }
    try {
      const laidOut = await layoutVersion({
        template: doc,
        data: set.data,
        profile: LATEST_PROFILE.name,
        now,
        images: [],
        fonts: [],
        pdfs: [],
        designCheck: {},
      });
      for (const issue of laidOut.report.design ?? []) {
        // The short set is what the gallery shows: it must be clean. Long and right-to-left sets
        // may warn (a long table runs over pages), never err.
        if (issue.severity === 'error' || set.id === 'short') {
          problems.push(`${where}: design ${issue.severity} ${issue.rule}: ${issue.message}`);
        }
      }
      if (set.id === 'short' && laidOut.pages.length !== 1) {
        problems.push(`${where}: the short set takes ${laidOut.pages.length} pages, not 1`);
      }
      const chunks: Uint8Array[] = [];
      await renderVersion((chunk) => void chunks.push(chunk.slice()), {
        template: doc,
        data: set.data,
        profile: LATEST_PROFILE.name,
        now,
        maxPages: 50,
      });
      const pdf = Buffer.concat(chunks);
      const name = `${starter.id}-${set.id}`;
      await writeFile(join(out, 'previews', `${name}.pdf`), pdf);
      goldens[name] = sha256(pdf);
      previews.push({ set: set.id, pages: laidOut.pages.length, sha256: goldens[name] as string });
    } catch (error) {
      problems.push(`${where}: ${(error as Error).message}`);
    }
  }

  const saved = saveTemplate(doc);
  if (!saved.ok) continue;
  await writeFile(join(out, `${starter.id}.json`), `${saved.json}\n`);
  index.push({
    id: starter.id,
    name: starter.name,
    description: starter.description,
    category: starter.category,
    tags: starter.tags,
    layout: starter.layout,
    style: starter.style,
    page: doc.sections[0]?.page.size,
    hash: await hashTemplate(doc),
    previews,
  });
}

await writeFile(join(out, 'index.json'), `${JSON.stringify(index, null, 2)}\n`);

if (problems.length > 0) {
  console.error(
    `templates: ${problems.length} problems\n${problems.map((p) => `  ${p}`).join('\n')}`,
  );
  process.exit(1);
}

const text = `${JSON.stringify(goldens, null, 2)}\n`;
if (update) {
  await writeFile(goldensFile, text);
  console.log(`templates: ${index.length} starters built; goldens written`);
} else {
  const old = await readFile(goldensFile, 'utf8').catch(() => '{}');
  const before = JSON.parse(old) as Record<string, string>;
  const changed = [...new Set([...Object.keys(before), ...Object.keys(goldens)])].filter(
    (key) => before[key] !== goldens[key],
  );
  if (changed.length > 0) {
    console.error(
      `templates: ${changed.length} previews changed (${changed.join(', ')}).\n` +
        'Open dist/templates/previews/*.pdf, and if they are right run with --update.',
    );
    process.exit(1);
  }
  console.log(`templates: ${index.length} starters built; previews unchanged`);
}

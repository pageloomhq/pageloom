// Builds the marketing site, with the docs under docs/ and the gallery's sample PDFs, into
// apps/site/dist: `bun run --cwd apps/site build`. Nothing is published.
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { JsonValue } from '@pageloom/core';
import { ALIASES, PAGES, REPO_URL } from '@pageloom/docs/pages';
import { buildSite } from '@pageloom/docs/site';
import { LATEST_PROFILE } from '@pageloom/engine';
import { type Starter, starters } from '@pageloom/templates';
import { layoutVersion, renderVersion } from '@pageloom/worker/render';
import { ARTICLES } from '../src/articles';
import { galleryLayouts } from '../src/gallery';
import { buildMarketing } from '../src/site';

const root = join(import.meta.dir, '../../..');
const out = join(import.meta.dir, '../dist');
const now = new Date(Date.UTC(2026, 0, 1));
const files = new Map<string, string | Uint8Array>();

// The docs, under docs/.
const docs = buildSite({
  pages: await Promise.all(
    PAGES.map(async (p) => ({ ...p, markdown: await readFile(join(root, p.file), 'utf8') })),
  ),
  openapi: JSON.parse(await readFile(join(root, 'docs/api/openapi.json'), 'utf8')),
  aliases: ALIASES,
  repoUrl: REPO_URL,
});
if (docs.problems.length) throw new Error(`docs links:\n${docs.problems.join('\n')}`);
for (const [path, text] of docs.files) files.set(`docs/${path}`, text);

// One sample PDF per starter and sample set.
const samples = new Map<string, { set: string; pages: number }[]>();
for (const s of starters()) {
  const sets = [
    { id: 'short', data: s.template.sampleData as JsonValue },
    ...(s.template.sampleSets ?? []).map((x) => ({ id: x.id, data: x.data as JsonValue })),
  ];
  const list: { set: string; pages: number }[] = [];
  for (const set of sets) {
    const options = { template: s.template, data: set.data, profile: LATEST_PROFILE.name, now };
    const laidOut = await layoutVersion({ ...options, images: [], fonts: [], pdfs: [] });
    const chunks: Uint8Array[] = [];
    await renderVersion((chunk) => void chunks.push(chunk.slice()), { ...options, maxPages: 50 });
    files.set(`templates/samples/${s.id}-${set.id}.pdf`, Buffer.concat(chunks));
    list.push({ set: set.id, pages: laidOut.pages.length });
  }
  samples.set(s.id, list);
}

const external = new Set<string>();
for (const path of files.keys()) external.add(path.replace(/\/?index\.html$/, ''));
const site = buildMarketing({
  layouts: galleryLayouts(starters(), (s: Starter) => samples.get(s.id) ?? []),
  articles: await Promise.all(
    ARTICLES.map(async (a) => ({ ...a, markdown: await readFile(join(root, a.file), 'utf8') })),
  ),
  llmsTxt: await readFile(join(root, 'docs/launch/llms.txt'), 'utf8'),
  external,
});
if (site.problems.length) throw new Error(`site links:\n${site.problems.join('\n')}`);
for (const [path, text] of site.files) files.set(path, text);

await rm(out, { recursive: true, force: true });
for (const [path, data] of files) {
  await mkdir(dirname(join(out, path)), { recursive: true });
  await writeFile(join(out, path), data);
}
console.log(`site: ${files.size} files in apps/site/dist`);

// Builds the docs site into apps/docs/dist: `bun run --cwd apps/docs build`.
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { ALIASES, PAGES, REPO_URL } from '../src/pages';
import { buildSite } from '../src/site';

const root = join(import.meta.dir, '../../..');
const out = join(import.meta.dir, '../dist');

const pages = await Promise.all(
  PAGES.map(async (p) => ({ ...p, markdown: await readFile(join(root, p.file), 'utf8') })),
);
const openapi = JSON.parse(await readFile(join(root, 'docs/api/openapi.json'), 'utf8'));
const { files, problems } = buildSite({ pages, openapi, aliases: ALIASES, repoUrl: REPO_URL });
if (problems.length) {
  console.error(`Broken links:\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
await rm(out, { recursive: true, force: true });
for (const [path, text] of files) {
  await mkdir(dirname(join(out, path)), { recursive: true });
  await writeFile(join(out, path), text);
}
console.log(`docs: ${files.size} files in apps/docs/dist`);

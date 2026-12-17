// Builds the print playground into dist/playground (adr/0113): a static site, no server code. The page,
// its print worker, HarfBuzz and the Noto fonts; open it from any static host.
// Usage: bun run scripts/build-playground.ts [--serve [port]]
import { cp, mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

const root = join(import.meta.dir, '..');
export const PLAYGROUND = join(root, 'dist/playground');
const src = join(root, 'apps/playground/src');
const wasm = (file: string) => Bun.resolveSync(`harfbuzzjs/dist/${file}`, import.meta.dir);

export async function buildPlayground(): Promise<string> {
  await rm(PLAYGROUND, { recursive: true, force: true });
  await mkdir(join(PLAYGROUND, 'fonts'), { recursive: true });
  const result = await Bun.build({
    entrypoints: [join(src, 'app.ts'), join(src, 'worker.ts')],
    outdir: PLAYGROUND,
    target: 'browser',
    format: 'esm',
    minify: true,
    // harfbuzzjs imports it only when it runs on Node.
    external: ['module'],
  });
  if (!result.success) throw new AggregateError(result.logs, 'playground build failed');
  await cp(join(src, 'index.html'), join(PLAYGROUND, 'index.html'));
  await cp(wasm('harfbuzz.wasm'), join(PLAYGROUND, 'harfbuzz.wasm'));
  await cp(wasm('harfbuzz-subset.wasm'), join(PLAYGROUND, 'harfbuzz-subset.wasm'));
  const { NOTO_FACES } = await import('../packages/print-fonts-noto/src/index');
  for (const { file } of NOTO_FACES) {
    await cp(join(root, 'assets/fonts', file), join(PLAYGROUND, 'fonts', file));
  }
  // Fonts keep their own licences; the Twemoji artwork (CC BY 4.0) is credited on the page too.
  const licences = [
    ...new Bun.Glob('*OFL*').scanSync(join(root, 'assets/fonts')),
    'TwemojiMozilla-LICENSE.txt',
  ];
  for (const licence of licences) {
    await cp(join(root, 'assets/fonts', licence), join(PLAYGROUND, 'fonts', licence));
  }
  return PLAYGROUND;
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.wasm': 'application/wasm',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
};

if (import.meta.main) {
  const dir = await buildPlayground();
  const at = process.argv.indexOf('--serve');
  if (at === -1) {
    console.log(`playground built in ${dir}`);
  } else {
    const port = Number(process.argv[at + 1] ?? '5174');
    Bun.serve({
      port,
      hostname: '127.0.0.1',
      async fetch(request) {
        const path = new URL(request.url).pathname;
        const name = path === '/' ? 'index.html' : path.slice(1);
        // Only files the build wrote; no path leaves the folder.
        if (name.split('/').some((part) => part === '..' || part === '')) {
          return new Response('not found', { status: 404 });
        }
        const file = Bun.file(join(dir, name));
        if (!(await file.exists())) return new Response('not found', { status: 404 });
        const type = TYPES[name.slice(name.lastIndexOf('.'))] ?? 'application/octet-stream';
        return new Response(file, { headers: { 'content-type': type } });
      },
    });
    console.log(`playground on http://127.0.0.1:${port}`);
  }
}

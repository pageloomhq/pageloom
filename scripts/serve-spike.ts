// Item 0.7 spike: serves the browser check on this machine only.
// bun run scripts/serve-spike.ts [port]
import { join } from 'node:path';
import { buildInBun, fontPath, wasmPath } from './spike-scripts';
import { FONT_FILES, sha256Hex } from './spike-scripts-doc';

const PAGE = `<!doctype html>
<meta charset="utf-8">
<title>Pageloom shaping spike</title>
<h1>Shaping spike: browser against Bun</h1>
<p>Result: <strong id="result">working…</strong></p>
<p>Browser SHA-256: <code id="browser"></code></p>
<p>Bun SHA-256: <code id="bun"></code></p>
<p><a id="download" download="scripts-browser.pdf" hidden>Download the browser's PDF</a></p>
<script type="module" src="/app.js"></script>
`;

export async function bundle(): Promise<string> {
  const build = await Bun.build({
    entrypoints: [join(import.meta.dir, 'spike-scripts-browser.ts')],
    target: 'browser',
    format: 'esm',
    // harfbuzzjs imports it only when it runs on Node.
    external: ['module'],
  });
  const [output] = build.outputs;
  if (!build.success || !output) throw new AggregateError(build.logs, 'browser build failed');
  return output.text();
}

export async function serve(port: number) {
  const script = await bundle();
  const expected = await sha256Hex(await buildInBun());
  const typed = (body: string | Blob, type: string) =>
    new Response(body, { headers: { 'content-type': type, 'cache-control': 'no-store' } });

  // A fixed list of routes: no request path ever reaches the file system.
  const routes = new Map<string, () => Response>([
    ['/', () => typed(PAGE, 'text/html; charset=utf-8')],
    ['/app.js', () => typed(script, 'text/javascript; charset=utf-8')],
    ['/expected', () => typed(expected, 'text/plain')],
    ...['harfbuzz.wasm', 'harfbuzz-subset.wasm'].map(
      (file) => [`/${file}`, () => typed(Bun.file(wasmPath(file)), 'application/wasm')] as const,
    ),
    ...FONT_FILES.map(
      (file) => [`/fonts/${file}`, () => typed(Bun.file(fontPath(file)), 'font/ttf')] as const,
    ),
  ]);

  return Bun.serve({
    hostname: '127.0.0.1',
    port,
    fetch: (request) =>
      routes.get(new URL(request.url).pathname)?.() ?? new Response('not found', { status: 404 }),
  });
}

if (import.meta.main) {
  const server = await serve(Number(process.argv[2] ?? 4173));
  console.log(`open ${server.url} (Ctrl+C stops)`);
}

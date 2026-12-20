// Serves the built studio and passes api paths on to the api (build item 5.12b, adr/0191).
// Studio routes that are not files get index.html (the studio routes in the browser).
import { join, normalize } from 'node:path';

const root = join(import.meta.dir, 'dist');
const api = new URL(process.env.API_URL ?? 'http://api:3000');
const port = Number(process.env.PORT ?? 8080);
const API_PATHS = ['/v1/', '/api/', '/docs'];

async function passOn(request: Request, url: URL): Promise<Response> {
  const target = new URL(url.pathname + url.search, api);
  // The browser's Host goes on unchanged: the api's cross-site check compares it with Origin.
  const headers = new Headers(request.headers);
  const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
  return fetch(target, {
    method: request.method,
    headers,
    body: hasBody ? request.body : undefined,
    redirect: 'manual',
  });
}

async function file(pathname: string): Promise<Response> {
  // normalize() folds `..`; anything that still leaves the folder is refused.
  const path = normalize(join(root, decodeURIComponent(pathname)));
  if (!path.startsWith(root)) return new Response('Not found', { status: 404 });
  const found = Bun.file(path);
  if (pathname !== '/' && (await found.exists())) {
    const immutable = pathname.startsWith('/assets/');
    return new Response(found, {
      headers: { 'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache' },
    });
  }
  return new Response(Bun.file(join(root, 'index.html')), {
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' },
  });
}

Bun.serve({
  port,
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === '/healthz') return new Response('ok');
    if (API_PATHS.some((prefix) => url.pathname.startsWith(prefix))) return passOn(request, url);
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method not allowed', { status: 405 });
    }
    return file(url.pathname);
  },
});

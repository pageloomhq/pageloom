// Serves the built studio and passes api paths on to the api (build item 5.12b, adr/0191).
// Studio routes that are not files get index.html (the studio routes in the browser).
import { join, normalize } from 'node:path';

const root = join(import.meta.dir, 'dist');
const api = new URL(process.env.API_URL ?? 'http://api:3000');
const port = Number(process.env.PORT ?? 8080);
const API_PATHS = ['/v1/', '/api/', '/docs'];

/**
 * X-Forwarded-For with the address this server saw appended (adr/0198). The api counts proxies from
 * the right (TRUST_PROXY), so whatever a client typed to the left of it is never taken as its address.
 */
function forwardedFor(request: Request, client: string | undefined): string {
  const earlier = request.headers.get('x-forwarded-for');
  const own = client ?? 'unknown';
  return earlier ? `${earlier}, ${own}` : own;
}

async function passOn(request: Request, url: URL, client: string | undefined): Promise<Response> {
  const target = new URL(url.pathname + url.search, api);
  // The browser's Host goes on unchanged: the api's cross-site check compares it with Origin.
  const headers = new Headers(request.headers);
  headers.set('x-forwarded-for', forwardedFor(request, client));
  const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
  return fetch(target, {
    method: request.method,
    headers,
    body: hasBody ? request.body : undefined,
    redirect: 'manual',
  });
}

/**
 * Headers on every studio file. Pages may not be framed, except the embedded editor
 * (`/embed/...`, adr/0194), which partners frame and which checks the framing origin itself.
 */
function securityHeaders(pathname: string): Record<string, string> {
  const embed = pathname.startsWith('/embed/');
  return {
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'strict-origin-when-cross-origin',
    'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=()',
    'content-security-policy': `object-src 'none'; base-uri 'self'; frame-ancestors ${embed ? '*' : "'none'"}`,
    ...(embed ? {} : { 'x-frame-options': 'DENY' }),
  };
}

async function file(pathname: string): Promise<Response> {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return new Response('Bad request', { status: 400 });
  }
  // normalize() folds `..`; anything that still leaves the folder is refused.
  const path = normalize(join(root, decoded));
  if (path !== root && !path.startsWith(`${root}/`)) {
    return new Response('Not found', { status: 404 });
  }
  const security = securityHeaders(pathname);
  const found = Bun.file(path);
  if (pathname !== '/' && (await found.exists())) {
    const immutable = pathname.startsWith('/assets/');
    return new Response(found, {
      headers: {
        ...security,
        'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
      },
    });
  }
  return new Response(Bun.file(join(root, 'index.html')), {
    headers: {
      ...security,
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-cache',
    },
  });
}

/** Frames held while the api socket opens; a client that sends more is closed (1008). */
const MOST_QUEUED = 64;

/** A browser socket and the api socket it is passed on to (live editing, adr/0196). */
type Relay = { upstream: WebSocket; queue: (string | Buffer)[] };

Bun.serve<Relay, never>({
  port,
  websocket: {
    open(ws) {
      const { upstream, queue } = ws.data;
      upstream.onmessage = (event) => ws.send(event.data as string);
      upstream.onclose = () => ws.close();
      upstream.onopen = () => {
        for (const frame of queue.splice(0)) upstream.send(frame as string);
      };
    },
    message(ws, frame) {
      if (ws.data.upstream.readyState === WebSocket.OPEN) ws.data.upstream.send(frame as string);
      else if (ws.data.queue.length < MOST_QUEUED) ws.data.queue.push(frame);
      else ws.close(1008, 'Too many frames before the connection opened');
    },
    close(ws) {
      ws.data.upstream.close();
    },
  },
  async fetch(request, server) {
    const url = new URL(request.url);
    const client = server.requestIP(request)?.address;
    if (url.pathname === '/healthz') return new Response('ok');
    if (url.pathname.startsWith('/v1/') && request.headers.get('upgrade') === 'websocket') {
      const target = new URL(url.pathname + url.search, api);
      target.protocol = api.protocol === 'https:' ? 'wss:' : 'ws:';
      // Cookie, Origin and Host go on unchanged, as for requests.
      const upstream = new WebSocket(target, {
        headers: {
          cookie: request.headers.get('cookie') ?? '',
          origin: request.headers.get('origin') ?? '',
          host: request.headers.get('host') ?? '',
          'x-forwarded-for': forwardedFor(request, client),
        },
      } as never);
      if (server.upgrade(request, { data: { upstream, queue: [] } })) return undefined;
      upstream.close();
      return new Response('Upgrade failed', { status: 400 });
    }
    if (API_PATHS.some((prefix) => url.pathname.startsWith(prefix)))
      return passOn(request, url, client);
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method not allowed', { status: 405 });
    }
    return file(url.pathname);
  },
});

// The HTTP print server (adr/0111): a web-standard `Request → Response` handler on the worker pool, and
// `createPrintServer`, which serves it with `node:http` on Bun and Node. JSON options in, a PDF out. The
// server never fetches: remote images need a caller with its own `fetch`, which JSON cannot carry. Nothing
// from a request is logged. Server only.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { PrintError, type PrintErrorCode } from './errors';
import { OPENAPI } from './openapi';
import { DEFAULTS, type PrintOptions } from './options';
import { createPrintPool, type PrintPool } from './pool';

export interface PrintServerOptions {
  /** Worker threads, as `createPrintPool`; ignored when `pool` is given. */
  workers?: number;
  /** A pool to print on; the server does not close it. */
  pool?: PrintPool;
  /** When set, every request but health checks needs `Authorization: Bearer <token>`. */
  token?: string;
  /** Largest request body; default 12 MB (10 MB of HTML plus JSON). */
  maxBodyBytes?: number;
  /** Prints waiting or running before new ones get 503; default 100. */
  maxPending?: number;
  /**
   * The most a request may ask for in `limits`; a larger or missing value is lowered to these. Defaults
   * are the library's defaults (1,000 pages, 10 MB of HTML, 30 s).
   */
  limits?: { maxPages?: number; maxHtmlBytes?: number; timeoutMs?: number };
}

type Ceilings = { maxPages: number; maxHtmlBytes: number; timeoutMs: number };

export interface PrintHandler {
  (request: Request): Promise<Response>;
  /** Stops the pool the handler made, after running prints. */
  close(): Promise<void>;
}

const DEFAULT_BODY = 12 * 1024 * 1024;
const DEFAULT_PENDING = 100;

/** HTTP status for each error code; anything else is a 500 with no detail. */
const STATUS: Record<string, number> = {
  'print.invalid_options': 400,
  'html.parse_error': 400,
  'math.parse_error': 400,
  'template.missing_value': 400,
  'request.invalid': 400,
  'auth.unauthorized': 401,
  'route.not_found': 404,
  'route.method_not_allowed': 405,
  'html.too_large': 413,
  'request.too_large': 413,
  'resource.font_missing': 422,
  'resource.image_missing': 422,
  'resource.image_unsupported': 422,
  'render.page_limit': 422,
  'output.pdfa_violation': 422,
  'server.busy': 503,
  'print.cancelled': 503,
  'render.timeout': 504,
};

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...headers },
  });

const failure = (code: string, message: string, path?: string) =>
  json({ error: { code, message, ...(path === undefined ? {} : { path }) } }, STATUS[code] ?? 500);

/** Compares in time that does not depend on where the strings differ. */
function sameText(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

function base64(bytes: Uint8Array): string {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(text);
}

/** Counters for `/metrics`, in Prometheus text format. */
class Metrics {
  readonly requests = new Map<number, number>();
  pages = 0;
  pending = 0;

  count(status: number) {
    this.requests.set(status, (this.requests.get(status) ?? 0) + 1);
  }

  text(): string {
    const lines = [
      '# HELP pageloom_print_requests_total Print requests by HTTP status.',
      '# TYPE pageloom_print_requests_total counter',
      ...[...this.requests]
        .sort(([a], [b]) => a - b)
        .map(([status, n]) => `pageloom_print_requests_total{status="${status}"} ${n}`),
      '# HELP pageloom_print_pages_total Pages printed.',
      '# TYPE pageloom_print_pages_total counter',
      `pageloom_print_pages_total ${this.pages}`,
      '# HELP pageloom_print_pending Prints waiting for a worker or printing.',
      '# TYPE pageloom_print_pending gauge',
      `pageloom_print_pending ${this.pending}`,
    ];
    return `${lines.join('\n')}\n`;
  }
}

/** Reads a body of at most `most` bytes; `undefined` when it is larger, read no further than that. */
async function bodyOf(request: Request, most: number): Promise<Uint8Array | undefined> {
  const length = Number(request.headers.get('content-length') ?? '0');
  if (length > most) return undefined;
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > most) {
      await reader.cancel();
      return undefined;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.length;
  }
  return bytes;
}

/** Reads the print options of a request body: JSON options, or a bare HTML body. */
function optionsOf(type: string, bytes: Uint8Array): PrintOptions | Response {
  const text = new TextDecoder().decode(bytes);
  if (type === 'text/html') return { html: text };
  if (type !== 'application/json') {
    return failure('request.invalid', 'send application/json print options or text/html');
  }
  try {
    const parsed: unknown = JSON.parse(text);
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return failure('request.invalid', 'the body must be a JSON object of print options');
    }
    return parsed as PrintOptions;
  } catch {
    return failure('request.invalid', 'the body is not valid JSON');
  }
}

/** The request's options with its limits no higher than the server's. Other values are left to the checks. */
export function withinCeilings(options: PrintOptions, ceilings: Ceilings): PrintOptions {
  const given = (options as { limits?: unknown }).limits;
  if (
    given !== undefined &&
    (given === null || typeof given !== 'object' || Array.isArray(given))
  ) {
    return options;
  }
  const limits: Record<string, unknown> = { ...(given as Record<string, unknown> | undefined) };
  for (const key of ['maxPages', 'maxHtmlBytes', 'timeoutMs'] as const) {
    const value = limits[key];
    if (value === undefined) limits[key] = ceilings[key];
    else if (typeof value === 'number' && value > ceilings[key]) limits[key] = ceilings[key];
  }
  return { ...options, limits } as PrintOptions;
}

function ceilingsOf(given: PrintServerOptions['limits']): Ceilings {
  const ceilings = { ...DEFAULTS.limits, ...given };
  for (const key of ['maxPages', 'maxHtmlBytes', 'timeoutMs'] as const) {
    if (!Number.isInteger(ceilings[key]) || ceilings[key] < 1) {
      throw new PrintError(
        'print.invalid_options',
        'must be a whole number of 1 or more',
        `limits.${key}`,
      );
    }
  }
  return {
    maxPages: ceilings.maxPages,
    maxHtmlBytes: ceilings.maxHtmlBytes,
    timeoutMs: ceilings.timeoutMs,
  };
}

/** The server's routes as a web-standard handler; serve it with `Bun.serve`, Deno or `createPrintServer`. */
export function createPrintHandler(options: PrintServerOptions = {}): PrintHandler {
  const { serve, close } = handlerOf(options);
  return Object.assign((request: Request) => serve(request), { close });
}

/**
 * The handler in two steps, so the Node adapter can answer from the headers alone: `gate` checks the
 * route, token and load before any body is read, and `print` reads at most `maxBodyBytes`.
 */
function handlerOf(options: PrintServerOptions) {
  if (options.token !== undefined && options.token.length === 0) {
    throw new PrintError('print.invalid_options', 'must not be empty', 'token');
  }
  const own = options.pool === undefined;
  const pool =
    options.pool ?? createPrintPool(options.workers === undefined ? {} : { size: options.workers });
  const most = options.maxBodyBytes ?? DEFAULT_BODY;
  const maxPending = options.maxPending ?? DEFAULT_PENDING;
  const ceilings = ceilingsOf(options.limits);
  const metrics = new Metrics();
  const token = options.token;

  /** A response from the headers alone, or `print` when an allowed print request may send its body. */
  const gate = (request: Request): Response | 'print' => {
    const { pathname } = new URL(request.url);
    if (pathname === '/health') {
      return request.method === 'GET'
        ? json({ status: 'ok' })
        : failure('route.method_not_allowed', 'use GET');
    }
    if (token !== undefined) {
      const given = request.headers.get('authorization') ?? '';
      if (!given.startsWith('Bearer ') || !sameText(given.slice(7), token)) {
        return failure('auth.unauthorized', 'a valid bearer token is required');
      }
    }
    const allowed: Record<string, string> = {
      '/v1/print': 'POST',
      '/metrics': 'GET',
      '/openapi.json': 'GET',
    };
    const method = allowed[pathname];
    if (method === undefined) return failure('route.not_found', 'no such route');
    if (request.method !== method) {
      return failure('route.method_not_allowed', `use ${method}`);
    }
    if (pathname === '/metrics') {
      return new Response(metrics.text(), {
        headers: { 'content-type': 'text/plain; version=0.0.4; charset=utf-8' },
      });
    }
    if (pathname === '/openapi.json') return json(OPENAPI);
    if (metrics.pending >= maxPending) {
      return failure('server.busy', 'too many prints are waiting; try again later');
    }
    if (Number(request.headers.get('content-length') ?? '0') > most) {
      return failure('request.too_large', `the body is over ${most} bytes`);
    }
    return 'print';
  };

  /** Prints a request `gate` let through. Its slot counts from before the body is read. */
  const print = async (request: Request, read: () => Promise<Uint8Array | undefined>) => {
    metrics.pending++;
    try {
      const bytes = await read();
      if (bytes === undefined)
        return failure('request.too_large', `the body is over ${most} bytes`);
      const type = (request.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase();
      const given = optionsOf(type ?? '', bytes);
      if (given instanceof Response) return given;
      let result: Awaited<ReturnType<PrintPool['print']>>;
      try {
        result = await pool.print(withinCeilings(given, ceilings));
      } catch (error) {
        if (error instanceof PrintError) return failure(error.code, error.message, error.path);
        return failure('server.error', 'the print failed');
      }
      metrics.pages += result.pages;
      if ((request.headers.get('accept') ?? '').includes('application/json')) {
        const { pdf, ...rest } = result;
        return json({ ...rest, pdf: base64(pdf) });
      }
      return new Response(result.pdf as Uint8Array<ArrayBuffer>, {
        headers: {
          'content-type': 'application/pdf',
          'content-length': String(result.pdf.length),
          'x-pageloom-pages': String(result.pages),
          'x-pageloom-hash': result.hash,
          'x-pageloom-warnings': String(result.warnings.length),
        },
      });
    } finally {
      metrics.pending--;
    }
  };

  const counted = async (work: () => Response | Promise<Response>): Promise<Response> => {
    let response: Response;
    try {
      response = await work();
    } catch {
      response = failure('server.error', 'the request failed');
    }
    metrics.count(response.status);
    return response;
  };

  const serve = (request: Request) =>
    counted(() => {
      const gated = gate(request);
      return gated === 'print' ? print(request, () => bodyOf(request, most)) : gated;
    });

  const close = async () => {
    if (own) await pool.close();
  };
  return { gate, print, counted, serve, close, most };
}

/** The headers of a Node request as a web `Request` with no body. */
function headersOf(message: IncomingMessage): Request {
  const headers = new Headers();
  for (const [name, value] of Object.entries(message.headers)) {
    if (typeof value === 'string') headers.set(name, value);
    else if (Array.isArray(value)) headers.set(name, value.join(', '));
  }
  return new Request(`http://localhost${message.url ?? '/'}`, {
    method: message.method ?? 'GET',
    headers,
  });
}

/** Reads a Node request body, stopping (and closing the connection) once it passes `most` bytes. */
function readBody(message: IncomingMessage, most: number): Promise<Uint8Array | undefined> {
  return new Promise((resolve, reject) => {
    const chunks: Uint8Array[] = [];
    let size = 0;
    message.on('data', (chunk: Uint8Array) => {
      size += chunk.length;
      if (size > most) {
        message.removeAllListeners('data');
        message.pause();
        resolve(undefined);
      } else chunks.push(chunk);
    });
    message.on('error', reject);
    message.on('end', () => resolve(Buffer.concat(chunks)));
  });
}

async function send(response: Response, out: ServerResponse, close: boolean): Promise<void> {
  out.statusCode = response.status;
  response.headers.forEach((value, name) => {
    out.setHeader(name, value);
  });
  // An unread body cannot be skipped on a kept-alive connection, so the connection ends with the reply.
  if (close) out.setHeader('connection', 'close');
  out.end(new Uint8Array(await response.arrayBuffer()));
}

/** Seconds a client gets to send its headers, and its whole request. */
const HEADERS_TIMEOUT_MS = 10_000;
const REQUEST_TIMEOUT_MS = 60_000;

/** An HTTP server on `node:http` (Bun and Node); call `listen`. Closing it also stops its own pool. */
export function createPrintServer(options: PrintServerOptions = {}): Server {
  const { gate, print, counted, close, most } = handlerOf(options);
  const server = createServer((message, out) => {
    const request = headersOf(message);
    const hasBody = !['GET', 'HEAD'].includes(request.method);
    let unread = hasBody;
    counted(() => {
      const gated = gate(request);
      if (gated !== 'print') return gated;
      return print(request, async () => {
        const bytes = await readBody(message, most);
        unread = bytes === undefined;
        return bytes;
      });
    })
      .then((response) => send(response, out, unread))
      .catch(() => {
        out.statusCode = 500;
        out.setHeader('connection', 'close');
        out.end();
      });
  });
  server.headersTimeout = HEADERS_TIMEOUT_MS;
  server.requestTimeout = REQUEST_TIMEOUT_MS;
  server.on('close', () => {
    void close();
  });
  return server;
}

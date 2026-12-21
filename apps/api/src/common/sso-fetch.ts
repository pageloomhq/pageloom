// Single sign-on requests to identity providers go through the SSRF-safe fetcher (adr/0198).
// @better-auth/sso fetches discovery, token, user info and key URLs with the global `fetch` and
// takes no fetch of its own. Its address check resolves the host once and then lets `fetch` resolve
// it again, so a DNS answer that changes in between (rebinding) could reach an internal address.
// While Better Auth answers an SSO route, `fetch` here goes to `safeFetch` instead, which connects
// to the address it checked. Origins in SSO_TRUSTED_ORIGINS (internal identity providers the
// operator listed) may be private; nothing else may.
import { AsyncLocalStorage } from 'node:async_hooks';
import { SafeFetchError, type SafeFetchOptions, safeFetch } from '@pageloom/net';

interface Scope {
  trusted: ReadonlySet<string>;
  /** For tests: answers in place of DNS. */
  resolve?: SafeFetchOptions['resolve'];
}

const scope = new AsyncLocalStorage<Scope>();
/** An identity provider answer larger than this is refused (discovery and key sets are small). */
const MAX_BYTES = 512 * 1024;
const TIMEOUT_MS = 10_000;

/** True for Better Auth routes that make the SSO plugin fetch an identity provider. */
export function isSsoPath(pathname: string): boolean {
  return /\/api\/auth\/(sso\/|sign-in\/sso$)/.test(pathname);
}

async function bodyOf(init: RequestInit | undefined): Promise<string | Uint8Array | undefined> {
  const body = init?.body;
  if (body === undefined || body === null) return undefined;
  if (typeof body === 'string') return body;
  if (body instanceof URLSearchParams) return body.toString();
  if (body instanceof Uint8Array) return body;
  if (body instanceof ArrayBuffer) return new Uint8Array(body);
  throw new SafeFetchError(
    'URL_INVALID',
    'This request body cannot be sent to an identity provider.',
  );
}

/** `fetch` for one request inside the scope, answered by `safeFetch`. */
export async function ssoFetch(
  input: string | URL | Request,
  init: RequestInit | undefined,
  options: Scope,
): Promise<Response> {
  const request = input instanceof Request ? input : undefined;
  const url = request ? request.url : String(input);
  const method = (init?.method ?? request?.method ?? 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'POST' && method !== 'HEAD') {
    throw new SafeFetchError('URL_INVALID', `${method} is not sent to identity providers.`);
  }
  const headers: Record<string, string> = {};
  new Headers(init?.headers ?? request?.headers).forEach((value, key) => {
    headers[key] = value;
  });
  const body = request && init?.body === undefined ? await request.text() : await bodyOf(init);
  const answer = await scope.exit(() =>
    safeFetch(url, {
      method,
      headers,
      ...(body !== undefined && body !== '' && { body }),
      timeoutMs: TIMEOUT_MS,
      maxBytes: MAX_BYTES,
      allowPrivate: options.trusted.has(new URL(url).origin),
      ...(options.resolve && { resolve: options.resolve }),
    }),
  );
  return new Response(method === 'HEAD' ? null : (answer.body), {
    status: answer.status,
    headers: answer.headers,
  });
}

let installed = false;

/** Replaces the global `fetch` once: inside an SSO scope it is `ssoFetch`, elsewhere unchanged. */
function install(): void {
  if (installed) return;
  installed = true;
  const original = globalThis.fetch;
  const scoped = (input: string | URL | Request, init?: RequestInit) => {
    const current = scope.getStore();
    return current ? ssoFetch(input, init, current) : original(input, init);
  };
  globalThis.fetch = Object.assign(scoped, original) as typeof fetch;
}

/** Runs `fn` with every `fetch` in it going through `ssoFetch`. */
export function withSsoFetch<T>(options: Scope, fn: () => T): T {
  install();
  return scope.run(options, fn);
}

/**
 * Wraps a Better Auth instance so its SSO routes fetch identity providers safely. temenos calls
 * `auth.handler` for every /api/auth request, so the scope covers the plugin's whole answer.
 */
export function scopeSsoFetches(
  auth: { handler: (request: Request) => Promise<Response> },
  trustedOrigins: readonly string[],
): void {
  const trusted = new Set(trustedOrigins.map((origin) => new URL(origin).origin));
  const handle = auth.handler;
  auth.handler = (request) =>
    isSsoPath(new URL(request.url).pathname)
      ? withSsoFetch({ trusted }, () => handle(request))
      : handle(request);
}

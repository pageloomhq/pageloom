// The SSRF-safe fetcher (adr/0140). Every server-side fetch of a URL a user gave goes through it:
// the host is resolved once, every address must be public, and the request goes to the address that
// was checked (TLS still verifies the certificate for the host name), so DNS rebinding cannot
// redirect it. No redirects are followed; time and response size are bounded.
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { checkServerIdentity, type PeerCertificate } from 'node:tls';
import { isPublicAddress } from './address';

export type SafeFetchErrorCode =
  | 'URL_INVALID'
  | 'SCHEME_REFUSED'
  | 'PORT_REFUSED'
  | 'HOST_UNRESOLVED'
  | 'ADDRESS_REFUSED'
  | 'TIMEOUT'
  | 'TOO_LARGE'
  | 'REDIRECT_REFUSED'
  | 'NETWORK';

export class SafeFetchError extends Error {
  constructor(
    readonly code: SafeFetchErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'SafeFetchError';
  }
}

export interface SafeFetchOptions {
  method?: 'GET' | 'POST' | 'HEAD' | 'PUT';
  headers?: Record<string, string>;
  body?: string | Uint8Array;
  /** Default 10 s, for each request when redirects are followed. */
  timeoutMs?: number;
  /**
   * Redirects followed, each target checked again as a new request (images design, section 5:
   * at most 3). Default 0: a 3xx is `REDIRECT_REFUSED`.
   */
  redirects?: number;
  /** Bytes of response body kept; more is `TOO_LARGE`. Default 1 MiB. */
  maxBytes?: number;
  /**
   * Allows `http:` and private addresses. Only for tests and local development, never from
   * user input.
   */
  allowPrivate?: boolean;
  /** For tests: a certificate authority to trust besides the system's. */
  ca?: string;
  /** For tests: answers in place of DNS. */
  resolve?: (host: string) => Promise<string[]>;
}

export interface SafeResponse {
  status: number;
  headers: Headers;
  body: Uint8Array;
  /** The address the request went to. */
  address: string;
}

const ALLOWED_PORTS = new Set(['', '443', '8443']);

async function resolveAll(host: string): Promise<string[]> {
  try {
    return (await lookup(host, { all: true, verbatim: true })).map((entry) => entry.address);
  } catch {
    throw new SafeFetchError('HOST_UNRESOLVED', `The host ${host} could not be resolved.`);
  }
}

/** Checks a URL without fetching it: scheme, port and the addresses its host resolves to. */
export async function checkUrl(
  input: string,
  options: Pick<SafeFetchOptions, 'allowPrivate' | 'resolve'> = {},
): Promise<{ url: URL; address: string }> {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new SafeFetchError('URL_INVALID', 'The URL is not valid.');
  }
  const local = options.allowPrivate === true;
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) {
    throw new SafeFetchError('SCHEME_REFUSED', 'Only https URLs can be fetched.');
  }
  if (url.username || url.password) {
    throw new SafeFetchError('URL_INVALID', 'URLs with a user name or password are refused.');
  }
  if (!local && !ALLOWED_PORTS.has(url.port)) {
    throw new SafeFetchError('PORT_REFUSED', `Port ${url.port} is refused; use 443.`);
  }
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addresses = isIP(host) ? [host] : await (options.resolve ?? resolveAll)(host);
  if (addresses.length === 0) {
    throw new SafeFetchError('HOST_UNRESOLVED', `The host ${host} could not be resolved.`);
  }
  // Every address must be public: a host that also answers with a private one is refused.
  if (!local && !addresses.every(isPublicAddress)) {
    throw new SafeFetchError('ADDRESS_REFUSED', 'The URL leads to an address that is not public.');
  }
  return { url, address: addresses[0] as string };
}

/**
 * Fetches `input` under the rules above. A 3xx is `REDIRECT_REFUSED` unless `redirects` allows
 * following it; each target is checked from the start.
 */
export async function safeFetch(
  input: string,
  options: SafeFetchOptions = {},
): Promise<SafeResponse> {
  const { url, address } = await checkUrl(input, options);
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const pinned = new URL(url);
  pinned.hostname = address.includes(':') ? `[${address}]` : address;
  const timeoutMs = options.timeoutMs ?? 10_000;
  const maxBytes = options.maxBytes ?? 1024 * 1024;
  const signal = AbortSignal.timeout(timeoutMs);
  let response: Response;
  try {
    response = await fetch(pinned, {
      method: options.method ?? 'GET',
      headers: { ...options.headers, host: url.host },
      ...(options.body !== undefined && { body: options.body }),
      redirect: 'manual',
      signal,
      // The connection goes to the checked address; the certificate must still name the host.
      tls: {
        serverName: host,
        ...(options.ca !== undefined && { ca: options.ca }),
        checkServerIdentity: (_name: string, cert: PeerCertificate) =>
          checkServerIdentity(host, cert),
      },
    });
  } catch (error) {
    if (signal.aborted) throw new SafeFetchError('TIMEOUT', `No answer within ${timeoutMs} ms.`);
    throw new SafeFetchError('NETWORK', error instanceof Error ? error.message : 'Network error.');
  }
  // Redirects; 304 Not Modified (a conditional request's answer) and 300 are not.
  if ([301, 302, 303, 307, 308].includes(response.status)) {
    await response.body?.cancel();
    const location = response.headers.get('location');
    const left = options.redirects ?? 0;
    if (location && left > 0 && (options.method ?? 'GET') !== 'POST') {
      let next: string;
      try {
        next = new URL(location, input).href;
      } catch {
        throw new SafeFetchError('URL_INVALID', 'The redirect points to an invalid URL.');
      }
      return safeFetch(next, { ...options, redirects: left - 1 });
    }
    throw new SafeFetchError('REDIRECT_REFUSED', 'The server answered with a redirect.');
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = response.body?.getReader();
  try {
    for (;;) {
      if (!reader) break;
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw new SafeFetchError('TOO_LARGE', `The answer is larger than ${maxBytes} bytes.`);
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof SafeFetchError) throw error;
    if (signal.aborted) throw new SafeFetchError('TIMEOUT', `No answer within ${timeoutMs} ms.`);
    throw new SafeFetchError('NETWORK', error instanceof Error ? error.message : 'Network error.');
  }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { status: response.status, headers: response.headers, body, address };
}

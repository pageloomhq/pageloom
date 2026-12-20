// Uploads to S3-compatible storage (adr/0169) with AWS Signature Version 4, written here with
// WebCrypto so no SDK is needed. Every request goes through the SSRF-safe fetcher.
import { SafeFetchError, safeFetch } from '@pageloom/net';

export interface S3Place {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  pathStyle: boolean;
}

export class S3Error extends Error {
  constructor(
    readonly code: string,
    message: string,
    /** Worth another try: the store or the network failed, not the settings. */
    readonly retryable: boolean,
  ) {
    super(message);
  }
}

const encoder = new TextEncoder();

const hex = (bytes: ArrayBuffer | Uint8Array) =>
  Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');

export async function sha256Hex(data: string | Uint8Array): Promise<string> {
  const bytes = typeof data === 'string' ? encoder.encode(data) : data;
  return hex(await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>));
}

async function hmac(key: string | Uint8Array, data: string): Promise<Uint8Array> {
  const raw = typeof key === 'string' ? encoder.encode(key) : key;
  const imported = await crypto.subtle.importKey(
    'raw',
    raw as Uint8Array<ArrayBuffer>,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  return new Uint8Array(await crypto.subtle.sign('HMAC', imported, encoder.encode(data)));
}

/** RFC 3986 encoding as SigV4 wants it; `/` kept in object keys. */
export function uriEncode(value: string, keepSlash: boolean): string {
  return Array.from(encoder.encode(value), (byte) => {
    const c = String.fromCharCode(byte);
    if (/[A-Za-z0-9\-._~]/.test(c) || (keepSlash && c === '/')) return c;
    return `%${byte.toString(16).toUpperCase().padStart(2, '0')}`;
  }).join('');
}

export interface SignInput {
  method: string;
  url: URL;
  headers: Record<string, string>;
  payloadHash: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** The request time. */
  now: Date;
}

/** The `Authorization` header and the headers it signs (lower-case names, with `x-amz-date`). */
export async function signV4(input: SignInput): Promise<Record<string, string>> {
  const stamp = input.now
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');
  const day = stamp.slice(0, 8);
  const headers: Record<string, string> = {};
  for (const [name, value] of Object.entries(input.headers)) {
    headers[name.toLowerCase()] = value.trim().replace(/\s+/g, ' ');
  }
  headers.host = input.url.host;
  headers['x-amz-date'] = stamp;
  headers['x-amz-content-sha256'] = input.payloadHash;
  const names = Object.keys(headers).sort();
  const query = [...input.url.searchParams.entries()]
    .map(([k, v]) => [uriEncode(k, false), uriEncode(v, false)] as const)
    .sort(([a, x], [b, y]) => (a === b ? (x < y ? -1 : 1) : a < b ? -1 : 1))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');
  const canonical = [
    input.method,
    uriEncode(decodeURIComponent(input.url.pathname), true),
    query,
    names.map((n) => `${n}:${headers[n]}\n`).join(''),
    names.join(';'),
    input.payloadHash,
  ].join('\n');
  const scope = `${day}/${input.region}/s3/aws4_request`;
  const toSign = ['AWS4-HMAC-SHA256', stamp, scope, await sha256Hex(canonical)].join('\n');
  let key = await hmac(`AWS4${input.secretAccessKey}`, day);
  key = await hmac(key, input.region);
  key = await hmac(key, 's3');
  key = await hmac(key, 'aws4_request');
  const signature = hex(await hmac(key, toSign));
  return {
    ...headers,
    authorization: `AWS4-HMAC-SHA256 Credential=${input.accessKeyId}/${scope}, SignedHeaders=${names.join(';')}, Signature=${signature}`,
  };
}

/** The object's URL in either addressing style. */
export function objectUrl(place: S3Place, key: string): URL {
  const base = new URL(place.endpoint);
  const path = uriEncode(key, true);
  if (place.pathStyle) return new URL(`${base.origin}/${uriEncode(place.bucket, false)}/${path}`);
  return new URL(`${base.protocol}//${place.bucket}.${base.host}/${path}`);
}

export interface PutOptions {
  contentType: string;
  allowPrivate: boolean;
  now?: Date;
  timeoutMs?: number;
}

/** Puts one object; throws `S3Error` with the store's own error code when it refuses. */
export async function putObject(
  place: S3Place,
  key: string,
  body: Uint8Array,
  options: PutOptions,
): Promise<{ key: string; etag: string | null }> {
  const url = objectUrl(place, key);
  const headers = await signV4({
    method: 'PUT',
    url,
    headers: { 'content-type': options.contentType, 'content-length': String(body.byteLength) },
    payloadHash: await sha256Hex(body),
    region: place.region,
    accessKeyId: place.accessKeyId,
    secretAccessKey: place.secretAccessKey,
    now: options.now ?? new Date(),
  });
  // `host` is set by the fetcher from the URL.
  delete headers.host;
  let answer: Awaited<ReturnType<typeof safeFetch>>;
  try {
    answer = await safeFetch(url.toString(), {
      method: 'PUT',
      headers,
      body,
      timeoutMs: options.timeoutMs ?? 120_000,
      maxBytes: 64 * 1024,
      allowPrivate: options.allowPrivate,
    });
  } catch (error) {
    if (error instanceof SafeFetchError) {
      const network = error.code === 'TIMEOUT' || error.code === 'NETWORK';
      throw new S3Error(error.code, error.message, network);
    }
    throw error;
  }
  if (answer.status >= 200 && answer.status < 300) {
    return { key, etag: answer.headers.get('etag') };
  }
  // S3 answers `<Error><Code>…</Code><Message>…</Message></Error>`; only those two are kept.
  const text = new TextDecoder().decode(answer.body);
  const code = /<Code>([^<]{1,100})<\/Code>/.exec(text)?.[1] ?? `HTTP_${answer.status}`;
  const message = /<Message>([^<]{1,300})<\/Message>/.exec(text)?.[1] ?? 'The store refused it.';
  throw new S3Error(code, message, answer.status >= 500 || answer.status === 429);
}

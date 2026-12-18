import type { WebhookEvent } from './types';

/** The signature did not match, or is too old. */
export class WebhookSignatureError extends Error {
  override readonly name = 'WebhookSignatureError';
}

export interface VerifyOptions {
  /** How old a signature may be, in seconds. Default 300. */
  toleranceSeconds?: number;
  /** The time to check against, in seconds; for tests. */
  now?: number;
}

const hex = (bytes: ArrayBuffer) =>
  Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');

/** Compares without stopping at the first difference. */
function same(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * Checks the `pageloom-signature` header of a webhook request against the raw body and the
 * endpoint's secret (`whsec_...`), and returns the parsed event. Pass the body exactly as it
 * arrived, before any JSON parsing. While a secret is being rotated, pass both secrets.
 */
export async function verifyWebhook<T = Record<string, unknown>>(
  body: string,
  header: string | null | undefined,
  secret: string | string[],
  options: VerifyOptions = {},
): Promise<WebhookEvent<T>> {
  if (!header) throw new WebhookSignatureError('no pageloom-signature header');
  let timestamp = Number.NaN;
  const signatures: string[] = [];
  for (const part of header.split(',')) {
    const [key, value] = part.trim().split('=', 2);
    if (key === 't') timestamp = Number(value);
    else if (key === 'v1' && value) signatures.push(value);
  }
  if (!Number.isInteger(timestamp) || signatures.length === 0) {
    throw new WebhookSignatureError('malformed pageloom-signature header');
  }
  const now = options.now ?? Math.floor(Date.now() / 1000);
  if (Math.abs(now - timestamp) > (options.toleranceSeconds ?? 300)) {
    throw new WebhookSignatureError('signature too old');
  }
  const data = new TextEncoder().encode(`${timestamp}.${body}`);
  for (const s of Array.isArray(secret) ? secret : [secret]) {
    const key = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(s),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign'],
    );
    const expected = hex(await crypto.subtle.sign('HMAC', key, data));
    if (signatures.some((sig) => same(sig, expected))) return JSON.parse(body) as WebhookEvent<T>;
  }
  throw new WebhookSignatureError('signature does not match');
}

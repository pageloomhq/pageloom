// Signed links in delivery mail (adr/0169): a download link that lasts as long as the job's file,
// and a one-click unsubscribe link per recipient. Nothing is stored: the token carries what it is
// for and an HMAC made with a key derived from BETTER_AUTH_SECRET.
import { env } from '../../config/env';

type Purpose = 'download' | 'unsubscribe';

const encoder = new TextEncoder();
let key: Promise<CryptoKey> | undefined;

function signingKey(): Promise<CryptoKey> {
  key ??= (async () => {
    const raw = await crypto.subtle.digest(
      'SHA-256',
      encoder.encode(`pageloom delivery links\0${env.BETTER_AUTH_SECRET}`),
    );
    return crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, [
      'sign',
      'verify',
    ]);
  })();
  return key;
}

const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64url');

async function sign(parts: string[]): Promise<string> {
  const payload = encoder.encode(JSON.stringify(parts));
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', await signingKey(), payload));
  return `${b64(payload)}.${b64(mac)}`;
}

async function open(token: string, purpose: Purpose): Promise<string[] | null> {
  const [payload, mac, extra] = token.split('.');
  if (!payload || !mac || extra !== undefined || token.length > 1000) return null;
  const bytes = Buffer.from(payload, 'base64url');
  const sent = Buffer.from(mac, 'base64url');
  // Only the canonical spelling: the decoder ignores a last character's spare bits, so a link
  // with a changed last character could otherwise still open.
  if (b64(bytes) !== payload || b64(sent) !== mac) return null;
  const ok = await crypto.subtle.verify('HMAC', await signingKey(), sent, bytes);
  if (!ok) return null;
  try {
    const parts = JSON.parse(bytes.toString()) as unknown;
    if (!Array.isArray(parts) || parts[0] !== purpose) return null;
    if (!parts.every((p) => typeof p === 'string')) return null;
    return parts.slice(1) as string[];
  } catch {
    return null;
  }
}

/** A link token for a job's file, good until `expiresAt`. */
export function downloadToken(workspaceId: string, jobId: string, expiresAt: Date) {
  return sign(['download', workspaceId, jobId, String(expiresAt.getTime())]);
}

export async function readDownloadToken(token: string, now = new Date()) {
  const parts = await open(token, 'download');
  if (!parts || parts.length !== 3) return null;
  const [workspaceId, jobId, until] = parts as [string, string, string];
  if (Number(until) <= now.getTime()) return { workspaceId, jobId, expired: true };
  return { workspaceId, jobId, expired: false };
}

/** A token that stops a workspace's delivery mail to one address. */
export function unsubscribeToken(workspaceId: string, email: string) {
  return sign(['unsubscribe', workspaceId, email.toLowerCase()]);
}

export async function readUnsubscribeToken(token: string) {
  const parts = await open(token, 'unsubscribe');
  if (!parts || parts.length !== 2) return null;
  const [workspaceId, email] = parts as [string, string];
  return { workspaceId, email };
}

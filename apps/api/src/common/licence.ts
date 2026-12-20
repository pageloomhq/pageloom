// Self-hosted licences (build item 5.12a, adr/0190; docs/design/backend.md, "Self-hosting"). A
// licence is a text file signed with Pageloom's Ed25519 key and checked offline here: no call home.
// In the cloud (`DEPLOYMENT_MODE=cloud`) nothing in this file applies.
//
// Format: `pageloom-licence-1.<payload>.<signature>`, both base64url; the payload is JSON and the
// signature covers the payload's bytes. The key ID inside the payload picks the public key.
import { ForbiddenException } from 'temenos';
import { env } from '../config/env';

const PREFIX = 'pageloom-licence-1';
/** Days after a licence ends during which nothing changes; then editing stops, generation goes on. */
export const GRACE_DAYS = 30;
const DAY_MS = 86_400_000;

/**
 * Public keys by ID (raw Ed25519, base64url). `dev-2026` signs test and local licences; its private
 * key is in `scripts/licence.ts`, so it is refused when NODE_ENV is production. The production
 * key is added here once Akhil makes it (`bun scripts/licence.ts keygen`) and keeps its private half.
 */
const KEYS: Readonly<Record<string, { key: string; dev: boolean }>> = {
  'dev-2026': { key: 'G7YsE1GsiRjLFtQ1OPD80M14rZJZJ35_nQHvplxE-cs', dev: true },
};

export const LICENCE_PLANS = ['business', 'enterprise'] as const;

export interface Licence {
  id: string;
  keyId: string;
  /** Who it was sold to, shown to staff. */
  customer: string;
  plan: (typeof LICENCE_PLANS)[number];
  /** ISO times. */
  issuedAt: string;
  expiresAt: string;
}

export type LicenceStatus = 'missing' | 'invalid' | 'active' | 'grace' | 'expired';

export interface LicenceState {
  mode: 'cloud' | 'self-hosted';
  status: LicenceStatus | 'cloud';
  licence: Licence | null;
  /** Why a licence was not accepted; never the licence text. */
  problem: string | null;
  /** When editing stops (end plus the grace days). */
  readOnlyFrom: string | null;
}

const decode = (text: string) => Buffer.from(text, 'base64url');
const canonical = (text: string) => decode(text).toString('base64url') === text;

function isLicence(value: unknown): value is Licence {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    ['id', 'keyId', 'customer', 'issuedAt', 'expiresAt'].every((k) => typeof v[k] === 'string') &&
    (LICENCE_PLANS as readonly unknown[]).includes(v.plan) &&
    !Number.isNaN(Date.parse(v.expiresAt as string)) &&
    !Number.isNaN(Date.parse(v.issuedAt as string))
  );
}

/** Checks a licence's signature and shape; `production` refuses development keys. */
export async function verifyLicence(
  text: string,
  production = process.env.NODE_ENV === 'production',
): Promise<{ licence: Licence } | { problem: string }> {
  const parts = text.trim().split('.');
  if (parts.length !== 3 || parts[0] !== PREFIX || text.length > 4096) {
    return { problem: 'Not a Pageloom licence.' };
  }
  const [, payload, signature] = parts as [string, string, string];
  if (!canonical(payload) || !canonical(signature)) return { problem: 'Not a Pageloom licence.' };
  let claimed: unknown;
  try {
    claimed = JSON.parse(decode(payload).toString());
  } catch {
    return { problem: 'Not a Pageloom licence.' };
  }
  if (!isLicence(claimed)) return { problem: 'The licence is missing fields.' };
  const known = KEYS[claimed.keyId];
  if (!known) return { problem: 'The licence was signed with an unknown key.' };
  if (known.dev && production)
    return { problem: 'Development licences do not work in production.' };
  const key = await crypto.subtle.importKey('raw', decode(known.key), 'Ed25519', false, ['verify']);
  const ok = await crypto.subtle.verify('Ed25519', key, decode(signature), decode(payload));
  return ok ? { licence: claimed } : { problem: 'The licence signature does not match.' };
}

/** Where a checked licence stands at `now`. */
export function statusAt(
  licence: Licence,
  now: Date,
): { status: LicenceStatus; readOnlyFrom: string } {
  const ends = Date.parse(licence.expiresAt);
  const readOnly = ends + GRACE_DAYS * DAY_MS;
  const status = now.getTime() < ends ? 'active' : now.getTime() < readOnly ? 'grace' : 'expired';
  return { status, readOnlyFrom: new Date(readOnly).toISOString() };
}

let checked: Promise<{ licence: Licence } | { problem: string } | null> | undefined;

/** A replacement licence for tests; deployments restart after changing `LICENCE`. */
let replaced: string | null | undefined;

/** The deployment's licence state, checked once per process. */
export async function licenceState(now = new Date()): Promise<LicenceState> {
  if (env.DEPLOYMENT_MODE === 'cloud') {
    return { mode: 'cloud', status: 'cloud', licence: null, problem: null, readOnlyFrom: null };
  }
  checked ??= (async () => {
    const text = replaced !== undefined ? replaced : (env.LICENCE ?? null);
    return text === null ? null : verifyLicence(text);
  })();
  const result = await checked;
  const base = { mode: 'self-hosted' as const, licence: null, problem: null, readOnlyFrom: null };
  if (result === null) return { ...base, status: 'missing' };
  if ('problem' in result) return { ...base, status: 'invalid', problem: result.problem };
  return { ...base, licence: result.licence, ...statusAt(result.licence, now) };
}

/** Tests only: checks `text` instead of `LICENCE` from now on. */
export function replaceLicence(text: string | null): void {
  replaced = text;
  checked = undefined;
}

/**
 * The plan every workspace of a self-hosted deployment has: the licence's while it is checked
 * (also after it ends: generation goes on), else Free. `null` in the cloud, where billing decides.
 */
export async function licencePlan(): Promise<Licence['plan'] | 'free' | null> {
  const state = await licenceState();
  if (state.mode === 'cloud') return null;
  return state.licence?.plan ?? 'free';
}

/** 403 LICENCE_EXPIRED once a self-hosted licence ended more than the grace days ago. */
export async function assertEditable(): Promise<void> {
  const state = await licenceState();
  if (state.status === 'expired') {
    throw new ForbiddenException(
      'The licence ended; templates are read-only until it is renewed. Generation still works.',
      { code: 'LICENCE_EXPIRED' },
    );
  }
}

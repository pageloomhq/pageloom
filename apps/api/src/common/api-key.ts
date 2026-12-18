// What the current request's API key allows (adr/0141). A browser session has no key: it is live
// and unpinned.
import { currentApiKey } from '@temenosjs/api-keys';
import { ForbiddenException } from 'temenos';
import type { KeyData } from '../auth/api-keys';

/** Scopes a key may carry; `read` is every GET a member may make. */
export const SCOPES = ['read', 'generate', 'templates', 'release', 'webhooks', 'audit'] as const;
export type Scope = (typeof SCOPES)[number];

/** The current request's key, or `null` for a session. */
export function keyOf() {
  return currentApiKey<KeyData>();
}

/** True when the request uses a test key: free, and every PDF watermarked. */
export function isTest(): boolean {
  return keyOf()?.data?.test === true;
}

/**
 * The version choice of a generation, with the key's environment applied: a pinned key uses its
 * environment, and naming another environment or a version number is refused.
 */
export function pinned<T extends { environment?: 'production' | 'staging'; version?: number }>(
  body: T,
): T {
  const environment = keyOf()?.data?.environment;
  if (!environment) return body;
  if (body.version !== undefined || (body.environment && body.environment !== environment)) {
    throw new ForbiddenException(`This API key only generates from ${environment}.`, {
      code: 'KEY_PINNED',
      details: { environment },
    });
  }
  return { ...body, environment };
}

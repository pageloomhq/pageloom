// Better Auth's own rate limits (sign-in, sign-up, two-factor codes) on the client address temenos
// worked out and in the shared cache. Left to itself Better Auth reads X-Forwarded-For, which a client
// can type (a new address per attempt) or pad (every padded request in one shared bucket), and counts
// in each instance's memory.
import { cache, currentRequest } from 'temenos';

/** Set here from the request's own address; whatever a client sends under this name is replaced. */
export const CLIENT_IP_HEADER = 'x-pageloom-client-ip';

/** The request with CLIENT_IP_HEADER set to the address temenos trusts (TRUST_PROXY), or removed. */
export function withClientIp(request: Request): Request {
  const headers = new Headers(request.headers);
  headers.delete(CLIENT_IP_HEADER);
  const ip = currentRequest()?.ip;
  if (ip) headers.set(CLIENT_IP_HEADER, ip);
  return new Request(request, { headers });
}

/**
 * Fixed windows counted in the shared cache (Redis when set), so limits hold across instances. A
 * cache failure lets the attempt through: temenos's per-address limit on every route still applies.
 */
export const rateLimitStorage = {
  async consume(
    key: string,
    rule: { window: number; max: number },
  ): Promise<{ allowed: boolean; retryAfter: number | null }> {
    let count: number;
    try {
      count = await cache.increment(`auth-rate:${key}`, { ttl: rule.window });
    } catch {
      return { allowed: true, retryAfter: null };
    }
    return count <= rule.max
      ? { allowed: true, retryAfter: null }
      : { allowed: false, retryAfter: rule.window };
  },
};

/** Wraps `auth.handler` so every /api/auth request carries the trusted client address. */
export function passClientIp(auth: { handler: (request: Request) => Promise<Response> }): void {
  const handle = auth.handler;
  auth.handler = (request) => handle(withClientIp(request));
}

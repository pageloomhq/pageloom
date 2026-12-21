# 0198. Single sign-on through the safe fetcher; trusted proxies for client addresses

- Status: accepted
- Date: 2026-12-21

## Context

Two security gaps were left open for Akhil's review after Phase 5, and he asked for "what is right
for production" (2026-12-21):

1. `@better-auth/sso` fetches identity provider URLs (discovery, token, user info, key set) with the
   global `fetch` (adr/0195). Its own check resolves the host and refuses private addresses, but the
   connection resolves the name again, so a DNS answer that changes in between (rebinding) can still
   reach an internal address. The plugin takes no fetch of its own.
2. The self-hosted studio server passes every api request on, so the api saw one client address for
   everyone: one shared rate limit and no useful address in the audit log. temenos ignores
   `X-Forwarded-For` unless `security.trustProxy` is set.

## Decision

- `apps/api/src/common/sso-fetch.ts`: while Better Auth answers an SSO route (`/api/auth/sso/*`,
  `/api/auth/sign-in/sso`), an `AsyncLocalStorage` scope is active and the global `fetch` (replaced
  once at start) sends each request through `@pageloom/net`'s `safeFetch`: https and port 443/8443
  only, every resolved address public, the connection pinned to the checked address, no
  redirects, 10 s, 512 KB. Origins in `SSO_TRUSTED_ORIGINS` may be private or plain http (internal
  identity providers the operator listed). Outside the scope `fetch` is untouched. The scope wraps
  `auth.handler`, which temenos calls for every `/api/auth` request.
- `TRUST_PROXY` (api env, default 0 = off) becomes temenos `security.trustProxy`. The studio server
  (`docker/self-host/web-server.ts`) appends the address it sees to `X-Forwarded-For` for requests
  and live sockets. Compose sets 1 (`PAGELOOM_TRUST_PROXY`); the Helm chart sets 1, or 2 with its
  ingress, overridable with `trustProxy`. temenos counts from the right, so what a client typed
  is never taken unless the count is set too high (documented in docs/self-hosting.md).

## Consequences

- No exception to "every URL fetch goes through the SSRF-safe fetcher" remains for SSO.
- Replacing the global `fetch` is process-wide; the scope limits its effect to SSO routes, and a
  test checks `fetch` is unchanged outside it. A future plugin release that accepts a fetch
  function should replace this.
- An identity provider that answers with a redirect, or with more than 512 KB, now fails sign-in.
- Operators with another proxy in front must raise `TRUST_PROXY`; leaving it low is safe (a shared
  limit), setting it too high lets clients choose their address.

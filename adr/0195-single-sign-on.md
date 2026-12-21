# 0195. Single sign-on with @better-auth/sso

- Status: accepted
- Date: 2026-12-21

## Context

5.11 lists SSO; overview.md names it among the enterprise needs. Akhil approved
`@better-auth/sso` pinned (card, 2026-12-21). It is the Better Auth plugin for OIDC and SAML
identity providers, registered per organization (our workspace), with domain verification.

## Decision

- `@better-auth/sso` 1.7.29, the same version as `better-auth` (its peer), pinned. Its new
  transitive dependencies (samlify, xml-crypto, @xmldom/xmldom, fast-xml-parser, tldts) all fall
  inside the 14-day age rule through bunfig's `minimumReleaseAge`.
- Table `sso_provider` (migration 0027) beside Better Auth's own tables, no RLS (Better Auth reads
  it before any tenant is known). `oidc_config` and `saml_config` are **sealed at rest**: a Drizzle
  column type in `@pageloom/db` calls a codec the api sets at start (`useSecretCodec` with temenos
  `encrypt`/`decrypt`, `ENCRYPTION_KEY`). The register route's echo of the client secret and keys is
  removed from its answer.
- Rules on top of the plugin (`auth/sso-hooks.ts`, run from the existing auth hooks): every
  provider belongs to a workspace (`organizationId` required, 422 `SSO_WORKSPACE_REQUIRED`); the plan
  must include the new `sso` feature (Business and Enterprise; 403 `PLAN_REQUIRED`); the plugin's own
  check allows only owners and admins; a workspace that requires two-factor refuses provider changes
  from a member without it; at most 10 providers per user.
- Domain verification is on (`_pageloom-sso-<providerId>.<domain>` TXT record): nobody signs in
  through a provider until its domain is verified.
- People who sign in through a provider join its workspace as **viewers** (the plugin's types know
  only member/admin; we return `viewer`); an owner or admin promotes them.
- Audit: `sso.provider_registered`, `sso.provider_updated`, `sso.provider_deleted`,
  `sso.domain_verified`, and `member.joined` with `via: sso:<providerId>` when someone joins.
- Outbound fetches: the plugin fetches the IdP's discovery document, token, userinfo and JWKS
  itself, not through `@pageloom/net`'s `safeFetch`. It refuses non-public hosts (literal and after
  DNS resolution) and redirects, unless the origin is in `trustedOrigins`; we set those from
  `SSO_TRUSTED_ORIGINS` (empty by default) for internal IdPs on self-hosted installs. This is an
  accepted exception to "every URL fetch goes through the SSRF-safe fetcher", for review.
  Superseded by adr/0198: these fetches now go through `safeFetch`.
- Studio: Single sign-on page (`/w/:w/sso`: add an OIDC provider, DNS record, check, remove) and
  "Sign in with single sign-on" on the sign-in page.

## Consequences

- Gaps: SAML is accepted by the API but the studio form is OIDC only; no "SSO required" workspace
  setting (members may still use passwords); no SCIM provisioning or role mapping from IdP groups;
  the plugin's provider list reads every provider and filters by membership (fine at our scale);
  a provider whose settings were sealed with a key no longer configured cannot be read (500), so key
  rotation must keep old keys in `ENCRYPTION_KEYS_PREVIOUS`.

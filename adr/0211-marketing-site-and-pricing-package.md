# 0211. Marketing site, and the price list as its own package

- Status: accepted
- Date: 2026-12-21

## Context

Phase 6 asks for a marketing site with pricing, a template gallery and comparison pages (OT.6:
gallery pages, comparison and use-case pages, `llms.txt`). The pricing page must show the prices the
API charges, but the price list lived in `apps/api/src/common/billing/catalogue.ts`, and an app must
not import another app. Hosting is not decided yet (later, with approval).

## Decision

- `@pageloom/pricing` (`packages/pricing`, no dependencies, portable): the price list moved
  unchanged from the API (currencies, providers by country, plans, packs, `catalogue`) plus `PLANS`
  and the numeric limits per plan (`PLAN_LIMITS`, `hasLiveKeys`). The API's `catalogue.ts`
  re-exports it and `entitlements.ts` builds its rules from it, so behaviour is unchanged.
- `apps/site` builds static files like the docs (adr/0210, same Markdown renderer and relative
  links): home, pricing (every currency in data attributes, a small script switches them and
  remembers the choice; US dollars without scripts), template gallery (an index by category and one
  page per layout with each style's sample PDFs made at build time by the worker's renderer), the
  comparison pages from `docs/launch/*.md`, `llms.txt` and `robots.txt`. The docs are built into
  `docs/` of the same folder, so one upload serves both.
- Claims on the site are things the product does today; numbers come from code (prices, limits) or
  from checked-in benchmark pages.

## Consequences

- Changing a price changes the API, the studio's Billing page and the site together.
- The gallery shows no page pictures yet: making them needs a server rasteriser (none is approved;
  no browser in production). Visitors open the sample PDFs instead.
- Not hosted or published; analytics and a status page come with 6.5.

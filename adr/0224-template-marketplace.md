# 0224. Template marketplace

- Status: accepted (built while Akhil was away; choices listed for his review)
- Date: 2026-12-21

## Context

Phase 7 lists a marketplace: designers sell or share templates and Pageloom takes a share of sales.
Selling needs real payments, payouts to designers, tax handling and terms, none of which exist before
launch (payments are mocked). Sharing needs none of them, and template bundles (adr/0192) already move
a template with its pictures and fonts between workspaces.

## Decision

- Free sharing only. A workspace lists one published version of a template
  (`PUT .../templates/:t/listing`), with a one-line summary, a description, a category (invoices,
  certificates, letters, reports, resumes, contracts, labels, other), up to 8 tags, and a PNG of the
  first page drawn by the studio's engine. Listing again replaces the version; one listing per
  template. Listing needs `agree: true`: the workspace owns the design, its pictures and fonts, and
  lets anyone use copies.
- The listing keeps its own bundle and picture in storage, so later edits or deleting the template
  change nothing until it is listed again. Unlisting deletes both; installed copies stay.
- Every workspace browses listed templates (`GET .../marketplace`, most installed or newest, 24 a
  page, search on name, summary and tags with ILIKE wildcards escaped) and installs a copy
  (`POST .../marketplace/:id/install`), imported as a bundle, so every file is checked again. Free.
- Data (migration 0030): `marketplace_listing` with row-level security. A second policy lets every
  workspace read rows whose status is `listed`. An install counts itself through a third policy that
  allows an update of one listed row named by the transaction setting `app.listing_install`.
- Listing and unlisting take the workspace `update` permission (owners and admins); installing takes
  content `write`, as an import does.
- Platform staff take a listing down (`POST /v1/admin/marketplace/:id/remove`, hidden): its status
  becomes `removed`, it is hidden from others, and the publisher cannot list that template again.
- The preview picture is checked: PNG signature, at most 1 MB, at most 2000 × 2000 pixels.

## Left for later (for Akhil's review)

- Selling templates, the revenue share, payouts (for example Stripe Connect), refunds and tax.
- Reports from users, reviews and ratings, publisher profiles, featured templates.
- A public catalogue on the marketing site (today only signed-in workspaces browse it).
- Moderation before listing: listings go live at once; staff can only take them down after.

## Consequences

- `bundlesService.pack` returns the bundle bytes; the export route and the marketplace share it.
- The studio adds a Marketplace page and a marketplace section on each template's page.

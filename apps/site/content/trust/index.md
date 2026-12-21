# Trust centre

Pageloom makes documents that people rely on: invoices, contracts, certificates, statements. This
page says how we protect the data you send and the documents we make, what is built today and what
is still to come before launch. We keep it current; each item names where it lives in the product.

## Your data

- **Data in, PDF out.** The data you send for a PDF is used to make it and is not stored, unless you
  start a job (its records are stored encrypted until the job is done) or keep the PDF in your
  workspace archive.
- **Finished files expire.** Job files are deleted after the number of days your workspace sets
  (30 by default). The archive keeps PDFs only when you turn it on, for as long as you choose.
- **Nothing sensitive in logs.** Logs never hold API keys, secrets, the data you send or picture
  bytes. Support works from request IDs and render reports.
- **Pictures are cleaned.** Uploaded pictures lose their metadata (camera, place) before they are
  stored.
- **Your workspace only.** Every table carries the workspace ID, and the database itself refuses rows
  from another workspace (row-level security), tested on every change.

## Access

- Roles per workspace: owner, admin, editor and viewer.
- Two-factor sign-in for every account.
- API keys are shown once, stored as hashes, limited to the scopes you choose, and can be renewed
  with a grace period. Test keys can never spend credits.
- Single sign-on (SAML and OIDC) for Enterprise is being built.

## Audit

Every change and security event is recorded with who did it, what changed, when, and the request it
came from. The audit log is insert-only and hash-chained per workspace, so a removed or edited entry
breaks the chain, and it is sealed every day. Owners can filter and export it, or stream every event
to their own systems with a signed webhook.

## Hostile input

Templates, data, HTML and uploaded files are treated as untrusted:

- No JavaScript runs, ever. Expressions in templates use our own evaluator with step and depth
  limits; patterns use a linear-time regular expression engine.
- Every fetch of a remote picture, font or data link goes through one fetcher that refuses private
  and internal addresses, follows redirects only to public ones, and limits size and time.
- Size, depth and page limits stop documents and files that are built to exhaust memory.

## Documents people can trust

- The same template version and data always make the same bytes, so a PDF can be checked later.
- PDFs can carry a digital signature (PAdES) with a trusted timestamp, and e-invoices are PDF/A-3
  with their structured data attached.
- Forms that anyone can fill in have a report link, and staff can suspend a workspace that misuses
  them to imitate banks, governments or other companies.

## Running Pageloom yourself

The same engine runs in your own cloud or offline with Docker Compose or Kubernetes, under a licence
that is checked offline. See the [self-hosting guide](/docs/guides/self-hosting).

## Before launch

These are planned and not done yet. We will not claim them until they are:

| Item | Status |
|---|---|
| Independent penetration test | Planned before public launch |
| SOC 2 Type I, then Type II | Preparing; not audited |
| ISO 27001 | After launch |
| List of sub-processors (hosting, email, payments) | Published when hosting is chosen |
| Status page with uptime history | Built with monitoring, before launch |
| Lawyer-reviewed terms, privacy notice and DPA | Drafts below; not in force |

## Reporting a vulnerability

Please report security problems privately through
[GitHub's private vulnerability reporting](https://github.com/pageloomhq/pageloom/security/advisories/new).
We aim to answer within three working days and to agree a disclosure date with you.

## Legal drafts

- [Terms of service](/legal/terms)
- [Privacy notice](/legal/privacy)
- [Data processing agreement](/legal/dpa)
- [Acceptable use](/legal/acceptable-use)

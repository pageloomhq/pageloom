# API, backend, security, audit and business model

## API

One Elysia app for the web app (sessions, Eden Treaty) and developers (API keys, OpenAPI). Rendering in queue-fed workers.

| Endpoint | Purpose |
|---|---|
| `POST /v1/templates` | Create (designed or HTML), blank, from starter or import |
| `PUT /v1/workspaces/:w/templates/:id/draft` | Save the draft with its revision (adr/0134; editor commands come with Phase 4) |
| `POST /v1/workspaces/:w/templates/:id/publish` | New immutable version (records engine version, profile, requires); breaking data schema changes need `acceptBreaking` (adr/0162) |
| `POST /v1/workspaces/:w/templates/:id/regression` | Free regression check: each sample data set laid out with the published version and the draft; changed pages, warnings, schema changes, engine notes (adr/0162) |
| `PUT /v1/workspaces/:w/templates/:id/environments/:env` | Deploy a version to staging or production; `POST .../rollback` goes back |
| `GET /v1/workspaces/:w/templates/:id/resolve` | The version for an environment or number, checked against this engine |
| `GET /v1/templates/:id/schema` | JSON Schema plus rules |
| `POST /v1/workspaces/:w/templates/:id/validate` | Free dry run: data stage, `layout: true` adds layout without a PDF (adr/0137) |
| `POST /v1/workspaces/:w/templates/:id/generate` | One PDF now, streamed (adr/0135); signed link with jobs |
| `POST /v1/workspaces/:w/html/render` | Raw HTML with the native renderer; `/html/validate` dry run; HTML templates (`kind: 'html'`) generate like any template (adr/0145) |
| `POST /v1/workspaces/:w/templates/import` | HTML, pdfme or PDF form (adr/0146); bundles later |
| `GET /v1/starters`, `GET /v1/starters/:id` | Starter templates, public; `starter` on create copies one (adr/0163) |
| `POST/GET .../templates/:t/public-links`, `DELETE .../public-links/:id` | Public form links: live (owners, admins) or test; token shown once, stored hashed (adr/0163) |
| `GET /v1/public/forms/:token`, `POST .../:token/pdf` | Public form: name and data schema only; PDF charged to the workspace for live links; 404 alike for unknown, expired, used-up, revoked (adr/0163) |
| `POST /v1/workspaces/:w/jobs` | Bulk or async: zip or merged, per-row naming (adr/0136); `GET .../jobs/:id` for status and link |
| `POST /v1/workspaces/:w/assets` | Upload an image (`/import` copies one from a link); list, content by variant, soft delete (adr/0142); payload images and `maxDpi` prepared before each render (adr/0143); PDFs for section backgrounds (adr/0146) |
| `POST /v1/workspaces/:w/webhooks` | Endpoints for job, template and credit events (key events with keys); signed, retried 3 days, replay (adr/0140) |
| `GET /v1/billing/catalogue`, `GET/PUT /v1/workspaces/:w/billing...` | Prices by country; plan, account, checkouts, renew, cancel (adr/0167) |
| `/v1/workspaces/:w/schedules` | Bulk jobs on a cron schedule from kept records or a data link (adr/0168) |
| `POST /v1/workspaces/:w/spreadsheets/read` | CSV or .xlsx to a template's records: mapping, grouping, data problems; then `POST .../jobs` (adr/0168) |
| `GET /v1/workspaces/:w/credits`, `.../usage` | Balance, plan, ledger and usage (adr/0138); `POST /v1/admin/workspaces/:w/credits` grants |
| `POST /v1/workspaces/:w/api-keys` | `sk_live_`/`sk_test_` keys: scopes, environment pin, renew with grace, revoke (adr/0141) |
| `GET /v1/workspaces/:w/audit-events` | Audit log: filters, `/export` (JSON lines), `/verify` (hash chain); adr/0139 |
| `/v1/workspaces/:w/delivery-targets` | Email lists and S3 buckets a job's file is sent to (`deliverTo` on jobs and schedules), test sends, `.../jobs/:id/deliveries`; mail carries a download link and one-click unsubscribe (adr/0169) |
| `GET /v1/key` | The key a request carries (workspace, scopes, test): the connection test of the Zapier, Make and n8n apps in `integrations/` (adr/0170) |
| `POST /v1/workspaces/:w/templates/:t/assistant` | One turn of the AI template assistant: JSON steps over editor commands, the studio applies them as one undo step; daily turns per plan (adr/0171) |

**For developers:** the reference at `/docs` and in `docs/api/openapi.json` (checked in CI), the guide `docs/api/README.md`, and `@pageloom/sdk` with the `pageloom` CLI and HTML `preview` (adr/0149).

**Conventions:** camelCase JSON over HTTPS, `/v1`; one error shape `{ statusCode, error, message, code, requestId }` (temenos, adr/0133) listing every validation problem in `fields`; request IDs; cursor pagination; rate-limit headers; `Idempotency-Key` on every POST (never billed twice); additive changes anytime, breaking changes need `/v2` with 12 months of support. **Environments:** draft, staging, production; keys pinned to an environment or version; rollback.

**Generation flow:** authenticate, rate limit, idempotency → load published version, validate (errors free) → check credits → render directly or queue → worker prepares images and fonts from caches, runs `generatePdf`, applies overlays, streams to storage → one usage event and one ledger debit in the job's completion transaction (a direct generation is debited after layout and refunded if unfinished, adr/0138) → PDF, signed link or signed webhook.

**Storage:** PostgreSQL + Drizzle: workspaces, members, roles (Better Auth), templates and immutable versions (JSONB), assets, jobs, idempotency keys, usage events, append-only credit ledger, subscriptions, webhooks and deliveries, audit log, feature flags; workspace ID on every table with row-level security. Files in S3-compatible storage; queues in Redis.

## Security, privacy, audit

- Isolation: workspace scoping plus row-level security, tested; roles, two-factor, SSO; keys shown once, hashed, scoped, renewable with grace period.
- Hostile input: size limits, content checks, worker time and memory limits; expressions never run JavaScript; patterns on re2js; all fetches through the SSRF-safe fetcher.
- Privacy: payloads in memory, not stored unless chosen; PDFs expire per workspace; image metadata stripped; no keys, payloads or image bytes in logs; data residency; DPAs (GDPR, CCPA, LGPD, DPDP…).
- Audit: every change and security event with actor, target, before/after, IP, request ID; same transaction; insert-only; hash-chained per workspace and sealed daily to write-once storage; filter, export, stream; up to 7 years.
- Trust and safety: terms forbid forgery; monitoring for templates imitating banks or governments; verification QR codes.
- Operations: encryption, tested backups, 99.9% uptime target, status page, runbooks, pen test before launch.

## Business model and editions

| Edition | Who runs it | Paid by |
|---|---|---|
| Cloud API | Us | Credits or plans, per page |
| Self-hosted Business | Customer | Annual licence by capacity |
| Self-hosted Enterprise | Customer, including offline | Contract with SLA, LTS releases |
| Embedded (partners) | A SaaS in its product | Annual fee plus per customer or revenue share |

Plans: Free (test keys, watermarked), Starter, Pro, Business, Enterprise. Test keys free and watermarked; live keys billed. Each successful page = one usage event and one debit; failed, invalid and dry runs free; prepaid credits, alerts, auto top-up; HTML pages and AI actions weighted. Entitlements via `can(org, 'feature')` and `limit(org, 'name')`; cloud from billing, self-hosted from a signed licence file, partners from contract; one `DEPLOYMENT_MODE` switch. Billing (adr/0167): price list in code per currency (USD, EUR, GBP, INR, BRL); the billing country picks currency and provider (Stripe, Razorpay in India, Mercado Pago in Brazil) through temenos's `Payments` contract (mocked until launch); plans renew by a paid checkout with 7 grace days.

Self-hosting: Docker images (api, worker, web), Compose and Helm, private registry with per-customer tokens; licences signed with our private key, verified offline; after expiry plus 30-day grace, editing read-only but generation continues; counts-only usage reports (offline: signed monthly file); no browser to install. Packages: free TypeScript SDK; commercial `@pageloom/engine` and `@pageloom/designer` with licence keys.

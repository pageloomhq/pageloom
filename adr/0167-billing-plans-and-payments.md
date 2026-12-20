# 0167. Billing plans, credit packs and payment providers

- Status: accepted
- Date: 2026-12-20

## Context

Build item 5.1: billing plans and regional providers. `backend.md` ("Business model"): plans Free,
Starter, Pro, Business, Enterprise; prepaid credits; entitlements from billing in the cloud.
`architecture.md`: Stripe plus regional providers. Credits, the ledger and entitlements exist since
3.5 (adr/0138); until now plans were set by platform admins only. Akhil's rule (2026-12-19): payments,
hosting and mail stay mocked until the product is complete. The backend is on temenos (adr/0133),
which has a `Payments` contract (`checkout`, `get`, `refund`; events `PaymentSucceeded`,
`PaymentFailed`, `PaymentRefunded`) with `@temenosjs/stripe` and `@temenosjs/razorpay` as providers.

## Decision

- **Price list in code** (`apps/api/src/common/billing/catalogue.ts`), like the plans' rules: Starter
  1,000, Pro 10,000 and Business 50,000 credits a month; a year costs ten months and adds twelve
  months' credits at its start. Credit packs of 1,000, 10,000 and 100,000. Prices are integers in
  the minor unit of USD, EUR, GBP, INR and BRL, before tax. Enterprise is by contract (admins set it).
  `GET /v1/billing/catalogue?country=` is public.
- **Regions:** the workspace's billing country (`billing_account`) picks the currency and the
  provider: India INR through Razorpay, Brazil BRL through Mercado Pago, the euro area EUR and the UK
  GBP through Stripe, anywhere else USD through Stripe. The currency cannot change while a plan runs.
- **Payments through temenos's `Payments` contract.** Until payments go live a local plugin
  (`common/billing/mock-payments.ts`, `PAYMENTS=mock`, the only value for now) provides it; its page
  is the studio's `/billing/mock-checkout/:id`, answered through hidden public routes
  `/v1/billing/mock-checkouts/:id`, and it emits the same events a provider's webhook does.
  Going live means `.use()` of the provider plugins instead; nothing else changes.
- **A purchase is a `checkout` row** whose id is the provider `reference`. A provider event finds it
  before its workspace is known through a `checkout_lookup` policy (`app.checkout_id`, one row), like
  public links (adr/0163). Each outcome is one insert-only `payment` row, unique per checkout and
  outcome, so a repeated event changes nothing; credits are granted under `payment:<checkout>` and
  `plan:<subscription>:<period start>`, unique in the ledger. A payment whose amount or currency is not
  what the checkout asked is never granted (audited `billing.payment_mismatch`).
- **Plans are kept here, not at the provider.** `subscription` holds the plan, interval, price and
  period; one not `canceled` per workspace. A plan checkout that is paid starts a new period now and
  ends any other plan (no proration). A renewal is another checkout, open in the period's last 7 days
  or while past due, and its period starts where the last one ended. An hourly cron (`billing-sweep`,
  in the worker) marks a period that ended unpaid `past_due` (plan kept, `billing.renewal_due` webhook)
  and ends it after `BILLING_GRACE_DAYS` (7); a cancelled plan ends at its period end; the workspace
  then moves to Free. A refund takes back the credits it bought in proportion (the balance may go
  below zero) and a refunded plan ends now; one refund per checkout is recorded.
- **Access:** a `billing: ['manage']` permission for owners and admins (account, checkouts, renew,
  cancel, resume); any member reads `GET .../billing`. No API key buys anything. Every change is
  audited; webhooks `billing.payment_succeeded`, `billing.payment_failed`, `billing.plan_changed`,
  `billing.renewal_due`.

## Consequences

- No automatic renewal or auto top-up: temenos's `Payments` contract takes one-off payments on a
  hosted page and has no saved payment methods or provider subscriptions. Renewal asks a person to
  pay (webhook now, mail once there is a provider). Auto top-up and charging a saved card wait for
  that in temenos (asked of Akhil).
- temenos allows one provider per contract, so serving Stripe and Razorpay at once needs temenos to
  route `Payments` by currency (asked of Akhil); until then only the mock runs.
- `tmn doctor` (temenos 1.7) counts only `@temenosjs/stripe`/`razorpay` as payments plugins, so the
  service reaches the provider with `provider(Payments)` rather than the `payments` proxy.
- Tax (VAT, GST) and invoice PDFs are not here; prices are before tax.

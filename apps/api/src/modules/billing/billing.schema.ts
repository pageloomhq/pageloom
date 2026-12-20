import { errors, t } from 'temenos';
import { CURRENCIES, INTERVALS, PACKS, PAID_PLANS } from '../../common/billing/catalogue';

const literals = <const T extends readonly [string, ...string[]]>(values: T) => t.UnionEnum(values);

export const Country = t.String({ pattern: '^[A-Za-z]{2}$', description: 'ISO 3166-1 alpha-2' });

export const CatalogueQuery = t.Object({ country: t.Optional(Country) });

export const Catalogue = t.Object({
  country: t.String(),
  currency: literals(CURRENCIES),
  /** The provider that serves the country once payments go live. */
  provider: t.String(),
  plans: t.Array(
    t.Object({
      plan: literals(PAID_PLANS),
      monthlyCredits: t.Integer(),
      /** In the currency's minor unit; a year costs ten months. */
      prices: t.Object({ month: t.Integer(), year: t.Integer() }),
    }),
  ),
  packs: t.Array(t.Object({ pack: literals(PACKS), credits: t.Integer(), price: t.Integer() })),
});

export const Account = t.Object({
  country: t.String(),
  currency: t.String(),
  provider: t.String(),
  name: t.Union([t.String(), t.Null()]),
  taxId: t.Union([t.String(), t.Null()]),
});

export const AccountBody = t.Object({
  country: Country,
  /** The name on invoices. */
  name: t.Optional(t.Union([t.String({ minLength: 1, maxLength: 200 }), t.Null()])),
  taxId: t.Optional(t.Union([t.String({ minLength: 1, maxLength: 64 }), t.Null()])),
});

export const Subscription = t.Object({
  id: t.String(),
  plan: t.String(),
  interval: t.String(),
  status: t.Union([t.Literal('active'), t.Literal('past_due'), t.Literal('canceled')]),
  currency: t.String(),
  amount: t.Integer(),
  currentPeriodStart: t.Date(),
  currentPeriodEnd: t.Date(),
  cancelAtPeriodEnd: t.Boolean(),
  /** When a renewal can be paid from (the last days of the period, or now when past due). */
  renewableFrom: t.Date(),
  /** When the plan ends unless it is renewed. */
  endsAt: t.Date(),
});

export const PaymentEntry = t.Object({
  id: t.String(),
  checkoutId: t.String(),
  kind: t.String(),
  status: t.Union([t.Literal('succeeded'), t.Literal('failed'), t.Literal('refunded')]),
  currency: t.String(),
  amount: t.Integer(),
  description: t.String(),
  credits: t.Integer(),
  reason: t.Union([t.String(), t.Null()]),
  createdAt: t.Date(),
});

export const Billing = t.Object({
  plan: t.String(),
  account: t.Union([Account, t.Null()]),
  subscription: t.Union([Subscription, t.Null()]),
  /** The latest payments, newest first. */
  payments: t.Array(PaymentEntry),
});

export const CheckoutBody = t.Union([
  t.Object({ kind: t.Literal('plan'), plan: literals(PAID_PLANS), interval: literals(INTERVALS) }),
  t.Object({ kind: t.Literal('credits'), pack: literals(PACKS) }),
]);

export const CheckoutEntry = t.Object({
  id: t.String(),
  kind: t.String(),
  status: t.String(),
  currency: t.String(),
  amount: t.Integer(),
  description: t.String(),
  /** The provider's payment page; send the person there. */
  url: t.Union([t.String(), t.Null()]),
  createdAt: t.Date(),
});

export const CheckoutParams = t.Object({ workspaceId: t.String(), checkoutId: t.String() });

export const BillingError = errors({
  BILLING_ACCOUNT_NEEDED: [409, 'Set the billing country first.'],
  ALREADY_ON_PLAN: [409, 'The workspace is already on this plan.'],
  PLAN_BY_CONTRACT: [409, "The workspace's plan is set by contract; contact us to change it."],
  PLAN_BY_LICENCE: [
    409,
    'This deployment is self-hosted: plans come from its licence, not from checkout.',
  ],
  CURRENCY_LOCKED: [
    409,
    'The workspace has a plan billed in another currency; cancel it before moving to this country.',
  ],
  NOTHING_TO_RENEW: [409, 'There is no plan to renew yet.'],
  CHECKOUT_NOT_FOUND: [404, 'Checkout not found.'],
});

// Credits and usage (build item 3.5, adr/0138). Both tables are insert-only: a trigger refuses any
// update or delete, so a balance can only change by a new row. Credits are whole numbers.
import { tenantId, tenantPolicy } from '@temenosjs/drizzle/columns';
import { sql } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { organization, user } from './auth';

const time = (name: string) => timestamp(name, { withTimezone: true });

/** Every change of a workspace's credits. The balance is the sum of `amount`. */
export const creditLedger = pgTable(
  'credit_ledger',
  {
    id: text('id').primaryKey(),
    tenantId: tenantId().references(() => organization.id, { onDelete: 'cascade' }),
    /** Positive adds credits, negative takes them. */
    amount: integer('amount').notNull(),
    /** `grant`, `debit`, `refund` or `adjust`. */
    kind: text('kind').notNull(),
    /**
     * What the row is for: `generate:<key>`, `job:<id>`, `start`, `grant:<id>`. One row per kind and
     * source, so a retry can never charge or refund twice.
     */
    source: text('source').notNull(),
    /** Why, for grants and adjustments; never data from a document. */
    note: text('note'),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: time('created_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('credit_ledger_source_idx').on(t.tenantId, t.kind, t.source),
    index('credit_ledger_tenant_idx').on(t.tenantId, t.createdAt),
    tenantPolicy(),
  ],
).enableRLS();

/** One row per successful generation or job: what was made, for usage reports. */
export const usageEvent = pgTable(
  'usage_event',
  {
    id: text('id').primaryKey(),
    tenantId: tenantId().references(() => organization.id, { onDelete: 'cascade' }),
    /** `generate:<key>` or `job:<id>`, the same as its ledger debit. */
    source: text('source').notNull(),
    templateId: text('template_id'),
    version: integer('version'),
    pages: integer('pages').notNull(),
    /** Credits per page: 1 for designed pages (HTML and AI actions are weighted later). */
    weight: integer('weight').notNull().default(1),
    /** Credits charged: pages times weight, 0 for test keys. */
    credits: integer('credits').notNull(),
    /** Made with a test key (free, watermarked). */
    test: boolean('test').notNull().default(false),
    createdAt: time('created_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('usage_event_source_idx').on(t.tenantId, t.source),
    index('usage_event_tenant_idx').on(t.tenantId, t.createdAt),
    tenantPolicy(),
  ],
).enableRLS();

// Plans and payments (build item 5.1, adr/0167). Money is taken through temenos's `Payments`
// contract (Stripe, Razorpay and others as plugins); until payments go live a mock provider stands in.

/** One row per workspace that buys something: where it pays from. */
export const billingAccount = pgTable(
  'billing_account',
  {
    tenantId: tenantId()
      .primaryKey()
      .references(() => organization.id, { onDelete: 'cascade' }),
    /** ISO 3166-1 alpha-2 country; picks the currency and the provider. */
    country: text('country').notNull(),
    /** ISO 4217 currency every price and payment of this workspace is in. */
    currency: text('currency').notNull(),
    /** The provider that serves the country: `stripe`, `razorpay` or `mercadopago`. */
    provider: text('provider').notNull(),
    /** The name on invoices. */
    name: text('name'),
    taxId: text('tax_id'),
    createdAt: time('created_at').notNull().defaultNow(),
    updatedAt: time('updated_at').notNull().defaultNow(),
  },
  () => [tenantPolicy()],
).enableRLS();

/** A workspace's paid plan: at most one row per workspace that is not `canceled`. */
export const subscription = pgTable(
  'subscription',
  {
    id: text('id').primaryKey(),
    tenantId: tenantId().references(() => organization.id, { onDelete: 'cascade' }),
    plan: text('plan').notNull(),
    /** `month` or `year`. */
    interval: text('interval').notNull(),
    /** `active`, `past_due` (its period ended unpaid; kept for the grace days) or `canceled`. */
    status: text('status').notNull(),
    currency: text('currency').notNull(),
    /** Price per interval in the currency's minor unit. */
    amount: integer('amount').notNull(),
    currentPeriodStart: time('current_period_start').notNull(),
    currentPeriodEnd: time('current_period_end').notNull(),
    /** Ends at `currentPeriodEnd` instead of asking for renewal. */
    cancelAtPeriodEnd: boolean('cancel_at_period_end').notNull().default(false),
    canceledAt: time('canceled_at'),
    createdAt: time('created_at').notNull().defaultNow(),
    updatedAt: time('updated_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('subscription_current_idx').on(t.tenantId).where(sql`${t.status} <> 'canceled'`),
    tenantPolicy(),
  ],
).enableRLS();

/** A purchase started on the provider's page: a plan, a renewal or a credit pack. */
export const checkout = pgTable(
  'checkout',
  {
    /** Also the `reference` given to the provider. */
    id: text('id').primaryKey(),
    tenantId: tenantId().references(() => organization.id, { onDelete: 'cascade' }),
    /** `plan`, `renewal` or `credits`. */
    kind: text('kind').notNull(),
    plan: text('plan'),
    interval: text('interval'),
    pack: text('pack'),
    /** The subscription a renewal extends. */
    subscriptionId: text('subscription_id'),
    currency: text('currency').notNull(),
    /** In the currency's minor unit. */
    amount: integer('amount').notNull(),
    /** The payments provider that took it (`mock` until payments go live). */
    provider: text('provider').notNull(),
    /** The provider's checkout id. */
    paymentId: text('payment_id'),
    url: text('url'),
    /** `open`, `paid`, `failed`, `expired` or `cancelled`. */
    status: text('status').notNull().default('open'),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: time('created_at').notNull().defaultNow(),
    updatedAt: time('updated_at').notNull().defaultNow(),
  },
  (t) => [index('checkout_tenant_idx').on(t.tenantId, t.createdAt), tenantPolicy()],
).enableRLS();

/** What the provider said about each checkout: paid, failed or refunded. Insert-only. */
export const payment = pgTable(
  'payment',
  {
    id: text('id').primaryKey(),
    tenantId: tenantId().references(() => organization.id, { onDelete: 'cascade' }),
    checkoutId: text('checkout_id').notNull(),
    provider: text('provider').notNull(),
    /** The provider's checkout id. */
    paymentId: text('payment_id').notNull(),
    /** `plan`, `renewal` or `credits`, from the checkout. */
    kind: text('kind').notNull(),
    /** `succeeded`, `failed` or `refunded`. */
    status: text('status').notNull(),
    currency: text('currency').notNull(),
    /** In the currency's minor unit: paid, asked for, or refunded. */
    amount: integer('amount').notNull(),
    /** The invoice line: `Pro plan, monthly`, `10,000 credits`. */
    description: text('description').notNull(),
    /** Credits it added (or, refunded, took back). */
    credits: integer('credits').notNull().default(0),
    /** Why it failed: `failed`, `expired` or `cancelled`. */
    reason: text('reason'),
    createdAt: time('created_at').notNull().defaultNow(),
  },
  (t) => [
    // One outcome of each kind per checkout, so a repeated provider event changes nothing.
    uniqueIndex('payment_outcome_idx').on(t.checkoutId, t.status),
    index('payment_tenant_idx').on(t.tenantId, t.createdAt),
    tenantPolicy(),
  ],
).enableRLS();

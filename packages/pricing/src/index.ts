// The price list (build item 5.1, adr/0167; moved here by adr/0211 so the marketing site shows the
// same prices): plans, credit packs and regional prices. Prices are integers in each currency's
// minor unit and exclude tax. A workspace pays in the currency of its billing country, through that
// country's provider. Portable: no dependencies.

export const PLANS = ['free', 'starter', 'pro', 'business', 'enterprise'] as const;
export type Plan = (typeof PLANS)[number];

/**
 * Numeric limits per plan (adr/0138); `null` is no limit. `jobRecords`: records one job may have.
 * `mailPerDay`: delivery mail recipients a day (adr/0169), which keeps one workspace from hurting
 * the sender's reputation for everyone. `assistantPerDay`: template assistant turns a day
 * (adr/0171), which bounds what a workspace's model use costs.
 */
export type Limit = 'jobRecords' | 'mailPerDay' | 'assistantPerDay';

const limits = (jobRecords: number, mailPerDay: number, assistantPerDay: number) => ({
  jobRecords,
  mailPerDay,
  assistantPerDay,
});

export const PLAN_LIMITS: Readonly<Record<Plan, Readonly<Record<Limit, number | null>>>> = {
  free: limits(100, 50, 20),
  starter: limits(1_000, 500, 200),
  pro: limits(10_000, 2_000, 1_000),
  business: limits(10_000, 10_000, 5_000),
  enterprise: limits(10_000, 10_000, 5_000),
};

/** Paid plans include billed `sk_live_` keys; Free has only free, watermarked test keys. */
export const hasLiveKeys = (plan: Plan): boolean => plan !== 'free';

export const CURRENCIES = ['USD', 'EUR', 'GBP', 'INR', 'BRL'] as const;
export type Currency = (typeof CURRENCIES)[number];

/** Payment providers by region; `mock` stands in for all of them until payments go live. */
export const PROVIDERS = ['stripe', 'razorpay', 'mercadopago'] as const;
export type ProviderName = (typeof PROVIDERS)[number] | 'mock';

export const INTERVALS = ['month', 'year'] as const;
export type Interval = (typeof INTERVALS)[number];

/** Plans bought by checkout; Enterprise is by contract (an admin sets it). */
export const PAID_PLANS = ['starter', 'pro', 'business'] as const;
export type PaidPlan = (typeof PAID_PLANS)[number];

export const PACKS = ['credits-1k', 'credits-10k', 'credits-100k'] as const;
export type Pack = (typeof PACKS)[number];

type Prices = Readonly<Record<Currency, number>>;

interface PlanOffer {
  /** Credits added each month (a yearly plan adds twelve months' at the start of its year). */
  monthlyCredits: number;
  /** Price of one month; a year costs ten months. */
  monthly: Prices;
}

export const PLAN_OFFERS: Readonly<Record<PaidPlan, PlanOffer>> = {
  starter: {
    monthlyCredits: 1_000,
    monthly: { USD: 19_00, EUR: 19_00, GBP: 16_00, INR: 1_499_00, BRL: 99_00 },
  },
  pro: {
    monthlyCredits: 10_000,
    monthly: { USD: 79_00, EUR: 79_00, GBP: 69_00, INR: 5_999_00, BRL: 399_00 },
  },
  business: {
    monthlyCredits: 50_000,
    monthly: { USD: 249_00, EUR: 249_00, GBP: 219_00, INR: 19_999_00, BRL: 1_299_00 },
  },
};

interface PackOffer {
  credits: number;
  price: Prices;
}

export const PACK_OFFERS: Readonly<Record<Pack, PackOffer>> = {
  'credits-1k': {
    credits: 1_000,
    price: { USD: 25_00, EUR: 25_00, GBP: 22_00, INR: 1_999_00, BRL: 129_00 },
  },
  'credits-10k': {
    credits: 10_000,
    price: { USD: 199_00, EUR: 199_00, GBP: 169_00, INR: 14_999_00, BRL: 999_00 },
  },
  'credits-100k': {
    credits: 100_000,
    price: { USD: 1_490_00, EUR: 1_490_00, GBP: 1_290_00, INR: 119_999_00, BRL: 7_490_00 },
  },
};

/** Euro area countries (ISO 3166-1 alpha-2). */
const EURO = new Set([
  'AT',
  'BE',
  'HR',
  'CY',
  'EE',
  'FI',
  'FR',
  'DE',
  'GR',
  'IE',
  'IT',
  'LV',
  'LT',
  'LU',
  'MT',
  'NL',
  'PT',
  'SK',
  'SI',
  'ES',
]);

export interface Region {
  country: string;
  currency: Currency;
  /** The provider that serves this country once payments go live. */
  provider: (typeof PROVIDERS)[number];
}

/** The currency and provider for a billing country; anywhere else pays in US dollars through Stripe. */
export function regionOf(country: string): Region {
  const code = country.toUpperCase();
  if (code === 'IN') return { country: code, currency: 'INR', provider: 'razorpay' };
  if (code === 'BR') return { country: code, currency: 'BRL', provider: 'mercadopago' };
  if (code === 'GB') return { country: code, currency: 'GBP', provider: 'stripe' };
  if (EURO.has(code)) return { country: code, currency: 'EUR', provider: 'stripe' };
  return { country: code, currency: 'USD', provider: 'stripe' };
}

/** The price of a plan for one interval. */
export function planPrice(plan: PaidPlan, interval: Interval, currency: Currency): number {
  const month = PLAN_OFFERS[plan].monthly[currency];
  return interval === 'year' ? month * 10 : month;
}

/** Credits a plan adds for one paid interval. */
export function planCredits(plan: PaidPlan, interval: Interval): number {
  const month = PLAN_OFFERS[plan].monthlyCredits;
  return interval === 'year' ? month * 12 : month;
}

export const isPaidPlan = (plan: Plan | string): plan is PaidPlan =>
  (PAID_PLANS as readonly string[]).includes(plan);

const PLAN_NAMES: Record<PaidPlan, string> = {
  starter: 'Starter',
  pro: 'Pro',
  business: 'Business',
};

/** The invoice line for a plan or a pack. */
export function describePlan(plan: PaidPlan, interval: Interval): string {
  return `${PLAN_NAMES[plan]} plan, ${interval === 'year' ? 'yearly' : 'monthly'}`;
}

export function describePack(pack: Pack): string {
  return `${PACK_OFFERS[pack].credits.toLocaleString('en-US')} credits`;
}

/** The price list for one country. */
export function catalogue(country: string) {
  const region = regionOf(country);
  return {
    ...region,
    plans: PAID_PLANS.map((plan) => ({
      plan,
      monthlyCredits: PLAN_OFFERS[plan].monthlyCredits,
      prices: {
        month: planPrice(plan, 'month', region.currency),
        year: planPrice(plan, 'year', region.currency),
      },
    })),
    packs: PACKS.map((pack) => ({
      pack,
      credits: PACK_OFFERS[pack].credits,
      price: PACK_OFFERS[pack].price[region.currency],
    })),
  };
}

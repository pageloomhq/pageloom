// The pricing page, from the same price list the API charges (@pageloom/pricing, adr/0211).
import {
  CURRENCIES,
  type Currency,
  PACK_OFFERS,
  PACKS,
  PAID_PLANS,
  PLAN_LIMITS,
  PLAN_OFFERS,
  planPrice,
} from '@pageloom/pricing';
import type { SitePage } from './layout';
import { money } from './money';

const NAMES = { starter: 'Starter', pro: 'Pro', business: 'Business' } as const;
const FOR = {
  starter: 'For a small business sending its own invoices and letters.',
  pro: 'For products that make documents for their customers.',
  business: 'For high volumes, many teams and many templates.',
} as const;

const n = (v: number | null) => (v === null ? 'No limit' : v.toLocaleString('en-US'));

/** Each currency's text, switched by pricing.js; USD shows without scripts. */
function price(minor: (c: Currency) => number): string {
  const data = CURRENCIES.map((c) => ` data-${c.toLowerCase()}="${money(minor(c), c)}"`).join('');
  return `<span class="price"${data}>${money(minor('USD'), 'USD')}</span>`;
}

export function pricingPage(): SitePage {
  const free = PLAN_LIMITS.free;
  const plans = PAID_PLANS.map((plan) => {
    const offer = PLAN_OFFERS[plan];
    const limits = PLAN_LIMITS[plan];
    return `<li class="plan${plan === 'pro' ? ' featured' : ''}"><h2>${NAMES[plan]}</h2><p>${FOR[plan]}</p>
<p class="amount">${price((c) => planPrice(plan, 'month', c))} <span>a month</span></p>
<p class="yearly">or ${price((c) => planPrice(plan, 'year', c))} a year (two months free)</p>
<ul><li>${n(offer.monthlyCredits)} pages a month</li><li>Live API keys</li><li>Up to ${n(limits.jobRecords)} records a job</li><li>${n(limits.mailPerDay)} delivery emails a day</li><li>${n(limits.assistantPerDay)} assistant messages a day</li></ul></li>`;
  }).join('');
  const packs = PACKS.map(
    (pack) =>
      `<tr><td>${n(PACK_OFFERS[pack].credits)} pages</td><td>${price((c) => PACK_OFFERS[pack].price[c])}</td></tr>`,
  ).join('');
  return {
    path: 'pricing',
    title: 'Pricing · Pageloom',
    description:
      'Free test keys, then pay per page. Plans from Starter to Business, credit packs, and Enterprise for self-hosting and contracts.',
    script: 'pricing.js',
    body: `<section class="page-head"><div class="inner"><h1>Pricing</h1>
<p class="lead">Build for free. Pay per page when you go live. Refused requests and PDFs that could not be finished are never charged.</p>
<label class="currency">Currency <select id="currency">${CURRENCIES.map((c) => `<option value="${c.toLowerCase()}">${c}</option>`).join('')}</select></label>
</div></section>
<section><div class="inner">
<ul class="plans">
<li class="plan"><h2>Free</h2><p>For trying Pageloom and building your integration.</p><p class="amount">${price(() => 0)} <span>forever</span></p>
<ul><li>Free test pages, marked TEST</li><li>The studio, every block type</li><li>Up to ${n(free.jobRecords)} records a job</li><li>${n(free.mailPerDay)} delivery emails a day</li><li>${n(free.assistantPerDay)} assistant messages a day</li></ul></li>
${plans}
</ul>
<p class="note">Prices exclude tax. You pay in the currency of your billing country: US dollars, euros, pounds, rupees or reais.</p>
<h2>Credit packs</h2>
<p>Need more pages? A pack adds pages to your workspace's balance at once.</p>
<div class="table"><table><thead><tr><th>Pack</th><th>Price</th></tr></thead><tbody>${packs}</tbody></table></div>
<h2>Enterprise</h2>
<p>Self-hosting licences, single sign-on, audit log streaming, higher limits and a contract that fits your procurement. <a href="/self-hosting">Run it yourself</a> or <a href="/trust">read how we handle security and data</a>.</p>
<h2>Questions</h2>
<dl class="faq">
<dt>What is a page?</dt><dd>One page of a finished PDF made with a live key. A three-page invoice is three pages.</dd>
<dt>What is never charged?</dt><dd>Test keys, the free data check (validate), requests that are refused because the data does not fit, and PDFs that could not be finished.</dd>
<dt>Can I retry safely?</dt><dd>Yes. Every request takes an Idempotency-Key, and the same key never runs or charges twice.</dd>
<dt>Can I change plans?</dt><dd>Yes, from the Billing page in the studio. Cancelling keeps your plan to the end of the period you paid for.</dd>
</dl>
</div></section>`,
  };
}

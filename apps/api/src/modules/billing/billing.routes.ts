import { routes, t } from 'temenos';
import { workspaceAccess } from '../../common/guards/workspace-access';
import {
  Account,
  AccountBody,
  Billing,
  BillingError,
  Catalogue,
  CatalogueQuery,
  CheckoutBody,
  CheckoutEntry,
  CheckoutParams,
} from './billing.schema';
import {
  billingService,
  billingSweep,
  failedListener,
  paidListener,
  refundedListener,
} from './billing.service';

const read = workspaceAccess();
// Money: owners and admins, in the studio only (no API key buys a plan).
const manage = workspaceAccess({ billing: ['manage'] });
const params = t.Object({ workspaceId: t.String() });

/** The price list: public, so the pricing page can show it. */
export const catalogueRoutes = routes('/v1/billing', { tag: 'Billing', public: true }).get(
  '/catalogue',
  ({ query }) => billingService.catalogue(query.country ?? 'US'),
  {
    query: CatalogueQuery,
    response: Catalogue,
    detail: {
      description:
        "Plans and credit packs with their prices in the country's currency (minor units, before tax). Without a country, US dollars.",
    },
  },
);

export const billingRoutes = routes('/v1/workspaces/:workspaceId', {
  tag: 'Billing',
  errors: BillingError,
})
  .use(paidListener)
  .use(failedListener)
  .use(refundedListener)
  .use(billingSweep)
  .get('/billing', () => billingService.overview(), {
    params,
    guard: read,
    response: Billing,
    detail: { description: "The workspace's plan, billing country, renewal dates and payments." },
  })
  .put(
    '/billing/account',
    ({ params, body }) => billingService.setAccount(params.workspaceId, body),
    {
      params,
      body: AccountBody,
      guard: manage,
      response: t.Union([Account, t.Null()]),
      detail: {
        description:
          'Sets the billing country (it picks the currency and the payments provider), the name and the tax id on invoices. Owners and admins.',
      },
    },
  )
  .post(
    '/billing/checkouts',
    async ({ params, body, user, set }) => {
      set.status = 201;
      return billingService.startCheckout(user.id, params.workspaceId, body);
    },
    {
      params,
      body: CheckoutBody,
      guard: manage,
      response: CheckoutEntry,
      detail: {
        description:
          "Starts buying a plan or a credit pack; send the person to `url`, the provider's payment page. The plan or credits arrive when the provider confirms the payment. Owners and admins.",
      },
    },
  )
  .get(
    '/billing/checkouts/:checkoutId',
    ({ params }) => billingService.checkout(params.checkoutId),
    {
      params: CheckoutParams,
      guard: manage,
      response: CheckoutEntry,
      detail: { description: 'Where a purchase stands: open, paid, failed, expired or cancelled.' },
    },
  )
  .post(
    '/billing/renew',
    async ({ params, user, set }) => {
      set.status = 201;
      return billingService.renew(user.id, params.workspaceId);
    },
    {
      params,
      guard: manage,
      response: CheckoutEntry,
      detail: {
        description:
          "Starts paying the plan's next period: in the last 7 days of the period, or while it is past due. Owners and admins.",
      },
    },
  )
  .post('/billing/cancel', () => billingService.setCancel(true), {
    params,
    guard: manage,
    response: Billing,
    detail: {
      description:
        'Ends the plan when its paid period ends (now, when it is past due); the workspace then moves to Free. Owners and admins.',
    },
  })
  .post('/billing/resume', () => billingService.setCancel(false), {
    params,
    guard: manage,
    response: Billing,
    detail: { description: 'Takes back a cancellation before the period ends. Owners and admins.' },
  });

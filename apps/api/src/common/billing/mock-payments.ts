// A stand-in for a payments provider (adr/0167): Akhil's rule is that payments stay mocked until the
// product is complete. It provides temenos's `Payments` contract, as `@temenosjs/stripe` and
// `@temenosjs/razorpay` do, so going live swaps this plugin for theirs and nothing else changes.
// Its "payment page" is the studio's `/billing/mock-checkout/:id`, which answers through the routes
// below; the outcome is emitted as the same `PaymentSucceeded`/`PaymentFailed` events a real
// provider's webhook gives. State is kept in memory: one process, development and tests only.
import {
  type Checkout,
  type CheckoutRequest,
  definePlugin,
  emit,
  NotFoundException,
  type Payment,
  PaymentFailed,
  PaymentRefunded,
  PaymentSucceeded,
  Payments,
  type Refund,
  routes,
  t,
} from 'temenos';

interface MockCheckout extends Payment {
  description: string;
  successUrl: string;
  cancelUrl: string;
  refunded: boolean;
}

const checkouts = new Map<string, MockCheckout>();

const Outcome = t.Union([t.Literal('paid'), t.Literal('declined'), t.Literal('cancelled')]);

const MockCheckoutView = t.Object({
  id: t.String(),
  state: t.String(),
  amount: t.Integer(),
  currency: t.String(),
  description: t.String(),
  successUrl: t.String(),
  cancelUrl: t.String(),
});

const view = (c: MockCheckout) => ({
  id: c.id,
  state: c.state,
  amount: c.amount,
  currency: c.currency,
  description: c.description,
  successUrl: c.successUrl,
  cancelUrl: c.cancelUrl,
});

function found(id: string): MockCheckout {
  const c = checkouts.get(id);
  if (!c) throw new NotFoundException('Checkout not found');
  return c;
}

/** Settles a mock checkout as a provider would, then tells the app through the payment events. */
export function settleMockCheckout(id: string, outcome: 'paid' | 'declined' | 'cancelled') {
  const c = found(id);
  if (c.state !== 'pending') return view(c);
  const event = { paymentId: c.id, reference: c.reference, amount: c.amount, currency: c.currency };
  if (outcome === 'paid') {
    c.state = 'paid';
    emit(PaymentSucceeded, event);
  } else if (outcome === 'cancelled') {
    c.state = 'cancelled';
    emit(PaymentFailed, { ...event, reason: 'cancelled' });
  } else {
    // A real page lets the person try another card; the mock ends the checkout.
    c.state = 'expired';
    emit(PaymentFailed, { ...event, reason: 'failed' });
  }
  return view(c);
}

export const mockPayments = definePlugin({
  name: 'mock-payments',
  /** Where the studio shows a mock checkout: `<checkoutUrl>/<id>`. */
  options: t.Object({ checkoutUrl: t.String() }),
  provides: Payments,
  routes: () =>
    routes('/v1/billing/mock-checkouts', { tag: 'Billing', public: true })
      .get('/:id', ({ params }) => view(found(params.id)), {
        params: t.Object({ id: t.String() }),
        response: MockCheckoutView,
        detail: { description: 'A mock checkout (payments are mocked).', hide: true },
      })
      .post('/:id', ({ params, body }) => settleMockCheckout(params.id, body.outcome), {
        params: t.Object({ id: t.String() }),
        body: t.Object({ outcome: Outcome }),
        response: MockCheckoutView,
        detail: { description: 'Pays, declines or cancels a mock checkout.', hide: true },
      }),
  setup: ({ provide, options }) => {
    // Anyone who knows a mock checkout's id can mark it paid: never in production.
    if (process.env.NODE_ENV === 'production') {
      throw new Error(
        'PAYMENTS=mock is for development; install a payments provider for production.',
      );
    }
    provide(Payments, {
      async checkout(request: CheckoutRequest): Promise<Checkout> {
        const id = `mock_${Bun.randomUUIDv7().replaceAll('-', '')}`;
        checkouts.set(id, {
          id,
          reference: request.reference,
          state: 'pending',
          amount: request.amount,
          currency: request.currency,
          description: request.description ?? '',
          successUrl: request.successUrl,
          cancelUrl: request.cancelUrl ?? request.successUrl,
          refunded: false,
        });
        return { id, url: `${options.checkoutUrl}/${id}` };
      },
      async get(id: string): Promise<Payment | null> {
        const c = checkouts.get(id);
        return c
          ? {
              id: c.id,
              reference: c.reference,
              state: c.state,
              amount: c.amount,
              currency: c.currency,
            }
          : null;
      },
      async refund(id: string, refundOptions: { amount?: number }): Promise<Refund> {
        const c = found(id);
        if (c.state !== 'paid' || c.refunded)
          throw new Error('Only a paid checkout can be refunded once');
        c.refunded = true;
        const amount = refundOptions.amount ?? c.amount;
        emit(PaymentRefunded, {
          paymentId: c.id,
          reference: c.reference,
          amount,
          currency: c.currency,
        });
        return { id: `re_${c.id}`, state: 'succeeded', amount, currency: c.currency };
      },
    });
  },
});

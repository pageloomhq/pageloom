// The mock payments provider's page (adr/0167): stands where Stripe Checkout or a Razorpay payment
// link will be. No card is asked for; the buttons answer as the provider would.
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@pageloom/ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import { createLazyRoute, useParams } from '@tanstack/react-router';
import { t } from '../i18n';
import { billing } from '../lib/api';
import { money } from './billing';

function MockCheckoutPage() {
  const { checkoutId } = useParams({ from: '/billing/mock-checkout/$checkoutId' });
  const checkout = useQuery({
    queryKey: ['mock-checkout', checkoutId],
    queryFn: () => billing.mockCheckout(checkoutId),
  });
  const settle = useMutation({
    mutationFn: (outcome: 'paid' | 'declined' | 'cancelled') =>
      billing.settleMock(checkoutId, outcome),
    onSuccess: (settled, outcome) =>
      window.location.assign(outcome === 'cancelled' ? settled.cancelUrl : settled.successUrl),
  });
  const c = checkout.data;
  return (
    <main className="grid min-h-dvh place-items-center bg-surface-muted p-6">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardDescription>{t('mockCheckout.testPayment', 'Test payment')}</CardDescription>
          <CardTitle>{c ? c.description : t('mockCheckout.checkout', 'Checkout')}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3">
          {checkout.isError && (
            <Alert variant="danger">
              {t(
                'mockCheckout.thisCheckoutWasNot',
                'This checkout was not found. It may have ended.',
              )}
            </Alert>
          )}
          {c && (
            <>
              <p className="text-3xl font-semibold tabular-nums">{money(c.amount, c.currency)}</p>
              <Alert>
                {t(
                  'mockCheckout.paymentsAreNotLive',
                  'Payments are not live yet. No money is taken: choose how this test payment ends.',
                )}
              </Alert>
              {c.state !== 'pending' && (
                <Alert variant="warning">
                  {t(
                    'mockCheckout.thisCheckoutAlreadyEnded',
                    'This checkout already ended ({state}).',
                    { state: c.state },
                  )}
                </Alert>
              )}
            </>
          )}
          {settle.error && <Alert variant="danger">{(settle.error as Error).message}</Alert>}
        </CardContent>
        {c?.state === 'pending' && (
          <CardFooter className="flex-wrap gap-2">
            <Button onClick={() => settle.mutate('paid')} disabled={settle.isPending}>
              {t('mockCheckout.pay', 'Pay {currency}', { currency: money(c.amount, c.currency) })}
            </Button>
            <Button
              variant="outline"
              onClick={() => settle.mutate('declined')}
              disabled={settle.isPending}
            >
              {t('mockCheckout.declineTheCard', 'Decline the card')}
            </Button>
            <Button
              variant="ghost"
              onClick={() => settle.mutate('cancelled')}
              disabled={settle.isPending}
            >
              {t('mockCheckout.cancel', 'Cancel')}
            </Button>
          </CardFooter>
        )}
      </Card>
    </main>
  );
}

export const Route = createLazyRoute('/billing/mock-checkout/$checkoutId')({
  component: MockCheckoutPage,
});

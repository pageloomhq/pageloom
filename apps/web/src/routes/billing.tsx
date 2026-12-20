// Billing (build item 5.1b, adr/0167): the plan, its renewal, credit packs, the billing country and
// payments. Owners and admins buy and change; other members read. Payments are mocked until launch.
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  Input,
  Label,
  NativeSelect,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@pageloom/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createLazyRoute, useNavigate, useParams, useSearch } from '@tanstack/react-router';
import { type FormEvent, useEffect, useMemo, useState } from 'react';
import {
  type BillingOverview,
  billing,
  type CheckoutInfo,
  type Interval,
  type Pack,
  type PaidPlan,
} from '../lib/api';
import { dateTime, number } from '../lib/format';
import { workspacesQuery } from '../lib/queries';

/** Countries offered first; any ISO code can still be typed in the API. */
const COUNTRIES = [
  'US',
  'GB',
  'IN',
  'BR',
  'DE',
  'FR',
  'ES',
  'IT',
  'NL',
  'IE',
  'AT',
  'BE',
  'PT',
  'FI',
  'GR',
  'CA',
  'AU',
  'NZ',
  'SG',
  'AE',
  'ZA',
  'JP',
  'MX',
  'AR',
  'SE',
  'NO',
  'DK',
  'CH',
  'PL',
];
const PLAN_NAMES: Record<PaidPlan, string> = {
  starter: 'Starter',
  pro: 'Pro',
  business: 'Business',
};

/** An integer amount in the currency's minor unit, shown in the reader's locale. */
export function money(amount: number, currency: string): string {
  return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(amount / 100);
}

const day = (when: string) => new Date(when).toLocaleDateString(undefined, { dateStyle: 'medium' });

function countryName(code: string): string {
  try {
    return new Intl.DisplayNames(undefined, { type: 'region' }).of(code) ?? code;
  } catch {
    return code;
  }
}

function useBilling(workspaceId: string) {
  return useQuery({ queryKey: ['billing', workspaceId], queryFn: () => billing.get(workspaceId) });
}

/** Sends the person to the provider's payment page. */
function go(checkout: CheckoutInfo) {
  if (checkout.url) window.location.assign(checkout.url);
}

function BillingPage() {
  const { workspaceId } = useParams({ from: '/w/$workspaceId/billing' });
  const search = useSearch({ from: '/w/$workspaceId/billing' });
  const list = useQuery(workspacesQuery);
  const role = list.data?.find((w) => w.id === workspaceId)?.role;
  const manage = role === 'owner' || role === 'admin';
  const data = useBilling(workspaceId);

  if (data.isError) {
    return (
      <div className="p-6">
        <Alert variant="danger">Billing could not be loaded: {(data.error as Error).message}</Alert>
      </div>
    );
  }
  const overview = data.data;
  return (
    <div className="mx-auto grid max-w-5xl gap-6 p-6">
      <h1 className="text-2xl font-semibold">Billing</h1>
      {search.checkout && <Returned workspaceId={workspaceId} checkoutId={search.checkout} />}
      {!manage && list.data && (
        <Alert>Only owners and admins can change the plan or buy credits.</Alert>
      )}
      {overview && (
        <>
          <CurrentPlan workspaceId={workspaceId} overview={overview} manage={manage} />
          <Account workspaceId={workspaceId} overview={overview} manage={manage} />
          {overview.account && (
            <Offers workspaceId={workspaceId} overview={overview} manage={manage} />
          )}
          <Payments overview={overview} />
        </>
      )}
    </div>
  );
}

/** Back from the payment page: waits for the provider's word on the checkout. */
function Returned({ workspaceId, checkoutId }: { workspaceId: string; checkoutId: string }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const status = useQuery({
    queryKey: ['checkout', workspaceId, checkoutId],
    queryFn: () => billing.checkoutStatus(workspaceId, checkoutId),
    refetchInterval: (query) => (query.state.data?.status === 'open' ? 1_000 : false),
  });
  const settled = status.data && status.data.status !== 'open';
  useEffect(() => {
    if (settled) void queryClient.invalidateQueries({ queryKey: ['billing', workspaceId] });
  }, [settled, queryClient, workspaceId]);
  if (!status.data) return null;
  const dismiss = () =>
    navigate({ to: '/w/$workspaceId/billing', params: { workspaceId }, search: {} });
  const text =
    status.data.status === 'paid'
      ? `Paid: ${status.data.description}. Thank you.`
      : status.data.status === 'open'
        ? `Waiting for the payment of ${status.data.description} to be confirmed…`
        : `The payment of ${status.data.description} did not go through (${status.data.status}).`;
  return (
    <Alert
      variant={
        status.data.status === 'paid'
          ? 'success'
          : status.data.status === 'open'
            ? 'info'
            : 'warning'
      }
      role="status"
      className="flex items-center justify-between gap-3"
    >
      <span>{text}</span>
      <Button variant="ghost" size="sm" onClick={dismiss}>
        Dismiss
      </Button>
    </Alert>
  );
}

function CurrentPlan({
  workspaceId,
  overview,
  manage,
}: {
  workspaceId: string;
  overview: BillingOverview;
  manage: boolean;
}) {
  const queryClient = useQueryClient();
  const sub = overview.subscription;
  const refresh = (next: BillingOverview) =>
    queryClient.setQueryData(['billing', workspaceId], next);
  const cancel = useMutation({ mutationFn: () => billing.cancel(workspaceId), onSuccess: refresh });
  const resume = useMutation({ mutationFn: () => billing.resume(workspaceId), onSuccess: refresh });
  const renew = useMutation({ mutationFn: () => billing.renew(workspaceId), onSuccess: go });
  const error = cancel.error ?? resume.error ?? renew.error;
  const renewable = sub && !sub.cancelAtPeriodEnd && Date.now() >= Date.parse(sub.renewableFrom);
  return (
    <Card>
      <CardHeader>
        <CardDescription>Plan</CardDescription>
        <CardTitle className="flex items-center gap-2 text-2xl capitalize">
          {overview.plan}
          {sub?.status === 'past_due' && <Badge variant="warning">Renewal due</Badge>}
          {sub?.cancelAtPeriodEnd && (
            <Badge variant="outline">Ends {day(sub.currentPeriodEnd)}</Badge>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-2 text-sm">
        {sub ? (
          <>
            <p>
              {money(sub.amount, sub.currency)} a {sub.interval}. Paid until{' '}
              {day(sub.currentPeriodEnd)}.
            </p>
            {sub.status === 'past_due' && (
              <Alert variant="warning">
                This period ended unpaid. Renew before {day(sub.endsAt)} to keep the{' '}
                {PLAN_NAMES[sub.plan]} plan; after that the workspace moves to Free.
              </Alert>
            )}
            {sub.status === 'active' && !sub.cancelAtPeriodEnd && (
              <p className="text-fg-muted">
                Renewal can be paid from {day(sub.renewableFrom)}. Plans do not renew by themselves
                yet.
              </p>
            )}
          </>
        ) : overview.plan === 'enterprise' ? (
          <p>Your plan is set by contract.</p>
        ) : overview.plan === 'free' ? (
          <p>Test keys only, with watermarked pages. Choose a plan below for live keys.</p>
        ) : (
          <p>Your plan was set by Pageloom.</p>
        )}
        {error && <Alert variant="danger">{(error as Error).message}</Alert>}
      </CardContent>
      {manage && sub && (
        <CardFooter className="gap-2">
          {renewable && (
            <Button onClick={() => renew.mutate()} disabled={renew.isPending}>
              Renew now
            </Button>
          )}
          {sub.cancelAtPeriodEnd ? (
            <Button variant="outline" onClick={() => resume.mutate()} disabled={resume.isPending}>
              Keep the plan
            </Button>
          ) : (
            <Button variant="outline" onClick={() => cancel.mutate()} disabled={cancel.isPending}>
              {sub.status === 'past_due' ? 'End the plan now' : 'Cancel at period end'}
            </Button>
          )}
        </CardFooter>
      )}
    </Card>
  );
}

function Account({
  workspaceId,
  overview,
  manage,
}: {
  workspaceId: string;
  overview: BillingOverview;
  manage: boolean;
}) {
  const queryClient = useQueryClient();
  const account = overview.account;
  const [country, setCountry] = useState(account?.country ?? 'US');
  const [name, setName] = useState(account?.name ?? '');
  const [taxId, setTaxId] = useState(account?.taxId ?? '');
  const save = useMutation({
    mutationFn: () =>
      billing.setAccount(workspaceId, {
        country,
        name: name.trim() || null,
        taxId: taxId.trim() || null,
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['billing', workspaceId] }),
  });
  const codes = useMemo(
    () => (COUNTRIES.includes(country) ? COUNTRIES : [country, ...COUNTRIES]),
    [country],
  );
  const submit = (event: FormEvent) => {
    event.preventDefault();
    save.mutate();
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle>Billing details</CardTitle>
        <CardDescription>
          {account
            ? `Prices in ${account.currency}, paid through ${account.provider}.`
            : 'Choose the billing country to see prices in its currency.'}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="grid gap-3 md:grid-cols-3">
          <div className="grid gap-1">
            <Label htmlFor="billing-country">Country</Label>
            <NativeSelect
              id="billing-country"
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              disabled={!manage}
            >
              {codes.map((code) => (
                <option key={code} value={code}>
                  {countryName(code)}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="grid gap-1">
            <Label htmlFor="billing-name">Name on invoices</Label>
            <Input
              id="billing-name"
              value={name}
              maxLength={200}
              onChange={(e) => setName(e.target.value)}
              disabled={!manage}
            />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="billing-tax">Tax id</Label>
            <Input
              id="billing-tax"
              value={taxId}
              maxLength={64}
              onChange={(e) => setTaxId(e.target.value)}
              disabled={!manage}
            />
          </div>
          {manage && (
            <div className="flex items-center gap-3 md:col-span-3">
              <Button type="submit" disabled={save.isPending}>
                Save billing details
              </Button>
              {save.isSuccess && <span className="text-sm text-fg-muted">Saved.</span>}
            </div>
          )}
          {save.error && (
            <Alert variant="danger" className="md:col-span-3">
              {(save.error as Error).message}
            </Alert>
          )}
        </form>
      </CardContent>
    </Card>
  );
}

function Offers({
  workspaceId,
  overview,
  manage,
}: {
  workspaceId: string;
  overview: BillingOverview;
  manage: boolean;
}) {
  const country = overview.account?.country ?? 'US';
  const [interval, setPeriod] = useState<Interval>(overview.subscription?.interval ?? 'month');
  const prices = useQuery({
    queryKey: ['catalogue', country],
    queryFn: () => billing.catalogue(country),
    staleTime: 3_600_000,
  });
  const buy = useMutation({
    mutationFn: (
      body: { kind: 'plan'; plan: PaidPlan; interval: Interval } | { kind: 'credits'; pack: Pack },
    ) => billing.checkout(workspaceId, body),
    onSuccess: go,
  });
  if (!prices.data) return null;
  const { currency } = prices.data;
  const sub = overview.subscription;
  const byContract = overview.plan === 'enterprise';
  return (
    <section className="grid gap-4" aria-labelledby="plans-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="plans-title" className="text-lg font-semibold">
          Plans
        </h2>
        <fieldset className="flex gap-1 rounded-md border p-0.5">
          <legend className="sr-only">Billing interval</legend>
          {(['month', 'year'] as const).map((value) => (
            <Button
              key={value}
              size="sm"
              variant={interval === value ? 'secondary' : 'ghost'}
              aria-pressed={interval === value}
              onClick={() => setPeriod(value)}
            >
              {value === 'month' ? 'Monthly' : 'Yearly (2 months free)'}
            </Button>
          ))}
        </fieldset>
      </div>
      <div className="grid gap-3 md:grid-cols-3">
        {prices.data.plans.map((offer) => {
          const current = sub?.plan === offer.plan && sub.interval === interval;
          return (
            <Card key={offer.plan}>
              <CardHeader>
                <CardTitle>{PLAN_NAMES[offer.plan]}</CardTitle>
                <CardDescription>
                  {number(offer.monthlyCredits)} pages a month, live API keys
                </CardDescription>
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-semibold tabular-nums">
                  {money(offer.prices[interval], currency)}
                  <span className="text-sm font-normal text-fg-muted"> / {interval}</span>
                </p>
              </CardContent>
              {manage && !byContract && (
                <CardFooter>
                  <Button
                    className="w-full"
                    variant={current ? 'outline' : 'primary'}
                    disabled={current || buy.isPending}
                    onClick={() => buy.mutate({ kind: 'plan', plan: offer.plan, interval })}
                    aria-label={
                      current
                        ? `${PLAN_NAMES[offer.plan]}, current plan`
                        : `Choose ${PLAN_NAMES[offer.plan]}`
                    }
                  >
                    {current ? 'Current plan' : 'Choose'}
                  </Button>
                </CardFooter>
              )}
            </Card>
          );
        })}
      </div>
      <h2 className="text-lg font-semibold">Credit packs</h2>
      <p className="-mt-2 text-sm text-fg-muted">
        One credit is one page. Credits do not expire and add to the plan's.
      </p>
      <div className="grid gap-3 md:grid-cols-3">
        {prices.data.packs.map((offer) => (
          <Card key={offer.pack}>
            <CardHeader>
              <CardTitle>{number(offer.credits)} credits</CardTitle>
              <CardDescription>{money(offer.price, currency)}</CardDescription>
            </CardHeader>
            {manage && (
              <CardFooter>
                <Button
                  className="w-full"
                  variant="outline"
                  disabled={buy.isPending}
                  onClick={() => buy.mutate({ kind: 'credits', pack: offer.pack })}
                  aria-label={`Buy ${number(offer.credits)} credits`}
                >
                  Buy
                </Button>
              </CardFooter>
            )}
          </Card>
        ))}
      </div>
      {buy.error && <Alert variant="danger">{(buy.error as Error).message}</Alert>}
      <p className="text-sm text-fg-muted">Prices are before tax.</p>
    </section>
  );
}

const STATUS = { succeeded: 'success', failed: 'danger', refunded: 'outline' } as const;

function Payments({ overview }: { overview: BillingOverview }) {
  if (overview.payments.length === 0) return null;
  return (
    <section className="grid gap-2" aria-labelledby="payments-title">
      <h2 id="payments-title" className="text-lg font-semibold">
        Payments
      </h2>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>When</TableHead>
            <TableHead>What</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="text-right">Amount</TableHead>
            <TableHead className="text-right">Credits</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {overview.payments.map((p) => (
            <TableRow key={p.id}>
              <TableCell>{dateTime(p.createdAt)}</TableCell>
              <TableCell>{p.description}</TableCell>
              <TableCell>
                <Badge variant={STATUS[p.status]}>{p.status}</Badge>
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {money(p.amount, p.currency)}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {p.credits ? `${p.status === 'refunded' ? '−' : '+'}${number(p.credits)}` : ''}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </section>
  );
}

export const Route = createLazyRoute('/w/$workspaceId/billing')({ component: BillingPage });

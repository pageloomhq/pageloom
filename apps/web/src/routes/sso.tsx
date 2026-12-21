// Single sign-on settings (5.11, adr/0195): owners and admins of a Business workspace add an OIDC
// identity provider, prove they own its email domain with a DNS record, and remove it.
import { Alert, Badge, Button, Input, Label } from '@pageloom/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createLazyRoute, useParams } from '@tanstack/react-router';
import { type FormEvent, useState } from 'react';
import { t } from '../i18n';
import { type SsoProvider, sso } from '../lib/api';

const EMPTY = { providerId: '', issuer: '', domain: '', clientId: '', clientSecret: '' };

function Verification({ provider }: { provider: SsoProvider }) {
  const queryClient = useQueryClient();
  const token = useMutation({ mutationFn: () => sso.requestVerification(provider.providerId) });
  const verify = useMutation({
    mutationFn: () => sso.verify(provider.providerId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['sso'] }),
  });
  const name = `_pageloom-sso-${provider.providerId}`;
  if (!token.data)
    return (
      <Button size="sm" variant="outline" onClick={() => token.mutate()} disabled={token.isPending}>
        {t('sso.verifyDomain', 'Verify the domain')}
      </Button>
    );
  return (
    <div className="grid gap-2 text-sm">
      <p>
        {t(
          'sso.addTxtRecord',
          'Add this TXT record to the DNS of {domain}, then check it. Nobody can sign in until it is found.',
          { domain: provider.domain },
        )}
      </p>
      <code className="break-all rounded bg-surface-muted p-2" data-testid="sso-record">
        {name}.{provider.domain} TXT "{name}={token.data.domainVerificationToken}"
      </code>
      <div className="flex gap-2">
        <Button size="sm" onClick={() => verify.mutate()} disabled={verify.isPending}>
          {t('sso.checkRecord', 'Check the record')}
        </Button>
      </div>
      {verify.isError && <Alert variant="danger">{(verify.error as Error).message}</Alert>}
    </div>
  );
}

function SsoPage() {
  const { workspaceId } = useParams({ from: '/w/$workspaceId/sso' });
  const queryClient = useQueryClient();
  const providers = useQuery({
    queryKey: ['sso', workspaceId],
    queryFn: () => sso.list(workspaceId),
  });
  const [form, setForm] = useState(EMPTY);
  const add = useMutation({
    mutationFn: () => sso.register(workspaceId, form),
    onSuccess: () => {
      setForm(EMPTY);
      void queryClient.invalidateQueries({ queryKey: ['sso'] });
    },
  });
  const remove = useMutation({
    mutationFn: (providerId: string) => sso.remove(providerId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['sso'] }),
  });
  const field = (key: keyof typeof EMPTY, label: string, type = 'text') => (
    <div className="grid gap-1.5">
      <Label htmlFor={`sso-${key}`}>{label}</Label>
      <Input
        id={`sso-${key}`}
        type={type}
        required
        autoComplete="off"
        value={form[key]}
        onChange={(event) => setForm({ ...form, [key]: event.target.value })}
      />
    </div>
  );
  const submit = (event: FormEvent) => {
    event.preventDefault();
    add.mutate();
  };
  return (
    <div className="mx-auto grid max-w-3xl gap-6 p-6">
      <div>
        <h1 className="text-2xl font-semibold">{t('sso.title', 'Single sign-on')}</h1>
        <p className="text-sm text-fg-muted">
          {t(
            'sso.description',
            'People with an address at your domain sign in through your identity provider and join this workspace as viewers. Business and Enterprise plans; owners and admins only.',
          )}
        </p>
      </div>
      {providers.isError && <Alert variant="danger">{(providers.error as Error).message}</Alert>}
      <ul className="grid gap-3">
        {(providers.data ?? []).map((provider) => (
          <li
            key={provider.providerId}
            className="grid gap-2 rounded-md border p-3"
            data-provider={provider.providerId}
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{provider.domain}</span>
              <span className="text-sm text-fg-muted">{provider.issuer}</span>
              {provider.domainVerified ? (
                <Badge variant="success">{t('sso.verified', 'Verified')}</Badge>
              ) : (
                <Badge variant="outline">{t('sso.notVerified', 'Domain not verified')}</Badge>
              )}
              <span className="ms-auto" />
              <Button
                size="sm"
                variant="outline"
                className="text-danger"
                onClick={() => remove.mutate(provider.providerId)}
              >
                {t('sso.remove', 'Remove')}
              </Button>
            </div>
            {!provider.domainVerified && <Verification provider={provider} />}
          </li>
        ))}
      </ul>
      <form className="grid gap-3 rounded-md border p-4" onSubmit={submit}>
        <h2 className="font-medium">{t('sso.addProvider', 'Add an OIDC identity provider')}</h2>
        {field('providerId', t('sso.providerId', 'Name (letters, digits and dashes)'))}
        {field('domain', t('sso.domain', 'Email domain'))}
        {field('issuer', t('sso.issuer', 'Issuer URL'), 'url')}
        {field('clientId', t('sso.clientId', 'Client ID'))}
        {field('clientSecret', t('sso.clientSecret', 'Client secret'), 'password')}
        <p className="text-sm text-fg-muted">
          {t('sso.redirectHint', 'Redirect URI to give your provider: {url}', {
            url: `${window.location.origin}/api/auth/sso/callback/${form.providerId || '<name>'}`,
          })}
        </p>
        {add.isError && <Alert variant="danger">{(add.error as Error).message}</Alert>}
        <Button type="submit" disabled={add.isPending}>
          {t('sso.add', 'Add provider')}
        </Button>
      </form>
    </div>
  );
}

export const Route = createLazyRoute('/w/$workspaceId/sso')({ component: SsoPage });

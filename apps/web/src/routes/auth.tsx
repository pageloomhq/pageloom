import { Alert, Button, Input, Label } from '@pageloom/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { type FormEvent, useState } from 'react';
import { t } from '../i18n';
import { auth } from '../lib/api';
import { AuthFrame, message } from './auth-frame';

export function SignInPage() {
  const search = useSearch({ from: '/sign-in' });
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const signIn = useMutation({
    mutationFn: () => auth.signIn(email, password),
    onSuccess: async () => {
      await queryClient.invalidateQueries();
      await navigate({ to: search.next ?? '/' });
    },
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    signIn.mutate();
  };
  // Single sign-on (adr/0195): the identity provider of the address's domain, then back here.
  const ssoSignIn = useMutation({
    mutationFn: () =>
      auth.signInSso(email, new URL(search.next ?? '/', window.location.origin).href),
    onSuccess: ({ url }) => window.location.assign(url),
  });
  return (
    <AuthFrame
      title={t('auth.signIn.title', 'Sign in to Pageloom')}
      description={t(
        'auth.signIn.description',
        'Templates, versions and keys for your workspaces.',
      )}
    >
      <form className="grid gap-3" onSubmit={submit}>
        <div className="grid gap-1.5">
          <Label htmlFor="email">{t('auth.email', 'Email')}</Label>
          <Input
            id="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="password">{t('auth.password', 'Password')}</Label>
          <Input
            id="password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>
        {signIn.isError && <Alert variant="danger">{message(signIn.error)}</Alert>}
        {ssoSignIn.isError && <Alert variant="danger">{message(ssoSignIn.error)}</Alert>}
        <Button type="submit" disabled={signIn.isPending}>
          {signIn.isPending ? t('auth.signingIn', 'Signing in…') : t('auth.signIn', 'Sign in')}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={!email.includes('@') || ssoSignIn.isPending}
          onClick={() => ssoSignIn.mutate()}
        >
          {t('auth.signInSso', 'Sign in with single sign-on')}
        </Button>
        <p className="text-sm text-fg-muted">
          {t('auth.newHere', 'New here?')}{' '}
          <Link
            to="/sign-up"
            search={search.next ? { next: search.next } : {}}
            className="text-primary underline underline-offset-4"
          >
            {t('auth.createAccountLink', 'Create an account')}
          </Link>
        </p>
      </form>
    </AuthFrame>
  );
}

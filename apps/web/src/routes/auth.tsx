import {
  Alert,
  Button,
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Label,
} from '@pageloom/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { type FormEvent, type ReactNode, useState } from 'react';
import { t } from '../i18n';
import { LanguageMenu, StudioThemeMenu } from '../i18n/language-menu';
import { ApiError, auth } from '../lib/api';

function AuthFrame({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <main className="relative grid min-h-dvh place-items-center bg-bg p-4">
      <div className="absolute top-3 end-3 flex gap-1">
        <LanguageMenu />
        <StudioThemeMenu />
      </div>
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle className="text-xl">{title}</CardTitle>
          <CardDescription>{description}</CardDescription>
        </CardHeader>
        {children}
      </Card>
    </main>
  );
}

const message = (error: unknown) =>
  error instanceof ApiError
    ? error.message
    : t('auth.unreachable', 'The studio could not reach the Pageloom API. Is it running?');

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
          <Link to="/sign-up" className="text-primary underline underline-offset-4">
            {t('auth.createAccountLink', 'Create an account')}
          </Link>
        </p>
      </form>
    </AuthFrame>
  );
}

export function SignUpPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const signUp = useMutation({
    mutationFn: () => auth.signUp(name, email, password),
    onSuccess: async () => {
      await queryClient.invalidateQueries();
      await navigate({ to: '/' });
    },
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    signUp.mutate();
  };
  return (
    <AuthFrame
      title={t('auth.signUp.title', 'Create your account')}
      description={t('auth.signUp.description', 'You get a personal workspace to start in.')}
    >
      <form className="grid gap-3" onSubmit={submit}>
        <div className="grid gap-1.5">
          <Label htmlFor="name">{t('auth.name', 'Name')}</Label>
          <Input
            id="name"
            autoComplete="name"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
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
            autoComplete="new-password"
            minLength={8}
            required
            aria-describedby="password-hint"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <p id="password-hint" className="text-xs text-fg-muted">
            {t('auth.passwordHint', 'At least 8 characters.')}
          </p>
        </div>
        {signUp.isError && <Alert variant="danger">{message(signUp.error)}</Alert>}
        <Button type="submit" disabled={signUp.isPending}>
          {signUp.isPending
            ? t('auth.creating', 'Creating…')
            : t('auth.createAccount', 'Create account')}
        </Button>
        <p className="text-sm text-fg-muted">
          {t('auth.haveAccount', 'Have an account?')}{' '}
          <Link to="/sign-in" className="text-primary underline underline-offset-4">
            {t('auth.signIn', 'Sign in')}
          </Link>
        </p>
      </form>
    </AuthFrame>
  );
}

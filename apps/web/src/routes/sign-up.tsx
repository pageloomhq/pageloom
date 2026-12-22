// Creating an account (adr/0234): open to anyone, or during the private beta only with an invite's
// link, whose address the form is then fixed to. Lazy: most visits already have an account.
import { Alert, Button, Input, Label } from '@pageloom/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createLazyRoute, Link, useNavigate, useSearch } from '@tanstack/react-router';
import { type FormEvent, useState } from 'react';
import { t } from '../i18n';
import { auth } from '../lib/api';
import { AuthFrame, message } from './auth-frame';

function SignInLink({ next }: { next: string | undefined }) {
  return (
    <p className="text-sm text-fg-muted">
      {t('auth.haveAccount', 'Have an account?')}{' '}
      <Link
        to="/sign-in"
        search={next ? { next } : {}}
        className="text-primary underline underline-offset-4"
      >
        {t('auth.signIn', 'Sign in')}
      </Link>
    </p>
  );
}

function SignUpPage() {
  const { invite, next } = useSearch({ from: '/sign-up' });
  const rule = useQuery({ queryKey: ['sign-up'], queryFn: auth.signUpMode, enabled: !invite });
  const invited = useQuery({
    queryKey: ['sign-up', invite],
    queryFn: () => auth.invite(invite as string),
    enabled: Boolean(invite),
    retry: false,
  });
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [typed, setEmail] = useState('');
  const email = invited.data?.email ?? typed;
  const [password, setPassword] = useState('');
  const signUp = useMutation({
    mutationFn: () => auth.signUp(name, email, password, invite),
    onSuccess: async () => {
      await queryClient.invalidateQueries();
      await navigate({ to: next ?? '/' });
    },
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    signUp.mutate();
  };
  if (invited.isError || (!invite && rule.data?.mode === 'invite')) {
    return (
      <AuthFrame
        title={t('auth.invite.title', 'Pageloom is in private beta')}
        description={t(
          'auth.invite.description',
          'An account needs an invitation. Open the link in your invitation email to create yours.',
        )}
      >
        <div className="grid gap-3">
          {invited.isError && <Alert variant="danger">{message(invited.error)}</Alert>}
          <SignInLink next={next} />
        </div>
      </AuthFrame>
    );
  }
  // The form waits for the answer, so nobody fills it in to be refused.
  if (invite ? invited.isPending : rule.isPending) return null;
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
            readOnly={Boolean(invited.data)}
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
        <SignInLink next={next} />
      </form>
    </AuthFrame>
  );
}

export const Route = createLazyRoute('/sign-up')({ component: SignUpPage });

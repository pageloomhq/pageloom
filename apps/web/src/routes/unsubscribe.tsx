// A delivery mail's unsubscribe link (build item 5.3, adr/0169): no sign-in. Says who the link is
// for and stops that workspace's delivery mail to the address with one button.
import { Alert, Button } from '@pageloom/ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import { createLazyRoute, useParams } from '@tanstack/react-router';
import { t } from '../i18n';
import { ApiError, unsubscribe } from '../lib/api';

function UnsubscribePage() {
  const { token } = useParams({ from: '/unsubscribe/$token' });
  const info = useQuery({
    queryKey: ['unsubscribe', token],
    queryFn: () => unsubscribe.get(token),
    retry: false,
  });
  const stop = useMutation({ mutationFn: () => unsubscribe.confirm(token) });
  return (
    <main className="min-h-dvh bg-bg">
      <div className="mx-auto grid max-w-xl gap-5 p-6">
        <h1 className="text-2xl font-semibold">
          {t('unsubscribe.stopTheseEmails', 'Stop these emails')}
        </h1>
        {info.isError ? (
          <Alert variant="danger">
            {info.error instanceof ApiError && info.error.status === 404
              ? t(
                  'unsubscribe.thisLinkDoesNot',
                  'This link does not work. Copy the whole link from the email.',
                )
              : t('unsubscribe.thePageCouldNot', 'The page could not be loaded. Try again later.')}
          </Alert>
        ) : !info.data ? (
          <p className="text-fg-muted">{t('unsubscribe.loading', 'Loading…')}</p>
        ) : stop.isSuccess ? (
          <Alert variant="success" role="status">
            {t(
              'unsubscribe.willGetNoMore',
              '{email} will get no more documents from {workspace}.',
              { email: info.data.email, workspace: info.data.workspace },
            )}
          </Alert>
        ) : (
          <>
            <p>
              {t(
                'unsubscribe.question',
                '{workspace} sends documents to {email} with Pageloom. Stop sending them to this address?',
                { workspace: info.data.workspace, email: info.data.email },
              )}
            </p>
            <div>
              <Button onClick={() => stop.mutate()} disabled={stop.isPending}>
                {t('unsubscribe.stopEmailsTo', 'Stop emails to {email}', {
                  email: info.data.email,
                })}
              </Button>
            </div>
            {stop.isError && (
              <Alert variant="danger">
                {t('unsubscribe.thatDidNotWork', 'That did not work. Try again in a moment.')}
              </Alert>
            )}
          </>
        )}
        <p className="text-xs text-fg-muted">
          {t('unsubscribe.madeWithPageloom', 'Made with Pageloom.')}
        </p>
      </div>
    </main>
  );
}

export const Route = createLazyRoute('/unsubscribe/$token')({ component: UnsubscribePage });

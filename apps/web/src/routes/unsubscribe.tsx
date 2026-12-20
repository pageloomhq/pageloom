// A delivery mail's unsubscribe link (build item 5.3, adr/0169): no sign-in. Says who the link is
// for and stops that workspace's delivery mail to the address with one button.
import { Alert, Button } from '@pageloom/ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import { createLazyRoute, useParams } from '@tanstack/react-router';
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
        <h1 className="text-2xl font-semibold">Stop these emails</h1>
        {info.isError ? (
          <Alert variant="danger">
            {info.error instanceof ApiError && info.error.status === 404
              ? 'This link does not work. Copy the whole link from the email.'
              : 'The page could not be loaded. Try again later.'}
          </Alert>
        ) : !info.data ? (
          <p className="text-fg-muted">Loading…</p>
        ) : stop.isSuccess ? (
          <Alert variant="success" role="status">
            {info.data.email} will get no more documents from {info.data.workspace}.
          </Alert>
        ) : (
          <>
            <p>
              {info.data.workspace} sends documents to {info.data.email} with Pageloom. Stop sending
              them to this address?
            </p>
            <div>
              <Button onClick={() => stop.mutate()} disabled={stop.isPending}>
                Stop emails to {info.data.email}
              </Button>
            </div>
            {stop.isError && (
              <Alert variant="danger">That did not work. Try again in a moment.</Alert>
            )}
          </>
        )}
        <p className="text-xs text-fg-muted">Made with Pageloom.</p>
      </div>
    </main>
  );
}

export const Route = createLazyRoute('/unsubscribe/$token')({ component: UnsubscribePage });

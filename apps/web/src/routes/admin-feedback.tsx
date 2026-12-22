// Feedback from the studio on the admin page (adr/0235): staff read it, answer by mail and mark it
// done.
import { Alert, Badge, Button, Label, NativeSelect } from '@pageloom/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { t } from '../i18n';
import { ApiError, type FeedbackEntry, feedback } from '../lib/api';
import { timeAgo } from '../lib/format';

const kindName = (kind: FeedbackEntry['kind']) =>
  ({
    problem: t('feedback.problem', 'A problem'),
    idea: t('feedback.idea', 'An idea'),
    other: t('feedback.other', 'Something else'),
  })[kind];

export function FeedbackInbox({ onOpen }: { onOpen(workspaceId: string): void }) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<FeedbackEntry['status']>('open');
  const list = useQuery({
    queryKey: ['admin', 'feedback', status],
    queryFn: () => feedback.list(status),
  });
  const change = useMutation({
    mutationFn: (entry: FeedbackEntry) =>
      feedback.setStatus(entry.id, entry.status === 'open' ? 'done' : 'open'),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['admin', 'feedback'] }),
  });
  const problem = list.error ?? change.error;
  return (
    <section aria-labelledby="feedback" className="grid gap-2" data-testid="feedback-inbox">
      <div className="flex items-center gap-2">
        <h2 id="feedback" className="text-lg font-semibold">
          {t('feedback.inbox', 'Feedback')}
        </h2>
        <Label htmlFor="feedback-status" className="sr-only">
          {t('feedback.show', 'Show feedback that is')}
        </Label>
        <NativeSelect
          id="feedback-status"
          className="ms-auto w-32"
          value={status}
          onChange={(e) => setStatus(e.target.value as FeedbackEntry['status'])}
        >
          <option value="open">{t('feedback.open', 'Open')}</option>
          <option value="done">{t('feedback.done', 'Done')}</option>
        </NativeSelect>
      </div>
      {problem && (
        <Alert variant="danger">
          {problem instanceof ApiError
            ? problem.message
            : t('admin.somethingWentWrong', 'Something went wrong.')}
        </Alert>
      )}
      {list.data?.length === 0 && (
        <p className="text-sm text-fg-muted">{t('feedback.none', 'Nothing here.')}</p>
      )}
      <ul className="grid gap-2">
        {(list.data ?? []).map((entry) => (
          <li key={entry.id} className="grid gap-1 rounded-md border bg-surface p-3 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={entry.kind === 'problem' ? 'danger' : 'outline'}>
                {kindName(entry.kind)}
              </Badge>
              {entry.userEmail && (
                <a className="underline underline-offset-4" href={`mailto:${entry.userEmail}`}>
                  {entry.userEmail}
                </a>
              )}
              <Button
                variant="link"
                className="h-auto p-0"
                onClick={() => onOpen(entry.workspaceId)}
              >
                {entry.workspaceName}
              </Button>
              <span className="text-fg-muted">{timeAgo(entry.createdAt)}</span>
              <Button
                size="sm"
                variant="outline"
                className="ms-auto"
                disabled={change.isPending}
                onClick={() => change.mutate(entry)}
              >
                {entry.status === 'open'
                  ? t('feedback.markDone', 'Mark done')
                  : t('feedback.reopen', 'Open again')}
              </Button>
            </div>
            <p className="whitespace-pre-wrap break-words" dir="auto">
              {entry.message}
            </p>
            <p className="break-words font-mono text-xs text-fg-muted" dir="ltr">
              {entry.route} · {entry.release} · {entry.browser}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}

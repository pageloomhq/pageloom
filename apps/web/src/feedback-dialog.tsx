import {
  Alert,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Label,
  NativeSelect,
} from '@pageloom/ui';
import { useMutation } from '@tanstack/react-query';
import { useRouterState } from '@tanstack/react-router';
import { type FormEvent, useState } from 'react';
import { t } from './i18n';
import { ApiError, type FeedbackKind, feedback } from './lib/api';

export default function FeedbackDialog({
  workspaceId,
  onClose,
}: {
  workspaceId: string;
  onClose(): void;
}) {
  // The route's pattern, never the filled-in path.
  const route = useRouterState({ select: (state) => state.matches.at(-1)?.fullPath ?? '/' });
  const [kind, setKind] = useState<FeedbackKind>('problem');
  const [message, setMessage] = useState('');
  const send = useMutation({
    mutationFn: () => feedback.send(workspaceId, { kind, message, route, release: __RELEASE__ }),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    send.mutate();
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('feedback.title', 'Send feedback')}</DialogTitle>
          <DialogDescription>
            {send.isSuccess
              ? t('feedback.thanks', 'Thank you. The Pageloom team will read it.')
              : t(
                  'feedback.description',
                  'The Pageloom team reads it. Your email, this screen, the studio build and your browser go with it; your templates and data do not.',
                )}
          </DialogDescription>
        </DialogHeader>
        {send.isSuccess ? (
          <DialogFooter>
            <Button onClick={onClose}>{t('feedback.close', 'Close')}</Button>
          </DialogFooter>
        ) : (
          <form className="grid gap-3" onSubmit={submit}>
            <div className="grid gap-1.5">
              <Label htmlFor="feedback-kind">{t('feedback.kind', 'What is it?')}</Label>
              <NativeSelect
                id="feedback-kind"
                value={kind}
                onChange={(e) => setKind(e.target.value as FeedbackKind)}
              >
                <option value="problem">{t('feedback.problem', 'A problem')}</option>
                <option value="idea">{t('feedback.idea', 'An idea')}</option>
                <option value="other">{t('feedback.other', 'Something else')}</option>
              </NativeSelect>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="feedback-message">{t('feedback.message', 'Your message')}</Label>
              <textarea
                id="feedback-message"
                className="min-h-32 rounded-md border bg-surface p-2 text-sm"
                required
                maxLength={4000}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
              />
            </div>
            {send.isError && (
              <Alert variant="danger">
                {send.error instanceof ApiError
                  ? send.error.message
                  : t('feedback.notSent', 'It could not be sent. Try again.')}
              </Alert>
            )}
            <DialogFooter>
              <Button type="submit" disabled={!message.trim() || send.isPending}>
                {t('feedback.send', 'Send')}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

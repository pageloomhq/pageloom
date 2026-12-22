// Send feedback (adr/0235), on every workspace screen and in the editor. The dialog loads when opened.
import { Button } from '@pageloom/ui';
import { Megaphone } from 'lucide-react';
import { lazy, Suspense, useState } from 'react';
import { t } from './i18n';

const FeedbackDialog = lazy(() => import('./feedback-dialog'));

export function FeedbackButton({
  workspaceId,
  className,
}: {
  workspaceId: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        className={className}
        aria-label={t('feedback.title', 'Send feedback')}
        title={t('feedback.title', 'Send feedback')}
        onClick={() => setOpen(true)}
      >
        <Megaphone />
      </Button>
      {open && (
        <Suspense fallback={null}>
          <FeedbackDialog workspaceId={workspaceId} onClose={() => setOpen(false)} />
        </Suspense>
      )}
    </>
  );
}

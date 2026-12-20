// Delivery (build item 5.3, adr/0169): pick where a job's file is sent, and show how it went.
// Used by the bulk page and the schedules dialog (both lazy routes).
import { Badge, Checkbox, Label } from '@pageloom/ui';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { t } from '../i18n';
import { type DeliveryInfo, deliveryTargets, jobs } from '../lib/api';

/** Checkboxes for the workspace's turned-on targets; nothing shows when there are none. */
export function SendTo({
  workspaceId,
  value,
  onChange,
}: {
  workspaceId: string;
  value: string[];
  onChange: (ids: string[]) => void;
}) {
  const list = useQuery({
    queryKey: ['delivery-targets', workspaceId],
    queryFn: () => deliveryTargets.list(workspaceId),
  });
  const on = (list.data ?? []).filter((t) => t.enabled);
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-1 text-sm font-medium">{t('sendTo.alsoSendTo', 'Also send to')}</legend>
      {on.length === 0 ? (
        <p className="text-sm text-fg-muted">
          {t('sendTo.onlyTheDownloadLink', 'Only the download link.')}{' '}
          <Link
            to="/w/$workspaceId/delivery"
            params={{ workspaceId }}
            className="text-primary underline"
          >
            {t('sendTo.addAnEmailList', 'Add an email list or a bucket')}
          </Link>
        </p>
      ) : (
        on.map((t) => {
          const id = `send-to-${t.id}`;
          return (
            <div key={t.id} className="flex items-center gap-2">
              <Checkbox
                id={id}
                checked={value.includes(t.id)}
                onCheckedChange={(checked) =>
                  onChange(checked ? [...value, t.id] : value.filter((v) => v !== t.id))
                }
              />
              <Label htmlFor={id} className="font-normal">
                {t.name}{' '}
                <span className="text-fg-muted">({t.kind === 'email' ? 'email' : 'bucket'})</span>
              </Label>
            </div>
          );
        })
      )}
    </fieldset>
  );
}

const done = (list: DeliveryInfo[] | undefined) =>
  list !== undefined && list.length > 0 && list.every((d) => d.status !== 'queued');

/** Where a finished job's file went; polls while deliveries are queued. */
export function Deliveries({ workspaceId, jobId }: { workspaceId: string; jobId: string }) {
  const list = useQuery({
    queryKey: ['deliveries', workspaceId, jobId],
    queryFn: () => jobs.deliveries(workspaceId, jobId),
    refetchInterval: (query) => (done(query.state.data) ? false : 1_500),
  });
  if (!list.data || list.data.length === 0) return null;
  return (
    <ul className="grid gap-1" aria-label={t('sendTo.deliveries', 'Deliveries')}>
      {list.data.map((d) => (
        <li key={d.id} className="flex flex-wrap items-center gap-2 text-sm">
          <Badge
            variant={d.status === 'sent' ? 'success' : d.status === 'failed' ? 'danger' : 'neutral'}
          >
            {d.status === 'sent'
              ? t('sendTo.sent', 'Sent')
              : d.status === 'failed'
                ? t('sendTo.failed', 'Failed')
                : t('sendTo.sending', 'Sending')}
          </Badge>
          <span>{d.targetName}</span>
          {d.error && <span className="text-fg-muted">{d.error.message}</span>}
        </li>
      ))}
    </ul>
  );
}

// Delivery (build item 5.3, adr/0169): email lists and S3 buckets a job's file is sent to. Owners
// and admins make them; jobs and schedules pick them under "Also send to".
import {
  Alert,
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  NativeSelect,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@pageloom/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createLazyRoute, useParams } from '@tanstack/react-router';
import { Plus, Send, Trash2 } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { t } from '../i18n';
import {
  ApiError,
  type DeliveryTargetInfo,
  deliveryTargets,
  type EmailSettings,
  type S3Settings,
} from '../lib/api';
import { dateTime } from '../lib/format';

const failure = (error: unknown) =>
  error instanceof ApiError
    ? error.message
    : t('delivery.somethingWentWrong', 'Something went wrong.');

/** Where a target sends, in a few words. */
function where(t: DeliveryTargetInfo): string {
  const s = t.settings;
  if (t.kind === 'email') {
    const to = (s.to as string[] | undefined) ?? [];
    return to.length === 1 ? (to[0] as string) : `${to.length} addresses`;
  }
  return `${s.bucket as string}/${(s.prefix as string | undefined) ?? ''}`;
}

function DeliveryPage() {
  const { workspaceId } = useParams({ from: '/w/$workspaceId/delivery' });
  const queryClient = useQueryClient();
  const list = useQuery({
    queryKey: ['delivery-targets', workspaceId],
    queryFn: () => deliveryTargets.list(workspaceId),
  });
  const [creating, setCreating] = useState(false);
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: ['delivery-targets', workspaceId] });
  return (
    <div className="mx-auto grid max-w-5xl gap-4 p-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">{t('delivery.delivery', 'Delivery')}</h1>
        <span className="ms-auto" />
        <Button onClick={() => setCreating(true)}>
          <Plus aria-hidden /> {t('delivery.newTarget', 'New target')}
        </Button>
      </div>
      <p className="text-sm text-fg-muted">
        {t(
          'delivery.sendAFinishedJob',
          "Send a finished job's file on: email a download link to a list of addresses, or put the file in your own S3-compatible bucket. Pick targets when you generate from a spreadsheet or make a schedule.",
        )}
      </p>
      {list.isError && <Alert variant="danger">{failure(list.error)}</Alert>}
      {list.data?.length === 0 && (
        <Alert>
          <Send aria-hidden className="me-2 inline size-4" />
          {t('delivery.noDeliveryTargetsYet', 'No delivery targets yet.')}
        </Alert>
      )}
      {list.data && list.data.length > 0 && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('delivery.name', 'Name')}</TableHead>
              <TableHead>{t('delivery.sendsTo', 'Sends to')}</TableHead>
              <TableHead>{t('delivery.lastUsed', 'Last used')}</TableHead>
              <TableHead>{t('delivery.on', 'On')}</TableHead>
              <TableHead>
                <span className="sr-only">{t('delivery.actions', 'Actions')}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.data.map((t) => (
              <Row key={t.id} workspaceId={workspaceId} target={t} onChange={refresh} />
            ))}
          </TableBody>
        </Table>
      )}
      {creating && (
        <NewTargetDialog
          workspaceId={workspaceId}
          onClose={() => setCreating(false)}
          onCreated={() => {
            setCreating(false);
            void refresh();
          }}
        />
      )}
    </div>
  );
}

function Row({
  workspaceId,
  target,
  onChange,
}: {
  workspaceId: string;
  target: DeliveryTargetInfo;
  onChange: () => void;
}) {
  const toggle = useMutation({
    mutationFn: (enabled: boolean) => deliveryTargets.update(workspaceId, target.id, { enabled }),
    onSuccess: onChange,
  });
  const test = useMutation({
    mutationFn: () => deliveryTargets.test(workspaceId, target.id),
    onSuccess: onChange,
  });
  const remove = useMutation({
    mutationFn: () => deliveryTargets.remove(workspaceId, target.id),
    onSuccess: onChange,
  });
  const error = toggle.error ?? test.error ?? remove.error;
  return (
    <TableRow>
      <TableCell>
        <div className="font-medium">{target.name}</div>
        <div className="text-sm text-fg-muted">
          {target.kind === 'email'
            ? t('delivery.email', 'Email')
            : t('delivery.s3Bucket', 'S3 bucket')}
        </div>
        {error && <div className="text-sm text-danger">{failure(error)}</div>}
      </TableCell>
      <TableCell>
        <span className="break-all">{where(target)}</span>
        {test.data && (
          <div role="status" className="text-sm">
            {test.data.ok ? (
              <Badge variant="success">{t('delivery.testSent', 'Test sent')}</Badge>
            ) : (
              <>
                <Badge variant="danger">{t('delivery.testFailed', 'Test failed')}</Badge>{' '}
                {test.data.error?.message}
              </>
            )}
          </div>
        )}
      </TableCell>
      <TableCell>
        {target.lastUsedAt ? dateTime(target.lastUsedAt) : t('delivery.notYet', 'Not yet')}
        {target.lastError && !test.data && (
          <div className="text-sm">
            <Badge variant="danger">{t('delivery.failed', 'Failed')}</Badge>{' '}
            {target.lastError.message}
          </div>
        )}
      </TableCell>
      <TableCell>
        <Switch
          checked={target.enabled}
          onCheckedChange={(on) => toggle.mutate(on)}
          aria-label={`${target.name} on`}
        />
      </TableCell>
      <TableCell className="whitespace-nowrap text-end">
        <Button variant="ghost" size="sm" onClick={() => test.mutate()} disabled={test.isPending}>
          <Send aria-hidden /> {t('delivery.sendATest', 'Send a test')}
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label={`Delete ${target.name}`}
          onClick={() => remove.mutate()}
          disabled={remove.isPending}
        >
          <Trash2 aria-hidden />
        </Button>
      </TableCell>
    </TableRow>
  );
}

/** Addresses typed one per line or separated by commas. */
const addresses = (text: string) =>
  text
    .split(/[\s,;]+/)
    .map((a) => a.trim())
    .filter(Boolean);

function NewTargetDialog({
  workspaceId,
  onClose,
  onCreated,
}: {
  workspaceId: string;
  onClose: () => void;
  onCreated: () => void;
}) {
  const [kind, setKind] = useState<'email' | 's3'>('email');
  const [name, setName] = useState('');
  const [to, setTo] = useState('');
  const [subject, setSubject] = useState('{file} from {workspace}');
  const [message, setMessage] = useState('');
  const [replyTo, setReplyTo] = useState('');
  const [endpoint, setEndpoint] = useState('https://s3.amazonaws.com');
  const [region, setRegion] = useState('us-east-1');
  const [bucket, setBucket] = useState('');
  const [prefix, setPrefix] = useState('pageloom/{date}/');
  const [accessKeyId, setAccessKeyId] = useState('');
  const [secretAccessKey, setSecretAccessKey] = useState('');
  const [pathStyle, setPathStyle] = useState(false);
  const create = useMutation({
    mutationFn: () => {
      const settings: EmailSettings | S3Settings =
        kind === 'email'
          ? {
              kind,
              to: addresses(to),
              subject,
              message,
              replyTo: replyTo.trim() || null,
            }
          : { kind, endpoint, region, bucket, prefix, accessKeyId, secretAccessKey, pathStyle };
      return deliveryTargets.create(workspaceId, { name, settings });
    },
    onSuccess: onCreated,
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    create.mutate();
  };
  const field = (id: string, label: string, input: React.ReactNode, hint?: string) => (
    <div className="grid gap-1">
      <Label htmlFor={id}>{label}</Label>
      {input}
      {hint && <p className="text-sm text-fg-muted">{hint}</p>}
    </div>
  );
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('delivery.newDeliveryTarget', 'New delivery target')}</DialogTitle>
          <DialogDescription>
            {kind === 'email'
              ? t(
                  'delivery.eachAddressGetsIts',
                  'Each address gets its own mail with a download link, kept as long as the file.',
                )
              : t(
                  'delivery.theFileIsPut',
                  t(
                    'delivery.theFileIsPut2',
                    'The file is put under the prefix. The secret key is kept encrypted and never shown again.',
                  ),
                )}
          </DialogDescription>
        </DialogHeader>
        <form id="new-target" onSubmit={submit} className="grid gap-3">
          {field(
            'target-kind',
            t('delivery.kind', 'Kind'),
            <NativeSelect
              id="target-kind"
              value={kind}
              onChange={(e) => setKind(e.target.value as 'email' | 's3')}
            >
              <option value="email">{t('delivery.emailALink', 'Email a link')}</option>
              <option value="s3">{t('delivery.s3CompatibleBucket', 'S3-compatible bucket')}</option>
            </NativeSelect>,
          )}
          {field(
            'target-name',
            t('delivery.name2', 'Name'),
            <Input
              id="target-name"
              value={name}
              required
              maxLength={100}
              onChange={(e) => setName(e.target.value)}
            />,
          )}
          {kind === 'email' ? (
            <>
              {field(
                'target-to',
                t('delivery.addresses', 'Addresses'),
                <textarea
                  id="target-to"
                  className="min-h-16 rounded-md border bg-surface p-2 text-sm"
                  value={to}
                  required
                  onChange={(e) => setTo(e.target.value)}
                />,
                t('delivery.upToOnePer', 'Up to 10, one per line.'),
              )}
              {field(
                'target-subject',
                t('delivery.subject', 'Subject'),
                <Input
                  id="target-subject"
                  value={subject}
                  maxLength={200}
                  onChange={(e) => setSubject(e.target.value)}
                />,
                t(
                  'delivery.mayHoldFileTemplate',
                  'May hold {file}, {template}, {workspace} and {date}.',
                ),
              )}{' '}
              {field(
                'target-message',
                t('delivery.message', 'Message'),
                <textarea
                  id="target-message"
                  className="min-h-16 rounded-md border bg-surface p-2 text-sm"
                  value={message}
                  maxLength={2000}
                  onChange={(e) => setMessage(e.target.value)}
                />,
              )}
              {field(
                'target-reply',
                t('delivery.repliesGoTo', 'Replies go to'),
                <Input
                  id="target-reply"
                  type="email"
                  value={replyTo}
                  onChange={(e) => setReplyTo(e.target.value)}
                />,
              )}
            </>
          ) : (
            <>
              {field(
                'target-endpoint',
                t('delivery.endpoint', 'Endpoint'),
                <Input
                  id="target-endpoint"
                  type="url"
                  value={endpoint}
                  required
                  onChange={(e) => setEndpoint(e.target.value)}
                />,
              )}
              <div className="grid grid-cols-2 gap-3">
                {field(
                  'target-region',
                  t('delivery.region', 'Region'),
                  <Input
                    id="target-region"
                    value={region}
                    required
                    onChange={(e) => setRegion(e.target.value)}
                  />,
                )}
                {field(
                  'target-bucket',
                  t('delivery.bucket', 'Bucket'),
                  <Input
                    id="target-bucket"
                    value={bucket}
                    required
                    onChange={(e) => setBucket(e.target.value)}
                  />,
                )}
              </div>
              {field(
                'target-prefix',
                t('delivery.keyPrefix', 'Key prefix'),
                <Input
                  id="target-prefix"
                  value={prefix}
                  onChange={(e) => setPrefix(e.target.value)}
                />,
                t('delivery.mayHoldDateAnd', 'May hold {date} and {template}.'),
              )}{' '}
              {field(
                'target-key',
                t('delivery.accessKeyId', 'Access key ID'),
                <Input
                  id="target-key"
                  value={accessKeyId}
                  required
                  autoComplete="off"
                  onChange={(e) => setAccessKeyId(e.target.value)}
                />,
              )}
              {field(
                'target-secret',
                t('delivery.secretAccessKey', 'Secret access key'),
                <Input
                  id="target-secret"
                  type="password"
                  value={secretAccessKey}
                  required
                  autoComplete="new-password"
                  onChange={(e) => setSecretAccessKey(e.target.value)}
                />,
              )}
              <div className="flex items-center gap-2">
                <Switch id="target-path" checked={pathStyle} onCheckedChange={setPathStyle} />
                <Label htmlFor="target-path">
                  {t('delivery.bucketInThePath', 'Bucket in the path (MinIO and others)')}
                </Label>
              </div>
            </>
          )}
          {create.error && <Alert variant="danger">{failure(create.error)}</Alert>}
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t('delivery.cancel', 'Cancel')}
          </Button>
          <Button type="submit" form="new-target" disabled={create.isPending}>
            {t('delivery.createTarget', 'Create target')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export const Route = createLazyRoute('/w/$workspaceId/delivery')({ component: DeliveryPage });

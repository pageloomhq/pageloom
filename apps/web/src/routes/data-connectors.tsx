// Data connectors (7.x, adr/0223): web links, Airtable tables and Google Sheets tabs that jobs and
// schedules read their records from. Owners and admins make them; anyone who can start a job can
// try one against a template.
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@pageloom/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createLazyRoute, useParams } from '@tanstack/react-router';
import { Database, Eye, Plus, Trash2 } from 'lucide-react';
import { type FormEvent, type ReactNode, useState } from 'react';
import { t } from '../i18n';
import {
  ApiError,
  type ConnectorInfo,
  type ConnectorKind,
  type ConnectorSettings,
  dataConnectors,
  templates,
} from '../lib/api';
import { dateTime } from '../lib/format';

const failure = (error: unknown) =>
  error instanceof ApiError
    ? error.message
    : t('connectors.somethingWentWrong', 'Something went wrong.');

const kindName = (kind: ConnectorKind) =>
  kind === 'link'
    ? t('connectors.kindLink', 'Web link')
    : kind === 'airtable'
      ? t('connectors.kindAirtable', 'Airtable')
      : t('connectors.kindSheets', 'Google Sheets');

/** Where a connector reads, in a few words. */
function source(c: ConnectorInfo): string {
  const s = c.settings;
  if (c.kind === 'link') return s.url as string;
  if (c.kind === 'airtable') {
    return [s.base, s.table, s.view].filter((v) => typeof v === 'string' && v).join(' / ');
  }
  return `${s.spreadsheet as string} · gid ${s.gid as string}`;
}

function ConnectorsPage() {
  const { workspaceId } = useParams({ from: '/w/$workspaceId/data' });
  const queryClient = useQueryClient();
  const list = useQuery({
    queryKey: ['data-connectors', workspaceId],
    queryFn: () => dataConnectors.list(workspaceId),
  });
  const [creating, setCreating] = useState(false);
  const [trying, setTrying] = useState<ConnectorInfo | null>(null);
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: ['data-connectors', workspaceId] });
  return (
    <div className="mx-auto grid max-w-5xl gap-4 p-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">{t('connectors.title', 'Data connectors')}</h1>
        <span className="ms-auto" />
        <Button onClick={() => setCreating(true)}>
          <Plus aria-hidden /> {t('connectors.new', 'New connector')}
        </Button>
      </div>
      <p className="text-sm text-fg-muted">
        {t(
          'connectors.intro',
          'Read records from where they already are: a web link (JSON, CSV or .xlsx), an Airtable table or a Google Sheets tab. Schedules and bulk jobs read the connector each time; columns go to the data fields with the same name.',
        )}
      </p>
      {list.isError && <Alert variant="danger">{failure(list.error)}</Alert>}
      {list.data?.length === 0 && (
        <Alert>
          <Database aria-hidden className="me-2 inline size-4" />
          {t('connectors.none', 'No data connectors yet.')}
        </Alert>
      )}
      {list.data && list.data.length > 0 && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('connectors.name', 'Name')}</TableHead>
              <TableHead>{t('connectors.readsFrom', 'Reads from')}</TableHead>
              <TableHead>{t('connectors.lastRead', 'Last read')}</TableHead>
              <TableHead>
                <span className="sr-only">{t('connectors.actions', 'Actions')}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.data.map((c) => (
              <Row
                key={c.id}
                workspaceId={workspaceId}
                connector={c}
                onTry={() => setTrying(c)}
                onChange={refresh}
              />
            ))}
          </TableBody>
        </Table>
      )}
      {creating && (
        <NewConnectorDialog
          workspaceId={workspaceId}
          onClose={() => setCreating(false)}
          onCreated={() => {
            setCreating(false);
            void refresh();
          }}
        />
      )}
      {trying && (
        <TryDialog
          workspaceId={workspaceId}
          connector={trying}
          onClose={() => {
            setTrying(null);
            void refresh();
          }}
        />
      )}
    </div>
  );
}

function Row({
  workspaceId,
  connector,
  onTry,
  onChange,
}: {
  workspaceId: string;
  connector: ConnectorInfo;
  onTry: () => void;
  onChange: () => void;
}) {
  const remove = useMutation({
    mutationFn: () => dataConnectors.remove(workspaceId, connector.id),
    onSuccess: onChange,
  });
  return (
    <TableRow>
      <TableCell>
        <div className="font-medium">{connector.name}</div>
        <div className="text-sm text-fg-muted">
          {kindName(connector.kind)}
          {connector.hasSecret && ` · ${t('connectors.withKey', 'with a key')}`}
        </div>
        {remove.error && <div className="text-sm text-danger">{failure(remove.error)}</div>}
      </TableCell>
      <TableCell>
        <span className="break-all text-sm">{source(connector)}</span>
      </TableCell>
      <TableCell>
        {connector.lastReadAt ? dateTime(connector.lastReadAt) : t('connectors.notYet', 'Not yet')}
        {connector.lastError && (
          <div className="text-sm">
            <Badge variant="danger">{t('connectors.failed', 'Failed')}</Badge>{' '}
            {connector.lastError.message}
          </div>
        )}
      </TableCell>
      <TableCell className="whitespace-nowrap text-end">
        <Button variant="ghost" size="sm" onClick={onTry}>
          <Eye aria-hidden /> {t('connectors.try', 'Try it')}
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t('connectors.delete', 'Delete {name}', { name: connector.name })}
          onClick={() => remove.mutate()}
          disabled={remove.isPending}
        >
          <Trash2 aria-hidden />
        </Button>
      </TableCell>
    </TableRow>
  );
}

function TryDialog({
  workspaceId,
  connector,
  onClose,
}: {
  workspaceId: string;
  connector: ConnectorInfo;
  onClose: () => void;
}) {
  const names = useQuery({
    queryKey: ['templates', workspaceId, 'list', {}],
    queryFn: () => templates.list(workspaceId),
  });
  const [templateId, setTemplateId] = useState('');
  const chosen = templateId || names.data?.[0]?.id || '';
  const read = useMutation({
    mutationFn: () => dataConnectors.preview(workspaceId, connector.id, chosen),
  });
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {t('connectors.tryTitle', 'Try {name}', { name: connector.name })}
          </DialogTitle>
          <DialogDescription>
            {t(
              'connectors.tryHelp',
              'Reads the connector for a template’s deployed version, as a job would. Nothing is made or charged.',
            )}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-end gap-2">
          <div className="grid flex-1 gap-1">
            <Label htmlFor="try-template">{t('connectors.template', 'Template')}</Label>
            <NativeSelect
              id="try-template"
              value={chosen}
              onChange={(e) => setTemplateId(e.target.value)}
            >
              {(names.data ?? []).map((tpl) => (
                <option key={tpl.id} value={tpl.id}>
                  {tpl.name}
                </option>
              ))}
            </NativeSelect>
          </div>
          <Button onClick={() => read.mutate()} disabled={!chosen || read.isPending}>
            {read.isPending ? t('connectors.reading', 'Reading…') : t('connectors.read', 'Read')}
          </Button>
        </div>
        {read.error && <Alert variant="danger">{failure(read.error)}</Alert>}
        {read.data && (
          <div className="grid gap-2" role="status">
            <p className="text-sm">
              {t(
                'connectors.count',
                '{count, plural, one {# record read.} other {# records read.}}',
                { count: read.data.count },
              )}
            </p>
            {read.data.columns && read.data.mapping && (
              <ul className="grid gap-1 text-sm" aria-label={t('connectors.columns', 'Columns')}>
                {read.data.columns.map((column, i) => (
                  <li key={column || i}>
                    {column || '—'} →{' '}
                    {read.data.mapping?.[i] ?? (
                      <span className="text-fg-muted">{t('connectors.skipped', 'not used')}</span>
                    )}
                  </li>
                ))}
              </ul>
            )}
            <pre className="max-h-64 overflow-auto rounded-md border bg-surface p-2 text-xs">
              {JSON.stringify(read.data.records.slice(0, 5), null, 2)}
            </pre>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t('connectors.close', 'Close')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function NewConnectorDialog({
  workspaceId,
  onClose,
  onCreated,
}: {
  workspaceId: string;
  onClose: () => void;
  onCreated: () => void;
}) {
  const [kind, setKind] = useState<ConnectorKind>('google-sheets');
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [header, setHeader] = useState('');
  const [secret, setSecret] = useState('');
  const [base, setBase] = useState('');
  const [table, setTable] = useState('');
  const [view, setView] = useState('');
  const [token, setToken] = useState('');
  const create = useMutation({
    mutationFn: () => {
      const settings: ConnectorSettings =
        kind === 'link'
          ? {
              kind,
              url,
              ...(header.trim() && { header: header.trim(), secret }),
            }
          : kind === 'airtable'
            ? { kind, base: base.trim(), table: table.trim(), view: view.trim() || null, token }
            : { kind, url };
      return dataConnectors.create(workspaceId, { name, settings });
    },
    onSuccess: onCreated,
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    create.mutate();
  };
  const field = (id: string, label: string, input: ReactNode, hint?: string) => (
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
          <DialogTitle>{t('connectors.newTitle', 'New data connector')}</DialogTitle>
          <DialogDescription>
            {t(
              'connectors.secretsKept',
              'Keys and tokens are kept encrypted and never shown again.',
            )}
          </DialogDescription>
        </DialogHeader>
        <form id="new-connector" onSubmit={submit} className="grid gap-3">
          {field(
            'connector-kind',
            t('connectors.kind', 'Kind'),
            <NativeSelect
              id="connector-kind"
              value={kind}
              onChange={(e) => setKind(e.target.value as ConnectorKind)}
            >
              <option value="google-sheets">{kindName('google-sheets')}</option>
              <option value="airtable">{kindName('airtable')}</option>
              <option value="link">{kindName('link')}</option>
            </NativeSelect>,
          )}
          {field(
            'connector-name',
            t('connectors.name2', 'Name'),
            <Input
              id="connector-name"
              value={name}
              required
              maxLength={100}
              onChange={(e) => setName(e.target.value)}
            />,
          )}
          {kind === 'google-sheets' &&
            field(
              'connector-sheet',
              t('connectors.sheetLink', 'Sheet link'),
              <Input
                id="connector-sheet"
                type="url"
                value={url}
                required
                placeholder="https://docs.google.com/spreadsheets/d/…"
                onChange={(e) => setUrl(e.target.value)}
              />,
              t(
                'connectors.sheetHelp',
                'Share the sheet with “Anyone with the link”, open the tab to read, and copy the link.',
              ),
            )}
          {kind === 'link' && (
            <>
              {field(
                'connector-url',
                t('connectors.link', 'Link'),
                <Input
                  id="connector-url"
                  type="url"
                  value={url}
                  required
                  placeholder="https://"
                  onChange={(e) => setUrl(e.target.value)}
                />,
                t(
                  'connectors.linkHelp',
                  'Answers JSON records (a list, or an object with a records list), CSV or .xlsx.',
                ),
              )}
              <div className="grid grid-cols-2 gap-3">
                {field(
                  'connector-header',
                  t('connectors.header', 'Key header (optional)'),
                  <Input
                    id="connector-header"
                    value={header}
                    placeholder="Authorization"
                    maxLength={100}
                    onChange={(e) => setHeader(e.target.value)}
                  />,
                )}
                {field(
                  'connector-secret',
                  t('connectors.headerValue', 'Header value'),
                  <Input
                    id="connector-secret"
                    type="password"
                    value={secret}
                    required={header.trim() !== ''}
                    autoComplete="new-password"
                    onChange={(e) => setSecret(e.target.value)}
                  />,
                )}
              </div>
            </>
          )}
          {kind === 'airtable' && (
            <>
              {field(
                'connector-base',
                t('connectors.base', 'Base ID'),
                <Input
                  id="connector-base"
                  value={base}
                  required
                  placeholder="app…"
                  onChange={(e) => setBase(e.target.value)}
                />,
              )}
              <div className="grid grid-cols-2 gap-3">
                {field(
                  'connector-table',
                  t('connectors.table', 'Table'),
                  <Input
                    id="connector-table"
                    value={table}
                    required
                    onChange={(e) => setTable(e.target.value)}
                  />,
                )}
                {field(
                  'connector-view',
                  t('connectors.view', 'View (optional)'),
                  <Input
                    id="connector-view"
                    value={view}
                    onChange={(e) => setView(e.target.value)}
                  />,
                )}
              </div>
              {field(
                'connector-token',
                t('connectors.token', 'Personal access token'),
                <Input
                  id="connector-token"
                  type="password"
                  value={token}
                  required
                  autoComplete="new-password"
                  onChange={(e) => setToken(e.target.value)}
                />,
                t('connectors.tokenHelp', 'With the data.records:read scope, for this base.'),
              )}
            </>
          )}
          {create.error && <Alert variant="danger">{failure(create.error)}</Alert>}
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t('connectors.cancel', 'Cancel')}
          </Button>
          <Button type="submit" form="new-connector" disabled={create.isPending}>
            {t('connectors.create', 'Create connector')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export const Route = createLazyRoute('/w/$workspaceId/data')({ component: ConnectorsPage });

import {
  Alert,
  Badge,
  Button,
  Checkbox,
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
import { Copy, KeyRound, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { t } from '../i18n';
import { ApiError, type ApiKey, apiKeys, type Environment, SCOPES } from '../lib/api';
import { timeAgo } from '../lib/format';

const SCOPE_HINTS: Record<(typeof SCOPES)[number], string> = {
  read: t('keys.readTemplatesJobsAnd', 'Read templates, jobs and assets'),
  generate: t('keys.makeDocuments', 'Make documents'),
  templates: t('keys.createAndChangeTemplates', 'Create and change templates'),
  release: t('keys.publishAndDeploy', 'Publish and deploy'),
  webhooks: t('keys.manageWebhooks', 'Manage webhooks'),
  audit: t('keys.readTheAuditLog', 'Read the audit log'),
};

const failure = (error: unknown) =>
  error instanceof ApiError ? error.message : t('keys.somethingWentWrong', 'Something went wrong.');

/** The secret, shown once, with a copy button. */
function SecretShown({ secret, onDone }: { secret: string; onDone(): void }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="grid gap-3">
      <Alert variant="warning">
        {t('keys.copyTheKeyNow', 'Copy the key now. It is not shown again.')}
      </Alert>
      <div className="flex gap-2">
        <Input
          readOnly
          aria-label={t('keys.newApiKey', 'New API key')}
          value={secret}
          className="font-mono text-sm"
          onFocus={(e) => e.target.select()}
        />
        <Button
          variant="outline"
          onClick={async () => {
            await navigator.clipboard.writeText(secret);
            setCopied(true);
          }}
        >
          <Copy /> {copied ? t('keys.copied', 'Copied') : t('keys.copy', 'Copy')}
        </Button>
      </div>
      <DialogFooter>
        <Button onClick={onDone}>{t('keys.done', 'Done')}</Button>
      </DialogFooter>
    </div>
  );
}

function NewKeyDialog({ workspaceId }: { workspaceId: string }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [mode, setMode] = useState<'live' | 'test'>('test');
  const [scopes, setScopes] = useState<string[]>(['read', 'generate']);
  const [environment, setEnvironment] = useState<'' | Environment>('');
  const queryClient = useQueryClient();
  const create = useMutation({
    mutationFn: () =>
      apiKeys.create(workspaceId, {
        name,
        mode,
        scopes,
        ...(environment ? { environment } : {}),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['api-keys', workspaceId] }),
  });
  const close = (next: boolean) => {
    setOpen(next);
    if (!next) {
      create.reset();
      setName('');
    }
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    create.mutate();
  };
  return (
    <Dialog open={open} onOpenChange={close}>
      <Button onClick={() => setOpen(true)}>
        <Plus /> {t('keys.newKey', 'New key')}
      </Button>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('keys.newApiKey', 'New API key')}</DialogTitle>
          <DialogDescription>
            {t('keys.keysActForYou', 'Keys act for you, within the scopes you give them.')}
          </DialogDescription>
        </DialogHeader>
        {create.data ? (
          <SecretShown secret={create.data.key} onDone={() => close(false)} />
        ) : (
          <form className="grid gap-3" onSubmit={submit}>
            <div className="grid gap-1.5">
              <Label htmlFor="key-name">{t('keys.name', 'Name')}</Label>
              <Input
                id="key-name"
                required
                maxLength={100}
                placeholder={t('keys.billingServer', 'Billing server')}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="key-mode">{t('keys.mode', 'Mode')}</Label>
              <NativeSelect
                id="key-mode"
                value={mode}
                onChange={(e) => setMode(e.target.value as 'live' | 'test')}
              >
                <option value="test">
                  {t('keys.testFreeEveryPage', 'Test: free, every page marked TEST')}
                </option>
                <option value="live">{t('keys.liveUsesCredits', 'Live: uses credits')}</option>
              </NativeSelect>
            </div>
            <fieldset className="grid gap-1.5">
              <legend className="mb-1 text-sm font-medium">{t('keys.scopes', 'Scopes')}</legend>
              {SCOPES.map((scope) => (
                <div key={scope} className="flex items-center gap-2">
                  <Checkbox
                    id={`scope-${scope}`}
                    checked={scopes.includes(scope)}
                    onCheckedChange={(checked) =>
                      setScopes((now) =>
                        checked ? [...now, scope] : now.filter((s) => s !== scope),
                      )
                    }
                  />
                  <Label htmlFor={`scope-${scope}`} className="font-normal">
                    <span className="font-mono">{scope}</span>{' '}
                    <span className="text-fg-muted">· {SCOPE_HINTS[scope]}</span>
                  </Label>
                </div>
              ))}
            </fieldset>
            <div className="grid gap-1.5">
              <Label htmlFor="key-environment">{t('keys.environment', 'Environment')}</Label>
              <NativeSelect
                id="key-environment"
                value={environment}
                onChange={(e) => setEnvironment(e.target.value as '' | Environment)}
              >
                <option value="">{t('keys.anyCallsChoose', 'Any (calls choose)')}</option>
                <option value="staging">{t('keys.alwaysStaging', 'Always staging')}</option>
                <option value="production">
                  {t('keys.alwaysProduction', 'Always production')}
                </option>
              </NativeSelect>
            </div>
            {create.isError && <Alert variant="danger">{failure(create.error)}</Alert>}
            <DialogFooter>
              <Button type="submit" disabled={create.isPending || scopes.length === 0}>
                {t('keys.createKey', 'Create key')}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

function KeyActions({ workspaceId, apiKey }: { workspaceId: string; apiKey: ApiKey }) {
  const queryClient = useQueryClient();
  const [secret, setSecret] = useState<string | null>(null);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['api-keys', workspaceId] });
  const renew = useMutation({
    mutationFn: () => apiKeys.renew(workspaceId, apiKey.id),
    onSuccess: async (renewed) => {
      setSecret(renewed.key);
      await refresh();
    },
  });
  const revoke = useMutation({
    mutationFn: () => apiKeys.revoke(workspaceId, apiKey.id),
    onSuccess: refresh,
  });
  const [confirm, setConfirm] = useState(false);
  if (apiKey.status !== 'active') return null;
  return (
    <span className="flex justify-end gap-1">
      <Button
        variant="ghost"
        size="icon"
        aria-label={`Renew ${apiKey.name}`}
        onClick={() => renew.mutate()}
      >
        <RefreshCw />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        aria-label={`Revoke ${apiKey.name}`}
        onClick={() => setConfirm(true)}
      >
        <Trash2 />
      </Button>
      <Dialog open={secret !== null} onOpenChange={(open) => !open && setSecret(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {t('keys.renewed', 'Renewed “{name}”', { name: apiKey.name })}
            </DialogTitle>
            <DialogDescription>
              {t('keys.theOldKeyKeeps', 'The old key keeps working for 24 hours.')}
            </DialogDescription>
          </DialogHeader>
          {secret && <SecretShown secret={secret} onDone={() => setSecret(null)} />}
        </DialogContent>
      </Dialog>
      <Dialog open={confirm} onOpenChange={setConfirm}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {t('keys.revokeNamed', 'Revoke “{name}”?', { name: apiKey.name })}
            </DialogTitle>
            <DialogDescription>
              {t(
                'keys.callsWithThisKey',
                'Calls with this key fail from now on. This cannot be undone.',
              )}
            </DialogDescription>
          </DialogHeader>
          {revoke.isError && <Alert variant="danger">{failure(revoke.error)}</Alert>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirm(false)}>
              {t('keys.cancel', 'Cancel')}
            </Button>
            <Button
              variant="danger"
              disabled={revoke.isPending}
              onClick={() => revoke.mutate(undefined, { onSuccess: () => setConfirm(false) })}
            >
              {t('keys.revokeKey', 'Revoke key')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </span>
  );
}

const STATUS = { active: 'success', expired: 'warning', revoked: 'neutral' } as const;

function KeysPage() {
  const { workspaceId } = useParams({ from: '/w/$workspaceId/keys' });
  const keys = useQuery({
    queryKey: ['api-keys', workspaceId],
    queryFn: () => apiKeys.list(workspaceId),
  });
  return (
    <div className="mx-auto grid max-w-5xl gap-4 p-6">
      <div className="flex items-center">
        <h1 className="text-2xl font-semibold">{t('keys.apiKeys', 'API keys')}</h1>
        <span className="ms-auto" />
        <NewKeyDialog workspaceId={workspaceId} />
      </div>
      {keys.isError ? (
        <Alert variant="danger">{failure(keys.error)}</Alert>
      ) : keys.data && keys.data.length === 0 ? (
        <div className="grid justify-items-center gap-2 rounded-lg border border-dashed p-10 text-center text-fg-muted">
          <KeyRound aria-hidden />
          {t('keys.noKeysYetA', 'No keys yet. A test key is free to try the API with.')}
        </div>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('keys.name', 'Name')}</TableHead>
              <TableHead>{t('keys.key', 'Key')}</TableHead>
              <TableHead>{t('keys.scopes', 'Scopes')}</TableHead>
              <TableHead>{t('keys.status', 'Status')}</TableHead>
              <TableHead>{t('keys.lastUsed', 'Last used')}</TableHead>
              <TableHead>
                <span className="sr-only">{t('keys.actions', 'Actions')}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(keys.data ?? []).map((key) => (
              <TableRow key={key.id}>
                <TableCell className="font-medium">
                  {key.name}
                  {key.mode === 'test' && (
                    <Badge variant="outline" className="ms-2">
                      {t('keys.test', 'test')}
                    </Badge>
                  )}
                  {key.environment && (
                    <Badge variant="outline" className="ms-1">
                      {key.environment}
                    </Badge>
                  )}
                </TableCell>
                <TableCell className="font-mono text-sm">{key.preview}</TableCell>
                <TableCell className="text-sm">{key.scopes.join(', ')}</TableCell>
                <TableCell>
                  <Badge variant={STATUS[key.status]}>{key.status}</Badge>
                </TableCell>
                <TableCell className="text-fg-muted">
                  {key.lastUsedAt ? timeAgo(key.lastUsedAt) : t('keys.never', 'Never')}
                </TableCell>
                <TableCell>
                  <KeyActions workspaceId={workspaceId} apiKey={key} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}

export const Route = createLazyRoute('/w/$workspaceId/keys')({ component: KeysPage });

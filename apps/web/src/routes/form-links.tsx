// Public form links on the template page (build item 4.12d, adr/0163): anyone with a link fills the
// template's form at /f/<token> and gets the PDF. Live links use the workspace's credits (owners and
// admins make them); test links are free and every page is marked TEST. The link is shown once.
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
import { Copy, Link2, Plus } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { t } from '../i18n';
import { ApiError, type Environment, type PublicLink, publicLinks } from '../lib/api';
import { timeAgo } from '../lib/format';

const failure = (error: unknown) =>
  error instanceof ApiError
    ? error.message
    : t('formLinks.somethingWentWrong', 'Something went wrong.');

const STATUS: Record<PublicLink['status'], string> = {
  active: t('formLinks.active', 'Active'),
  expired: t('formLinks.expired', 'Expired'),
  used: t('formLinks.usedUp', 'Used up'),
  revoked: t('formLinks.turnedOff', 'Turned off'),
};

/** The end of the expiry day in the person's time zone, as an ISO time. */
export function endOfDay(date: string): string {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(year as number, (month as number) - 1, day, 23, 59, 59).toISOString();
}

function LinkShown({ url, onDone }: { url: string; onDone(): void }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="grid gap-3">
      <Alert variant="warning">
        {t('formLinks.copyTheLinkNow', 'Copy the link now. It is not shown again.')}
      </Alert>
      <div className="flex gap-2">
        <Input
          readOnly
          aria-label={t('formLinks.newFormLink', 'New form link')}
          value={url}
          className="font-mono text-sm"
          onFocus={(e) => e.target.select()}
        />
        <Button
          variant="outline"
          onClick={async () => {
            await navigator.clipboard.writeText(url);
            setCopied(true);
          }}
        >
          <Copy /> {copied ? t('formLinks.copied', 'Copied') : t('formLinks.copy', 'Copy')}
        </Button>
      </div>
      <DialogFooter>
        <Button onClick={onDone}>{t('formLinks.done', 'Done')}</Button>
      </DialogFooter>
    </div>
  );
}

function NewLinkDialog({ workspaceId, templateId }: { workspaceId: string; templateId: string }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [mode, setMode] = useState<'live' | 'test'>('test');
  const [environment, setEnvironment] = useState<Environment>('production');
  const [expires, setExpires] = useState('');
  const [maxUses, setMaxUses] = useState('');
  const queryClient = useQueryClient();
  const create = useMutation({
    mutationFn: () =>
      publicLinks.create(workspaceId, templateId, {
        name,
        mode,
        environment,
        ...(expires && { expiresAt: endOfDay(expires) }),
        ...(maxUses && { maxUses: Number(maxUses) }),
      }),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ['public-links', workspaceId, templateId] }),
  });
  const close = (next: boolean) => {
    setOpen(next);
    if (!next) {
      create.reset();
      setName('');
      setExpires('');
      setMaxUses('');
    }
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    create.mutate();
  };
  return (
    <Dialog open={open} onOpenChange={close}>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <Plus /> {t('formLinks.newFormLink', 'New form link')}
      </Button>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('formLinks.newFormLink', 'New form link')}</DialogTitle>
          <DialogDescription>
            {t(
              'formLinks.anyoneWithTheLink',
              'Anyone with the link can fill the form and get the PDF, without signing in.',
            )}
          </DialogDescription>
        </DialogHeader>
        {create.data ? (
          <LinkShown
            url={`${window.location.origin}${create.data.path}`}
            onDone={() => close(false)}
          />
        ) : (
          <form className="grid gap-3" onSubmit={submit}>
            <div className="grid gap-1.5">
              <Label htmlFor="link-name">{t('formLinks.name', 'Name')}</Label>
              <Input
                id="link-name"
                required
                maxLength={100}
                placeholder={t('formLinks.websiteOrderForm', 'Website order form')}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="link-mode">{t('formLinks.mode', 'Mode')}</Label>
              <NativeSelect
                id="link-mode"
                value={mode}
                onChange={(e) => setMode(e.target.value as 'live' | 'test')}
              >
                <option value="test">
                  {t('formLinks.testFreeEveryPage', 'Test: free, every page marked TEST')}
                </option>
                <option value="live">
                  {t('formLinks.liveUsesCreditsOwners', 'Live: uses credits (owners and admins)')}
                </option>
              </NativeSelect>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="link-environment">{t('formLinks.fills', 'Fills')}</Label>
              <NativeSelect
                id="link-environment"
                value={environment}
                onChange={(e) => setEnvironment(e.target.value as Environment)}
              >
                <option value="production">
                  {t('formLinks.whatProductionServes', 'What production serves')}
                </option>
                <option value="staging">
                  {t('formLinks.whatStagingServes', 'What staging serves')}
                </option>
              </NativeSelect>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label htmlFor="link-expires">
                  {t('formLinks.expiresOptional', 'Expires (optional)')}
                </Label>
                <Input
                  id="link-expires"
                  type="date"
                  value={expires}
                  onChange={(e) => setExpires(e.target.value)}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="link-uses">
                  {t('formLinks.mostPdfsOptional', 'Most PDFs (optional)')}
                </Label>
                <Input
                  id="link-uses"
                  type="number"
                  min={1}
                  max={1_000_000}
                  value={maxUses}
                  onChange={(e) => setMaxUses(e.target.value)}
                />
              </div>
            </div>
            {create.isError && <Alert variant="danger">{failure(create.error)}</Alert>}
            <DialogFooter>
              <Button type="submit" disabled={create.isPending}>
                {t('formLinks.createLink', 'Create link')}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

function TurnOff({ workspaceId, link }: { workspaceId: string; link: PublicLink }) {
  const queryClient = useQueryClient();
  const revoke = useMutation({
    mutationFn: () => publicLinks.revoke(workspaceId, link.id),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ['public-links', workspaceId, link.templateId] }),
  });
  if (link.status !== 'active') return null;
  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={revoke.isPending}
      onClick={() => revoke.mutate()}
      aria-label={t('formLinks.turnOffNamed', 'Turn off {name}', { name: link.name })}
    >
      {t('formLinks.turnOff', 'Turn off')}
    </Button>
  );
}

export function FormLinks({
  workspaceId,
  templateId,
}: {
  workspaceId: string;
  templateId: string;
}) {
  const list = useQuery({
    queryKey: ['public-links', workspaceId, templateId],
    queryFn: () => publicLinks.list(workspaceId, templateId),
  });
  const links = list.data ?? [];
  return (
    <section aria-labelledby="form-links" className="grid gap-3">
      <div className="flex items-center gap-2">
        <h2 id="form-links" className="text-lg font-semibold">
          {t('formLinks.formLinks', 'Form links')}
        </h2>
        <span className="ms-auto" />
        <NewLinkDialog workspaceId={workspaceId} templateId={templateId} />
      </div>
      {list.isError && <Alert variant="danger">{failure(list.error)}</Alert>}
      {links.length === 0 ? (
        <p className="text-fg-muted">
          <Link2 className="me-1 inline size-4" aria-hidden />
          {t(
            'formLinks.noLinksYetA',
            'No links yet. A form link lets people outside the workspace fill this template and get the PDF.',
          )}
        </p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('formLinks.name', 'Name')}</TableHead>
              <TableHead>{t('formLinks.link', 'Link')}</TableHead>
              <TableHead>{t('formLinks.mode', 'Mode')}</TableHead>
              <TableHead>{t('formLinks.pdfs', 'PDFs')}</TableHead>
              <TableHead>{t('formLinks.status', 'Status')}</TableHead>
              <TableHead>
                <span className="sr-only">{t('formLinks.actions', 'Actions')}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {links.map((link) => (
              <TableRow key={link.id}>
                <TableCell className="font-medium">
                  {link.name}
                  <span className="block text-xs font-normal text-fg-muted">
                    {t('formLinks.made', '{environment}, made {createdAt}', {
                      environment: link.environment,
                      createdAt: timeAgo(link.createdAt),
                    })}
                  </span>
                </TableCell>
                <TableCell className="font-mono text-sm">/f/{link.preview}</TableCell>
                <TableCell>
                  <Badge variant={link.mode === 'live' ? 'success' : 'outline'}>{link.mode}</Badge>
                </TableCell>
                <TableCell>
                  {link.uses}
                  {link.maxUses !== null && ` of ${link.maxUses}`}
                </TableCell>
                <TableCell>{STATUS[link.status]}</TableCell>
                <TableCell className="text-end">
                  <TurnOff workspaceId={workspaceId} link={link} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </section>
  );
}

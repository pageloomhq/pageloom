// The platform admin panel (build item 4.13a, adr/0164): support finds a workspace or a user and answers
// plan, credit, member and job questions without a database shell. Staff see no template contents,
// data, files or secrets, and every look is written to the workspace's own audit log.
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  Label,
  NativeSelect,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@pageloom/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createLazyRoute, Link } from '@tanstack/react-router';
import { ChevronLeft, Search, ShieldCheck } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { t } from '../i18n';
import {
  type AdminJob,
  type AdminUserHit,
  type AdminWorkspace,
  ApiError,
  admin,
  PLANS,
} from '../lib/api';
import { timeAgo } from '../lib/format';
import { sessionQuery } from '../lib/queries';
import { ProductAnalytics } from './admin-analytics';
import { FeedbackInbox } from './admin-feedback';
import { BetaInvites } from './admin-invites';

const failure = (error: unknown) =>
  error instanceof ApiError
    ? error.message
    : t('admin.somethingWentWrong', 'Something went wrong.');

/** What a job's error says, in one line. */
export function jobProblem(job: Pick<AdminJob, 'error'>): string {
  const error = job.error;
  if (!error) return '';
  const message = typeof error.message === 'string' ? error.message : '';
  const code = typeof error.code === 'string' ? error.code : '';
  return [code, message].filter(Boolean).join(': ') || JSON.stringify(error);
}

function PlanCard({ workspaceId, plan }: { workspaceId: string; plan: string }) {
  const queryClient = useQueryClient();
  const [next, setNext] = useState(plan);
  const save = useMutation({
    mutationFn: () => admin.setPlan(workspaceId, next),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ['admin', 'workspace', workspaceId] }),
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('admin.plan', 'Plan')}</CardTitle>
      </CardHeader>
      <CardContent className="flex items-end gap-2">
        <div className="grid gap-1.5">
          <Label htmlFor="admin-plan">{t('admin.plan', 'Plan')}</Label>
          <NativeSelect
            id="admin-plan"
            className="w-40"
            value={next}
            onChange={(e) => setNext(e.target.value)}
          >
            {PLANS.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </NativeSelect>
        </div>
        <Button
          variant="outline"
          disabled={next === plan || save.isPending}
          onClick={() => save.mutate()}
        >
          {t('admin.changePlan', 'Change plan')}
        </Button>
        {save.isError && <Alert variant="danger">{failure(save.error)}</Alert>}
      </CardContent>
    </Card>
  );
}

function CreditsCard({ workspaceId, balance }: { workspaceId: string; balance: number }) {
  const queryClient = useQueryClient();
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const grant = useMutation({
    mutationFn: () => admin.grant(workspaceId, Number(amount), note),
    onSuccess: async () => {
      setAmount('');
      setNote('');
      await queryClient.invalidateQueries({ queryKey: ['admin', 'workspace', workspaceId] });
    },
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    grant.mutate();
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          {t('admin.credits', 'Credits')}{' '}
          <span className="font-normal text-fg-muted">
            {t('admin.balance', '· balance {balance}', { balance })}
          </span>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <form className="flex flex-wrap items-end gap-2" onSubmit={submit}>
          <div className="grid gap-1.5">
            <Label htmlFor="grant-amount">{t('admin.addCredits', 'Add credits')}</Label>
            <Input
              id="grant-amount"
              type="number"
              min={1}
              max={10_000_000}
              required
              className="w-28"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </div>
          <div className="grid flex-1 gap-1.5">
            <Label htmlFor="grant-note">{t('admin.reason', 'Reason')}</Label>
            <Input
              id="grant-note"
              required
              maxLength={200}
              placeholder={t('admin.shownInTheLedger', 'Shown in the ledger')}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
          <Button type="submit" variant="outline" disabled={grant.isPending}>
            {t('admin.add', 'Add')}
          </Button>
        </form>
        {grant.isError && <Alert variant="danger">{failure(grant.error)}</Alert>}
      </CardContent>
    </Card>
  );
}

/** Read when the tab opens, so it shows this look and any change just made. */
function AuditTab({ workspaceId }: { workspaceId: string }) {
  const audit = useQuery({
    queryKey: ['admin', 'audit', workspaceId],
    queryFn: () => admin.audit(workspaceId),
    staleTime: 0,
    refetchOnMount: 'always',
  });
  return (
    <>
      {audit.isError && <Alert variant="danger">{failure(audit.error)}</Alert>}
      <ol className="grid gap-1 text-sm">
        {(audit.data?.events ?? []).map((event) => (
          <li key={event.id} className="flex gap-2">
            <span className="w-32 text-fg-muted">{timeAgo(event.createdAt)}</span>
            <span className="font-mono">{event.action}</span>
            <span className="text-fg-muted">{event.actorType}</span>
          </li>
        ))}
      </ol>
    </>
  );
}

/** Stops or restores a workspace's PDFs (adr/0189); recorded in its audit log. */
function SuspensionCard({
  workspaceId,
  suspension,
}: {
  workspaceId: string;
  suspension: AdminWorkspace['suspension'];
}) {
  const queryClient = useQueryClient();
  const [reason, setReason] = useState('');
  const change = useMutation({
    mutationFn: () =>
      suspension ? admin.unsuspend(workspaceId) : admin.suspend(workspaceId, reason.trim()),
    onSuccess: () => {
      setReason('');
      return queryClient.invalidateQueries({ queryKey: ['admin', 'workspace', workspaceId] });
    },
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('admin.suspension', 'Suspension')}</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-2">
        {suspension ? (
          <p className="text-sm">
            {t('admin.suspendedSince', 'Suspended {when}: {reason}', {
              when: timeAgo(suspension.suspendedAt),
              reason: suspension.reason,
            })}
          </p>
        ) : (
          <Input
            aria-label={t('admin.suspensionReason', 'Reason for suspending')}
            placeholder={t('admin.suspensionReason', 'Reason for suspending')}
            value={reason}
            maxLength={500}
            onChange={(e) => setReason(e.target.value)}
          />
        )}
        <Button
          variant={suspension ? 'outline' : 'danger'}
          className="justify-self-start"
          disabled={change.isPending || (!suspension && !reason.trim())}
          onClick={() => change.mutate()}
        >
          {suspension
            ? t('admin.liftSuspension', 'Lift suspension')
            : t('admin.suspend', 'Suspend: stop all PDFs')}
        </Button>
        {change.isError && <Alert variant="danger">{failure(change.error)}</Alert>}
      </CardContent>
    </Card>
  );
}

/** Reports from the public about form links (adr/0189). */
function Reports({ onOpen }: { onOpen(workspaceId: string): void }) {
  const queryClient = useQueryClient();
  const reports = useQuery({
    queryKey: ['admin', 'reports'],
    queryFn: () => admin.reports('open'),
  });
  const decide = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'dismissed' | 'actioned' }) =>
      admin.decideReport(id, status, ''),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['admin', 'reports'] }),
  });
  const list = reports.data ?? [];
  return (
    <section aria-labelledby="reports" className="grid gap-2">
      <h2 id="reports" className="text-lg font-semibold">
        {t('admin.openReports', 'Open reports')}
      </h2>
      {reports.isSuccess && list.length === 0 && (
        <p className="text-sm text-fg-muted">{t('admin.noReports', 'No open reports.')}</p>
      )}
      {list.length > 0 && (
        <Table data-testid="abuse-reports">
          <TableHeader>
            <TableRow>
              <TableHead>{t('admin.reported', 'Reported')}</TableHead>
              <TableHead>{t('admin.workspace', 'Workspace')}</TableHead>
              <TableHead>{t('admin.reason', 'Reason')}</TableHead>
              <TableHead>{t('admin.details', 'Details')}</TableHead>
              <TableHead>
                <span className="sr-only">{t('admin.actions', 'Actions')}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.map((r) => (
              <TableRow key={r.id}>
                <TableCell>{timeAgo(r.createdAt)}</TableCell>
                <TableCell>
                  <Button
                    variant="link"
                    className="h-auto p-0"
                    onClick={() => onOpen(r.workspaceId)}
                  >
                    {r.workspaceName}
                  </Button>
                </TableCell>
                <TableCell>{r.reason}</TableCell>
                <TableCell className="max-w-xs break-words">{r.details}</TableCell>
                <TableCell>
                  <span className="flex justify-end gap-1">
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={decide.isPending}
                      onClick={() => decide.mutate({ id: r.id, status: 'dismissed' })}
                    >
                      {t('admin.dismiss', 'Dismiss')}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={decide.isPending}
                      onClick={() => decide.mutate({ id: r.id, status: 'actioned' })}
                    >
                      {t('admin.markActioned', 'Mark actioned')}
                    </Button>
                  </span>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {(reports.isError || decide.isError) && (
        <Alert variant="danger">{failure(reports.error ?? decide.error)}</Alert>
      )}
    </section>
  );
}

function WorkspaceDetail({ workspaceId, onBack }: { workspaceId: string; onBack(): void }) {
  const detail = useQuery({
    queryKey: ['admin', 'workspace', workspaceId],
    queryFn: () => admin.workspace(workspaceId),
  });
  const [job, setJob] = useState<AdminJob | null>(null);
  const back = (
    <Button variant="ghost" size="sm" className="justify-self-start" onClick={onBack}>
      <ChevronLeft className="rtl:-scale-x-100" /> {t('admin.search', 'Search')}
    </Button>
  );
  if (detail.isError) {
    return (
      <div className="grid gap-3">
        {back}
        <Alert variant="danger">{failure(detail.error)}</Alert>
      </div>
    );
  }
  const w = detail.data;
  if (!w) return <p className="text-fg-muted">{t('admin.loading', 'Loading…')}</p>;
  return (
    <div className="grid gap-4">
      {back}
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-xl font-semibold">{w.name}</h2>
        <Badge variant="outline">{w.plan}</Badge>
        {w.suspension && <Badge variant="danger">{t('admin.suspended', 'Suspended')}</Badge>}
        {w.requireTwoFactor && <Badge>{t('admin.twoFactorRequired', 'Two-factor required')}</Badge>}
        <span className="font-mono text-xs text-fg-muted">{w.id}</span>
      </div>
      <p className="text-sm text-fg-muted">
        {t(
          'admin.madeTemplatesMembersThis',
          "Made {createdAt} · {templates} templates · {count} members. This look is recorded in the workspace's audit log.",
          { createdAt: timeAgo(w.createdAt), templates: w.templates, count: w.members.length },
        )}
      </p>
      <div className="grid gap-3 md:grid-cols-2">
        <PlanCard key={w.plan} workspaceId={w.id} plan={w.plan} />
        <CreditsCard workspaceId={w.id} balance={w.credits.balance} />
        <SuspensionCard workspaceId={w.id} suspension={w.suspension} />
      </div>
      <Tabs defaultValue="members">
        <TabsList>
          <TabsTrigger value="members">{t('admin.members', 'Members')}</TabsTrigger>
          <TabsTrigger value="jobs">{t('admin.jobs', 'Jobs')}</TabsTrigger>
          <TabsTrigger value="usage">{t('admin.usage', 'Usage')}</TabsTrigger>
          <TabsTrigger value="webhooks">{t('admin.webhooks', 'Webhooks')}</TabsTrigger>
          <TabsTrigger value="audit">{t('admin.auditLog', 'Audit log')}</TabsTrigger>
        </TabsList>
        <TabsContent value="members">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('admin.name', 'Name')}</TableHead>
                <TableHead>{t('admin.email', 'Email')}</TableHead>
                <TableHead>{t('admin.role', 'Role')}</TableHead>
                <TableHead>{t('admin.twoFactor', 'Two-factor')}</TableHead>
                <TableHead>{t('admin.joined', 'Joined')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {w.members.map((m) => (
                <TableRow key={m.userId}>
                  <TableCell>
                    {m.name}{' '}
                    {m.banned && <Badge variant="danger">{t('admin.banned', 'Banned')}</Badge>}
                  </TableCell>
                  <TableCell>{m.email}</TableCell>
                  <TableCell>{m.role}</TableCell>
                  <TableCell>
                    {m.twoFactorEnabled ? t('admin.on', 'On') : t('admin.off', 'Off')}
                  </TableCell>
                  <TableCell>{timeAgo(m.joinedAt)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TabsContent>
        <TabsContent value="jobs" className="grid gap-3">
          {w.jobs.length === 0 ? (
            <p className="text-fg-muted">{t('admin.noJobs', 'No jobs.')}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('admin.job', 'Job')}</TableHead>
                  <TableHead>{t('admin.status', 'Status')}</TableHead>
                  <TableHead>{t('admin.records', 'Records')}</TableHead>
                  <TableHead>{t('admin.started', 'Started')}</TableHead>
                  <TableHead>{t('admin.problem', 'Problem')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {w.jobs.map((j) => (
                  <TableRow key={j.id}>
                    <TableCell>
                      <Button
                        variant="link"
                        className="h-auto p-0 font-mono"
                        onClick={() => setJob(j)}
                      >
                        {j.id.slice(-8)}
                      </Button>
                    </TableCell>
                    <TableCell>
                      <Badge variant={j.status === 'failed' ? 'danger' : 'outline'}>
                        {j.status}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      {t('admin.of', '{done} of {records}', { done: j.done, records: j.records })}
                    </TableCell>
                    <TableCell>{timeAgo(j.createdAt)}</TableCell>
                    <TableCell className="max-w-80 truncate">{jobProblem(j)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          {job && (
            <Card aria-label={`Job ${job.id}`}>
              <CardHeader>
                <CardTitle className="font-mono text-sm">{job.id}</CardTitle>
              </CardHeader>
              <CardContent>
                <pre className="overflow-auto rounded-md bg-surface-muted p-3 text-xs">
                  {JSON.stringify(job, null, 2)}
                </pre>
              </CardContent>
            </Card>
          )}
        </TabsContent>
        <TabsContent value="usage">
          {w.usage.length === 0 ? (
            <p className="text-fg-muted">
              {t('admin.nothingGeneratedYet', 'Nothing generated yet.')}
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('admin.when', 'When')}</TableHead>
                  <TableHead>{t('admin.pages', 'Pages')}</TableHead>
                  <TableHead>{t('admin.credits', 'Credits')}</TableHead>
                  <TableHead>{t('admin.test', 'Test')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {w.usage.map((u) => (
                  <TableRow key={u.source}>
                    <TableCell>{timeAgo(u.createdAt)}</TableCell>
                    <TableCell>{u.pages}</TableCell>
                    <TableCell>{u.credits}</TableCell>
                    <TableCell>{u.test ? t('admin.yes', 'Yes') : t('admin.no', 'No')}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </TabsContent>
        <TabsContent value="webhooks">
          {w.webhooks.length === 0 ? (
            <p className="text-fg-muted">
              {t('admin.noWebhookEndpoints', 'No webhook endpoints.')}
            </p>
          ) : (
            <ul className="grid gap-1 text-sm">
              {w.webhooks.map((hook) => (
                <li key={hook.id} className="flex gap-2">
                  <Badge variant={hook.status === 'paused' ? 'danger' : 'success'}>
                    {hook.status}
                  </Badge>
                  <span className="font-mono">{hook.url}</span>
                  {hook.pausedReason && <span className="text-fg-muted">{hook.pausedReason}</span>}
                </li>
              ))}
            </ul>
          )}
        </TabsContent>
        <TabsContent value="audit">
          <AuditTab workspaceId={w.id} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function UserRow({ user, q }: { user: AdminUserHit; q: string }) {
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['admin', 'users', q] });
  const ban = useMutation({
    mutationFn: () => admin.ban(user.id, 'Banned by support'),
    onSuccess: refresh,
  });
  const unban = useMutation({ mutationFn: () => admin.unban(user.id), onSuccess: refresh });
  return (
    <TableRow>
      <TableCell>
        {user.name}
        {user.role === 'admin' && <Badge className="ms-1">{t('admin.staff', 'staff')}</Badge>}
      </TableCell>
      <TableCell>{user.email}</TableCell>
      <TableCell>{user.workspaces.map((w) => `${w.name} (${w.role})`).join(', ')}</TableCell>
      <TableCell>{user.twoFactorEnabled ? t('admin.on', 'On') : t('admin.off', 'Off')}</TableCell>
      <TableCell className="text-end">
        {user.banned ? (
          <Button
            variant="outline"
            size="sm"
            disabled={unban.isPending}
            onClick={() => unban.mutate()}
            aria-label={`Unban ${user.email}`}
          >
            {t('admin.unban', 'Unban')}
          </Button>
        ) : (
          <Button
            variant="ghost"
            size="sm"
            disabled={ban.isPending || user.role === 'admin'}
            onClick={() => ban.mutate()}
            aria-label={`Ban ${user.email}`}
          >
            {t('admin.ban', 'Ban')}
          </Button>
        )}
      </TableCell>
    </TableRow>
  );
}

function AdminPage() {
  const session = useQuery(sessionQuery);
  const [typed, setTyped] = useState('');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const isAdmin = session.data?.user.role === 'admin';
  const found = useQuery({
    queryKey: ['admin', 'workspaces', q],
    queryFn: () => admin.workspaces(q),
    enabled: isAdmin && q.length > 0,
  });
  const people = useQuery({
    queryKey: ['admin', 'users', q],
    queryFn: () => admin.users(q),
    enabled: isAdmin && q.length > 0,
  });
  if (session.isPending)
    return <p className="p-6 text-fg-muted">{t('admin.loading', 'Loading…')}</p>;
  if (!isAdmin) {
    return (
      <main className="grid min-h-dvh place-items-center p-6">
        <p>
          {t('admin.pageNotFound', 'Page not found.')}{' '}
          <Link to="/">{t('admin.goToYourWorkspace', 'Go to your workspace')}</Link>
        </p>
      </main>
    );
  }
  return (
    <main className="mx-auto grid max-w-6xl gap-5 p-6">
      <div className="flex items-center gap-2">
        <ShieldCheck className="size-5" aria-hidden />
        <h1 className="text-2xl font-semibold">{t('admin.pageloomAdmin', 'Pageloom admin')}</h1>
        <span className="ms-auto" />
        <Link to="/" className="text-sm text-fg-muted hover:text-fg">
          {t('admin.backToTheStudio', 'Back to the studio')}
        </Link>
      </div>
      {open ? (
        <WorkspaceDetail workspaceId={open} onBack={() => setOpen(null)} />
      ) : (
        <>
          <form
            aria-label={t('admin.findAWorkspaceOr', 'Find a workspace or person')}
            className="flex gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              setQ(typed.trim());
            }}
          >
            <Label htmlFor="admin-q" className="sr-only">
              {t('admin.workspaceEmailOrId', 'Workspace, email or ID')}
            </Label>
            <Input
              id="admin-q"
              placeholder={t('admin.workspaceEmailOrId', 'Workspace, email or ID')}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
            />
            <Button type="submit">
              <Search /> {t('admin.find', 'Find')}
            </Button>
          </form>
          {(found.isError || people.isError) && (
            <Alert variant="danger">{failure(found.error ?? people.error)}</Alert>
          )}
          {!q && <BetaInvites />}
          {!q && <FeedbackInbox onOpen={setOpen} />}
          {!q && <Reports onOpen={setOpen} />}
          {!q && <ProductAnalytics />}
          {q && (
            <section aria-labelledby="hits-workspaces" className="grid gap-2">
              <h2 id="hits-workspaces" className="text-lg font-semibold">
                {t('admin.workspaces', 'Workspaces')}
              </h2>
              {(found.data ?? []).length === 0 ? (
                <p className="text-fg-muted">
                  {found.isPending
                    ? t('admin.searching', 'Searching…')
                    : t('admin.noneFound', 'None found.')}
                </p>
              ) : (
                <ul className="grid gap-1">
                  {(found.data ?? []).map((hit) => (
                    <li key={hit.id}>
                      <Button variant="link" className="h-auto p-0" onClick={() => setOpen(hit.id)}>
                        {hit.name}
                      </Button>{' '}
                      <span className="text-sm text-fg-muted">
                        {t('admin.membersMade', '{members} members · made {createdAt}', {
                          members: hit.members,
                          createdAt: timeAgo(hit.createdAt),
                        })}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
          {q && (
            <section aria-labelledby="hits-users" className="grid gap-2">
              <h2 id="hits-users" className="text-lg font-semibold">
                {t('admin.people', 'People')}
              </h2>
              {(people.data ?? []).length === 0 ? (
                <p className="text-fg-muted">
                  {people.isPending
                    ? t('admin.searching', 'Searching…')
                    : t('admin.noneFound', 'None found.')}
                </p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t('admin.name', 'Name')}</TableHead>
                      <TableHead>{t('admin.email', 'Email')}</TableHead>
                      <TableHead>{t('admin.workspaces', 'Workspaces')}</TableHead>
                      <TableHead>{t('admin.twoFactor', 'Two-factor')}</TableHead>
                      <TableHead>
                        <span className="sr-only">{t('admin.actions', 'Actions')}</span>
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(people.data ?? []).map((user) => (
                      <UserRow key={user.id} user={user} q={q} />
                    ))}
                  </TableBody>
                </Table>
              )}
            </section>
          )}
        </>
      )}
    </main>
  );
}

export const Route = createLazyRoute('/admin')({ component: AdminPage });

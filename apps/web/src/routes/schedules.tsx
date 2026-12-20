// Scheduled generation (build item 5.2, adr/0168): bulk jobs on a schedule, from a data link or
// records kept with the schedule. Each run is a job: its file is offered by the job, and a run
// that cannot start shows why here.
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
import { CalendarClock, Play, Plus, Trash2 } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { SendTo } from '../delivery/send-to';
import { ApiError, jobs, type ScheduleInfo, schedules, templates } from '../lib/api';
import { dateTime } from '../lib/format';

const failure = (error: unknown) =>
  error instanceof ApiError ? error.message : 'Something went wrong.';

/** Common choices; anything else is a cron expression. */
const PRESETS = [
  { label: 'Every day at 08:00', cron: '0 8 * * *' },
  { label: 'Every weekday at 08:00', cron: '0 8 * * 1-5' },
  { label: 'Every Monday at 08:00', cron: '0 8 * * 1' },
  { label: 'The first of each month at 08:00', cron: '0 8 1 * *' },
  { label: 'Every hour', cron: '0 * * * *' },
] as const;

const localZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

function SchedulesPage() {
  const { workspaceId } = useParams({ from: '/w/$workspaceId/schedules' });
  const queryClient = useQueryClient();
  const list = useQuery({
    queryKey: ['schedules', workspaceId],
    queryFn: () => schedules.list(workspaceId),
  });
  const names = useQuery({
    queryKey: ['templates', workspaceId, 'list', {}],
    queryFn: () => templates.list(workspaceId),
  });
  const [creating, setCreating] = useState(false);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['schedules', workspaceId] });
  const nameOf = (id: string) => names.data?.find((t) => t.id === id)?.name ?? id;
  return (
    <div className="mx-auto grid max-w-5xl gap-4 p-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">Schedules</h1>
        <span className="ml-auto" />
        <Button onClick={() => setCreating(true)}>
          <Plus aria-hidden /> New schedule
        </Button>
      </div>
      <p className="text-sm text-fg-muted">
        A schedule generates a template's documents as a bulk job, at most once an hour. Each run is
        charged like a job.
      </p>
      {list.isError && <Alert variant="danger">{failure(list.error)}</Alert>}
      {list.data?.length === 0 && (
        <Alert>
          <CalendarClock aria-hidden className="mr-2 inline size-4" />
          No schedules yet.
        </Alert>
      )}
      {list.data && list.data.length > 0 && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>When</TableHead>
              <TableHead>Next run</TableHead>
              <TableHead>Last run</TableHead>
              <TableHead>On</TableHead>
              <TableHead>
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.data.map((s) => (
              <Row
                key={s.id}
                workspaceId={workspaceId}
                schedule={s}
                template={nameOf(s.templateId)}
                onChange={refresh}
              />
            ))}
          </TableBody>
        </Table>
      )}
      {creating && (
        <NewScheduleDialog
          workspaceId={workspaceId}
          templates={(names.data ?? []).map((t) => ({ id: t.id, name: t.name }))}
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
  schedule,
  template,
  onChange,
}: {
  workspaceId: string;
  schedule: ScheduleInfo;
  template: string;
  onChange: () => void;
}) {
  const preset = PRESETS.find((p) => p.cron === schedule.cron);
  const toggle = useMutation({
    mutationFn: (enabled: boolean) => schedules.update(workspaceId, schedule.id, { enabled }),
    onSuccess: onChange,
  });
  const run = useMutation({
    mutationFn: () => schedules.run(workspaceId, schedule.id),
    onSuccess: onChange,
  });
  const remove = useMutation({
    mutationFn: () => schedules.remove(workspaceId, schedule.id),
    onSuccess: onChange,
  });
  const job = useQuery({
    queryKey: ['job', workspaceId, schedule.lastJobId],
    queryFn: () => jobs.get(workspaceId, schedule.lastJobId as string),
    enabled: schedule.lastJobId !== null,
    refetchInterval: (query) =>
      query.state.data && ['succeeded', 'failed'].includes(query.state.data.status) ? false : 2_000,
  });
  const error = toggle.error ?? run.error ?? remove.error;
  return (
    <TableRow>
      <TableCell>
        <div className="font-medium">{schedule.name}</div>
        <div className="text-sm text-fg-muted">
          {template} ·{' '}
          {schedule.source === 'url' ? 'data link' : `${schedule.records ?? 0} kept records`}
          {schedule.deliverTo.length > 0 &&
            ` · sent to ${schedule.deliverTo.length} ${schedule.deliverTo.length === 1 ? 'target' : 'targets'}`}
        </div>
        {error && <div className="text-sm text-danger">{failure(error)}</div>}
      </TableCell>
      <TableCell>
        {preset?.label ?? <code>{schedule.cron}</code>}
        <div className="text-sm text-fg-muted">{schedule.timeZone}</div>
      </TableCell>
      <TableCell>{schedule.nextRunAt ? dateTime(schedule.nextRunAt) : '—'}</TableCell>
      <TableCell>
        {schedule.lastRunAt ? dateTime(schedule.lastRunAt) : 'Not yet'}
        {schedule.lastError ? (
          <div>
            <Badge variant="danger" title={schedule.lastError.message}>
              Did not run
            </Badge>{' '}
            <span className="text-sm">{schedule.lastError.message}</span>
          </div>
        ) : job.data ? (
          <div className="flex items-center gap-2">
            <Badge
              variant={
                job.data.status === 'succeeded'
                  ? 'success'
                  : job.data.status === 'failed'
                    ? 'danger'
                    : 'neutral'
              }
            >
              {job.data.status}
            </Badge>
            {job.data.url && (
              <a
                className="text-sm text-primary underline"
                href={job.data.url}
                download={job.data.fileName}
              >
                Download
              </a>
            )}
          </div>
        ) : null}
      </TableCell>
      <TableCell>
        <Switch
          checked={schedule.enabled}
          onCheckedChange={(on) => toggle.mutate(on)}
          aria-label={`${schedule.name} on`}
        />
      </TableCell>
      <TableCell className="whitespace-nowrap text-right">
        <Button variant="ghost" size="sm" onClick={() => run.mutate()} disabled={run.isPending}>
          <Play aria-hidden /> Run now
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label={`Delete ${schedule.name}`}
          onClick={() => remove.mutate()}
          disabled={remove.isPending}
        >
          <Trash2 aria-hidden />
        </Button>
      </TableCell>
    </TableRow>
  );
}

function NewScheduleDialog({
  workspaceId,
  templates: list,
  onClose,
  onCreated,
}: {
  workspaceId: string;
  templates: { id: string; name: string }[];
  onClose: () => void;
  onCreated: () => void;
}) {
  const [name, setName] = useState('');
  const [templateId, setTemplateId] = useState(list[0]?.id ?? '');
  const [when, setWhen] = useState<string>(PRESETS[0].cron);
  const [custom, setCustom] = useState('0 8 * * *');
  const [timeZone, setTimeZone] = useState(localZone);
  const [source, setSource] = useState<'url' | 'records'>('url');
  const [url, setUrl] = useState('');
  const [records, setRecords] = useState('[\n  {}\n]');
  const [groupBy, setGroupBy] = useState('');
  const [output, setOutput] = useState<'zip' | 'merged'>('zip');
  const [deliverTo, setDeliverTo] = useState<string[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const create = useMutation({
    mutationFn: () => {
      let parsed: unknown[] | undefined;
      if (source === 'records') {
        const value = JSON.parse(records) as unknown;
        if (!Array.isArray(value)) throw new Error('The records must be a JSON list.');
        parsed = value;
      }
      return schedules.create(workspaceId, {
        name,
        templateId,
        cron: when === 'custom' ? custom : when,
        timeZone,
        output,
        ...(source === 'url' ? { url } : { records: parsed as unknown[] }),
        ...(source === 'url' && groupBy !== '' ? { groupBy: Number(groupBy) - 1 } : {}),
        ...(deliverTo.length > 0 && { deliverTo }),
      });
    },
    onSuccess: onCreated,
    onError: (error) =>
      setProblem(
        error instanceof SyntaxError
          ? 'The records are not valid JSON.'
          : error instanceof ApiError
            ? error.message
            : (error as Error).message,
      ),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setProblem(null);
    create.mutate();
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New schedule</DialogTitle>
          <DialogDescription>
            Generates from the template's production version at each run.
          </DialogDescription>
        </DialogHeader>
        <form id="new-schedule" onSubmit={submit} className="grid gap-3">
          <div className="grid gap-1">
            <Label htmlFor="schedule-name">Name</Label>
            <Input
              id="schedule-name"
              value={name}
              required
              maxLength={200}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="schedule-template">Template</Label>
            <NativeSelect
              id="schedule-template"
              value={templateId}
              onChange={(e) => setTemplateId(e.target.value)}
            >
              {list.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="grid gap-1">
            <Label htmlFor="schedule-when">When</Label>
            <NativeSelect id="schedule-when" value={when} onChange={(e) => setWhen(e.target.value)}>
              {PRESETS.map((p) => (
                <option key={p.cron} value={p.cron}>
                  {p.label}
                </option>
              ))}
              <option value="custom">Cron expression…</option>
            </NativeSelect>
          </div>
          {when === 'custom' && (
            <div className="grid gap-1">
              <Label htmlFor="schedule-cron">Cron expression</Label>
              <Input
                id="schedule-cron"
                value={custom}
                onChange={(e) => setCustom(e.target.value)}
              />
              <p className="text-sm text-fg-muted">
                Minute hour day month weekday, such as 30 6 * * 1-5.
              </p>
            </div>
          )}
          <div className="grid gap-1">
            <Label htmlFor="schedule-zone">Time zone</Label>
            <Input
              id="schedule-zone"
              value={timeZone}
              onChange={(e) => setTimeZone(e.target.value)}
            />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="schedule-source">Data</Label>
            <NativeSelect
              id="schedule-source"
              value={source}
              onChange={(e) => setSource(e.target.value as 'url' | 'records')}
            >
              <option value="url">A link, fetched at each run (JSON, CSV or .xlsx)</option>
              <option value="records">Records kept with the schedule (JSON)</option>
            </NativeSelect>
          </div>
          {source === 'url' ? (
            <>
              <div className="grid gap-1">
                <Label htmlFor="schedule-url">Data link</Label>
                <Input
                  id="schedule-url"
                  type="url"
                  required
                  value={url}
                  placeholder="https://"
                  onChange={(e) => setUrl(e.target.value)}
                />
              </div>
              <div className="grid gap-1">
                <Label htmlFor="schedule-group">
                  For a spreadsheet: one document per value of column
                </Label>
                <Input
                  id="schedule-group"
                  inputMode="numeric"
                  value={groupBy}
                  placeholder="Each row"
                  onChange={(e) =>
                    setGroupBy([...e.target.value].filter((c) => c >= '0' && c <= '9').join(''))
                  }
                />
              </div>
            </>
          ) : (
            <div className="grid gap-1">
              <Label htmlFor="schedule-records">Records</Label>
              <textarea
                id="schedule-records"
                className="min-h-28 rounded-md border bg-surface p-2 font-mono text-sm"
                value={records}
                onChange={(e) => setRecords(e.target.value)}
              />
            </div>
          )}
          <div className="grid gap-1">
            <Label htmlFor="schedule-output">Output</Label>
            <NativeSelect
              id="schedule-output"
              value={output}
              onChange={(e) => setOutput(e.target.value as 'zip' | 'merged')}
            >
              <option value="zip">A zip, one PDF per document</option>
              <option value="merged">One PDF with every document</option>
            </NativeSelect>
          </div>
          <SendTo workspaceId={workspaceId} value={deliverTo} onChange={setDeliverTo} />
          {problem && <Alert variant="danger">{problem}</Alert>}
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="new-schedule" disabled={create.isPending || !templateId}>
            Create schedule
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export const Route = createLazyRoute('/w/$workspaceId/schedules')({ component: SchedulesPage });

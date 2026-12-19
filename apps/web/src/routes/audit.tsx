import {
  Alert,
  Badge,
  Button,
  Input,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@pageloom/ui';
import { useInfiniteQuery, useMutation } from '@tanstack/react-query';
import { createLazyRoute, useParams } from '@tanstack/react-router';
import { Download, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { audit } from '../lib/api';
import { dateTime, timeAgo } from '../lib/format';

/** `{ name: { before, after } }` as "name: Invoice → Quote". */
function changesText(changes: Record<string, unknown> | null): string {
  if (!changes) return '';
  return Object.entries(changes)
    .map(([field, value]) => {
      const { before, after } = (value ?? {}) as { before?: unknown; after?: unknown };
      const show = (v: unknown) =>
        v === undefined ? '' : typeof v === 'string' ? v : JSON.stringify(v);
      return before === undefined
        ? `${field}: ${show(after)}`
        : `${field}: ${show(before)} → ${show(after)}`;
    })
    .join('; ');
}

function AuditPage() {
  const { workspaceId } = useParams({ from: '/w/$workspaceId/audit' });
  const [action, setAction] = useState('');
  const events = useInfiniteQuery({
    queryKey: ['audit', workspaceId, action],
    queryFn: ({ pageParam }) =>
      audit.list(workspaceId, { action: action || undefined, before: pageParam ?? undefined }),
    initialPageParam: null as number | null,
    getNextPageParam: (page) => page.next,
  });
  const verify = useMutation({ mutationFn: () => audit.verify(workspaceId) });
  const rows = events.data?.pages.flatMap((page) => page.events) ?? [];

  return (
    <div className="mx-auto grid max-w-6xl gap-4 p-6">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-2xl font-semibold">Audit log</h1>
        <span className="ml-auto" />
        <Input
          aria-label="Filter by action"
          placeholder="Action, such as template.published"
          className="w-72"
          value={action}
          onChange={(event) => setAction(event.target.value.trim())}
        />
        <Button variant="outline" onClick={() => verify.mutate()} disabled={verify.isPending}>
          <ShieldCheck /> Check the chain
        </Button>
        <Button variant="outline" asChild>
          <a href={audit.exportUrl(workspaceId)} download="audit-events.ndjson">
            <Download /> Export
          </a>
        </Button>
      </div>
      {verify.data &&
        (verify.data.ok ? (
          <Alert variant="success">
            All {verify.data.events} events are intact: each one chains to the one before.
          </Alert>
        ) : (
          <Alert variant="danger">
            The chain breaks at event {verify.data.brokenAt}: it was changed or removed.
          </Alert>
        ))}
      {verify.isError && <Alert variant="danger">{(verify.error as Error).message}</Alert>}
      {events.isError ? (
        <Alert variant="danger">{(events.error as Error).message}</Alert>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>When</TableHead>
              <TableHead>Action</TableHead>
              <TableHead>By</TableHead>
              <TableHead>Target</TableHead>
              <TableHead>Changes</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((event) => (
              <TableRow key={event.id}>
                <TableCell className="whitespace-nowrap" title={dateTime(event.createdAt)}>
                  {timeAgo(event.createdAt)}
                </TableCell>
                <TableCell className="font-mono text-sm">{event.action}</TableCell>
                <TableCell>
                  <Badge variant="outline">{event.actorType}</Badge>
                </TableCell>
                <TableCell className="text-sm">{event.targetType}</TableCell>
                <TableCell
                  className="max-w-md truncate text-sm text-fg-muted"
                  title={changesText(event.changes)}
                >
                  {changesText(event.changes)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {events.hasNextPage && (
        <Button
          variant="outline"
          className="justify-self-center"
          onClick={() => events.fetchNextPage()}
          disabled={events.isFetchingNextPage}
        >
          Show older events
        </Button>
      )}
    </div>
  );
}

export const Route = createLazyRoute('/w/$workspaceId/audit')({ component: AuditPage });

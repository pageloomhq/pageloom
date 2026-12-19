import {
  Alert,
  Badge,
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@pageloom/ui';
import { useQuery } from '@tanstack/react-query';
import { createLazyRoute, useParams } from '@tanstack/react-router';
import { credits } from '../lib/api';
import { dateTime, number, timeAgo } from '../lib/format';

const KIND = { grant: 'success', refund: 'outline', debit: 'neutral', adjust: 'warning' } as const;

function UsagePage() {
  const { workspaceId } = useParams({ from: '/w/$workspaceId/usage' });
  const data = useQuery({
    queryKey: ['credits', workspaceId],
    queryFn: () => credits.get(workspaceId),
  });
  if (data.isError) {
    return (
      <div className="p-6">
        <Alert variant="danger">
          The usage could not be loaded: {(data.error as Error).message}
        </Alert>
      </div>
    );
  }
  const used = (data.data?.entries ?? [])
    .filter((e) => e.kind === 'debit')
    .reduce((sum, e) => sum - e.amount, 0);
  return (
    <div className="mx-auto grid max-w-5xl gap-4 p-6">
      <h1 className="text-2xl font-semibold">Usage</h1>
      <div className="grid gap-3 md:grid-cols-3">
        <Card>
          <CardHeader>
            <CardDescription>Credits left</CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {data.data ? number(data.data.balance) : '…'}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Plan</CardDescription>
            <CardTitle className="text-2xl capitalize">{data.data?.plan ?? '…'}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Used in the entries below</CardDescription>
            <CardTitle className="text-2xl tabular-nums">{number(used)}</CardTitle>
          </CardHeader>
        </Card>
      </div>
      <p className="text-sm text-fg-muted">
        One credit is one page. Test keys are free. Buying credits arrives with payments; until then
        credits are granted by an admin.
      </p>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>When</TableHead>
            <TableHead>Kind</TableHead>
            <TableHead className="text-right">Credits</TableHead>
            <TableHead>Note</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {(data.data?.entries ?? []).map((entry) => (
            <TableRow key={entry.id}>
              <TableCell title={dateTime(entry.createdAt)}>{timeAgo(entry.createdAt)}</TableCell>
              <TableCell>
                <Badge variant={KIND[entry.kind]}>{entry.kind}</Badge>
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {entry.amount > 0 ? '+' : ''}
                {number(entry.amount)}
              </TableCell>
              <TableCell className="text-fg-muted">{entry.note ?? entry.source}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

export const Route = createLazyRoute('/w/$workspaceId/usage')({ component: UsagePage });

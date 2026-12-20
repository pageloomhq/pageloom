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
import { t } from '../i18n';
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
          {t('usage.loadFailed', 'The usage could not be loaded: {message}', {
            message: (data.error as Error).message,
          })}
        </Alert>
      </div>
    );
  }
  const used = (data.data?.entries ?? [])
    .filter((e) => e.kind === 'debit')
    .reduce((sum, e) => sum - e.amount, 0);
  return (
    <div className="mx-auto grid max-w-5xl gap-4 p-6">
      <h1 className="text-2xl font-semibold">{t('usage.usage', 'Usage')}</h1>
      <div className="grid gap-3 md:grid-cols-3">
        <Card>
          <CardHeader>
            <CardDescription>{t('usage.creditsLeft', 'Credits left')}</CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {data.data ? number(data.data.balance) : '…'}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>{t('usage.plan', 'Plan')}</CardDescription>
            <CardTitle className="text-2xl capitalize">{data.data?.plan ?? '…'}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>
              {t('usage.usedInTheEntries', 'Used in the entries below')}
            </CardDescription>
            <CardTitle className="text-2xl tabular-nums">{number(used)}</CardTitle>
          </CardHeader>
        </Card>
      </div>
      <p className="text-sm text-fg-muted">
        {t(
          'usage.oneCreditIsOne',
          'One credit is one page. Test keys are free. Plans and credit packs are on the Billing page.',
        )}
      </p>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t('usage.when', 'When')}</TableHead>
            <TableHead>{t('usage.kind', 'Kind')}</TableHead>
            <TableHead className="text-end">{t('usage.credits', 'Credits')}</TableHead>
            <TableHead>{t('usage.note', 'Note')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {(data.data?.entries ?? []).map((entry) => (
            <TableRow key={entry.id}>
              <TableCell title={dateTime(entry.createdAt)}>{timeAgo(entry.createdAt)}</TableCell>
              <TableCell>
                <Badge variant={KIND[entry.kind]}>{entry.kind}</Badge>
              </TableCell>
              <TableCell className="text-end tabular-nums">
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

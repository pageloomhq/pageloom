// The document archive (build item 5.10c, adr/0187): owners and admins choose how long generated PDFs
// are kept, find them by reference, download them (each download is audited) and delete them.
import {
  Alert,
  Button,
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
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createLazyRoute, useParams } from '@tanstack/react-router';
import { Download, Trash2 } from 'lucide-react';
import { useId, useState } from 'react';
import { t } from '../i18n';
import { ApiError, archive } from '../lib/api';
import { dateTime, timeAgo } from '../lib/format';

/** Retention choices in days; 2,557 is seven years. */
const CHOICES = [30, 90, 365, 1095, 2557, 3650];

function retentionText(days: number): string {
  if (days % 365 === 0 || days === 2557) {
    const years = Math.round(days / 365);
    return t('archive.years', '{count, plural, one {# year} other {# years}}', { count: years });
  }
  return t('archive.days', '{count, plural, one {# day} other {# days}}', { count: days });
}

const failure = (error: unknown) =>
  error instanceof ApiError
    ? error.message
    : t('template.somethingWentWrong', 'Something went wrong.');

function ArchivePage() {
  const { workspaceId } = useParams({ from: '/w/$workspaceId/archive' });
  const client = useQueryClient();
  const retentionId = useId();
  const [reference, setReference] = useState('');
  const days = useQuery({
    queryKey: ['archive-days', workspaceId],
    queryFn: () => archive.days(workspaceId),
  });
  const setDays = useMutation({
    mutationFn: (value: number | null) => archive.setDays(workspaceId, value),
    onSuccess: () => client.invalidateQueries({ queryKey: ['archive-days', workspaceId] }),
  });
  const documents = useInfiniteQuery({
    queryKey: ['archive', workspaceId, reference],
    queryFn: ({ pageParam }) =>
      archive.list(workspaceId, {
        reference: reference || undefined,
        before: pageParam ?? undefined,
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.next,
  });
  const remove = useMutation({
    mutationFn: (documentId: string) => archive.remove(workspaceId, documentId),
    onSuccess: () => client.invalidateQueries({ queryKey: ['archive', workspaceId] }),
  });
  const rows = documents.data?.pages.flatMap((page) => page.documents) ?? [];

  return (
    <div className="mx-auto grid max-w-6xl gap-4 p-6">
      <h1 className="text-2xl font-semibold">{t('archive.archive', 'Archive')}</h1>
      <p className="text-fg-muted">
        {t(
          'archive.intro',
          'Keep every PDF this workspace generates, with its template, version and SHA-256, for as long as your records require. Test PDFs are never kept.',
        )}
      </p>
      <div className="grid max-w-sm gap-1">
        <Label htmlFor={retentionId}>{t('archive.keepFor', 'Keep generated PDFs for')}</Label>
        <NativeSelect
          id={retentionId}
          value={days.data == null ? '' : String(days.data)}
          disabled={!days.isSuccess || setDays.isPending}
          onChange={(event) =>
            setDays.mutate(event.target.value ? Number(event.target.value) : null)
          }
        >
          <option value="">{t('archive.off', 'Off: keep nothing')}</option>
          {[...new Set([...CHOICES, ...(days.data ? [days.data] : [])])]
            .sort((a, b) => a - b)
            .map((n) => (
              <option key={n} value={n}>
                {retentionText(n)}
              </option>
            ))}
        </NativeSelect>
      </div>
      {setDays.isError && <Alert variant="danger">{failure(setDays.error)}</Alert>}
      <Input
        aria-label={t('archive.findByReference', 'Find by reference')}
        placeholder={t('archive.referenceSuchAs', 'Reference, such as INV-2027-001')}
        className="max-w-sm"
        value={reference}
        onChange={(event) => setReference(event.target.value.trim())}
      />
      {documents.isError && <Alert variant="danger">{failure(documents.error)}</Alert>}
      {documents.isSuccess && rows.length === 0 ? (
        <p className="text-fg-muted">{t('archive.empty', 'No archived documents.')}</p>
      ) : (
        <Table data-testid="archive-table">
          <TableHeader>
            <TableRow>
              <TableHead>{t('archive.made', 'Made')}</TableHead>
              <TableHead>{t('archive.template', 'Template')}</TableHead>
              <TableHead>{t('archive.reference', 'Reference')}</TableHead>
              <TableHead>{t('archive.source', 'Source')}</TableHead>
              <TableHead>{t('archive.pages', 'Pages')}</TableHead>
              <TableHead>{t('archive.keptUntil', 'Kept until')}</TableHead>
              <TableHead>
                <span className="sr-only">{t('archive.actions', 'Actions')}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((doc) => (
              <TableRow key={doc.id}>
                <TableCell title={dateTime(doc.createdAt)}>{timeAgo(doc.createdAt)}</TableCell>
                <TableCell>
                  {doc.templateName || '—'}
                  {doc.version !== null && <span className="text-fg-muted"> · v{doc.version}</span>}
                </TableCell>
                <TableCell>{doc.reference ?? '—'}</TableCell>
                <TableCell>{doc.source}</TableCell>
                <TableCell>{doc.pages}</TableCell>
                <TableCell>{dateTime(doc.expiresAt)}</TableCell>
                <TableCell>
                  <span className="flex justify-end gap-1">
                    <Button variant="ghost" size="sm" asChild>
                      <a
                        href={archive.fileUrl(workspaceId, doc.id)}
                        download={doc.fileName}
                        title={`SHA-256 ${doc.sha256}`}
                      >
                        <Download aria-hidden />
                        <span className="sr-only">
                          {t('archive.download', 'Download {name}', { name: doc.fileName })}
                        </span>
                      </a>
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={remove.isPending}
                      aria-label={t('archive.delete', 'Delete {name}', { name: doc.fileName })}
                      onClick={() => remove.mutate(doc.id)}
                    >
                      <Trash2 aria-hidden />
                    </Button>
                  </span>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {documents.hasNextPage && (
        <Button
          variant="outline"
          className="justify-self-start"
          disabled={documents.isFetchingNextPage}
          onClick={() => void documents.fetchNextPage()}
        >
          {t('archive.more', 'Show older')}
        </Button>
      )}
      {remove.isError && <Alert variant="danger">{failure(remove.error)}</Alert>}
    </div>
  );
}

export const Route = createLazyRoute('/w/$workspaceId/archive')({ component: ArchivePage });

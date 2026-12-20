// Generate from a spreadsheet (build item 5.2b, adr/0168): upload CSV or .xlsx, check which column
// fills which field, join rows into records, see the data problems, then start a bulk job and
// download its zip or merged PDF.
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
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
} from '@pageloom/ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import { createLazyRoute, Link, useParams } from '@tanstack/react-router';
import { ChevronLeft, Download, FileSpreadsheet } from 'lucide-react';
import { useState } from 'react';
import { Deliveries, SendTo } from '../delivery/send-to';
import { t } from '../i18n';
import { ApiError, jobs, type SpreadsheetRead, spreadsheets, templates } from '../lib/api';
import { number } from '../lib/format';
import { firstVersion } from './fill';

const failure = (error: unknown) =>
  error instanceof ApiError ? error.message : t('bulk.somethingWentWrong', 'Something went wrong.');

interface Choice {
  sheet?: string | undefined;
  mapping?: (string | null)[] | undefined;
  groupBy?: number | undefined;
}

function BulkPage() {
  const { workspaceId, templateId } = useParams({
    from: '/w/$workspaceId/templates/$templateId/bulk',
  });
  const detail = useQuery({
    queryKey: ['templates', workspaceId, 'detail', templateId],
    queryFn: () => templates.get(workspaceId, templateId),
  });
  const versions = useQuery({
    queryKey: ['templates', workspaceId, 'versions', templateId],
    queryFn: () => templates.versions(workspaceId, templateId),
  });
  const numbers = (versions.data ?? []).map((v) => v.number).sort((a, b) => b - a);
  const [chosen, setChosen] = useState<number | null>(null);
  const version = chosen ?? (detail.data ? firstVersion(detail.data.environments, numbers) : null);
  const [file, setFile] = useState<File | null>(null);
  const [read, setRead] = useState<SpreadsheetRead | null>(null);
  const [output, setOutput] = useState<'zip' | 'merged'>('zip');
  const [nameField, setNameField] = useState('');
  const [jobId, setJobId] = useState<string | null>(null);

  const reading = useMutation({
    mutationFn: ({ f, choice }: { f: File; choice: Choice }) =>
      spreadsheets.read(workspaceId, f, { templateId, version: version as number, ...choice }),
    onSuccess: (answer) => {
      setRead(answer);
      setJobId(null);
    },
  });
  const reread = (choice: Choice) => {
    if (!file || !read) return;
    reading.mutate({
      f: file,
      choice: {
        sheet: read.sheet ?? undefined,
        mapping: read.mapping,
        groupBy: read.groupBy ?? undefined,
        ...choice,
      },
    });
  };
  const [deliverTo, setDeliverTo] = useState<string[]>([]);
  const start = useMutation({
    mutationFn: () =>
      jobs.create(workspaceId, {
        templateId,
        version: version as number,
        output,
        records: read?.records ?? [],
        ...(output === 'zip' && nameField ? { nameField } : {}),
        ...(deliverTo.length > 0 && { deliverTo }),
        fileName: file
          ? file.name.slice(
              0,
              file.name.lastIndexOf('.') > 0 ? file.name.lastIndexOf('.') : undefined,
            )
          : undefined,
      }),
    onSuccess: (job) => setJobId(job.id),
  });
  const job = useQuery({
    queryKey: ['job', workspaceId, jobId],
    queryFn: () => jobs.get(workspaceId, jobId as string),
    enabled: jobId !== null,
    refetchInterval: (query) =>
      query.state.data && ['succeeded', 'failed'].includes(query.state.data.status) ? false : 1_000,
  });

  if (detail.isError || versions.isError) {
    return (
      <div className="p-6">
        <Alert variant="danger">{failure(detail.error ?? versions.error)}</Alert>
      </div>
    );
  }
  const topFields = (read?.fields ?? []).filter((f) => !f.path.includes('[]'));
  return (
    <div className="mx-auto grid max-w-5xl gap-4 p-6">
      <Link
        to="/w/$workspaceId/templates/$templateId"
        params={{ workspaceId, templateId }}
        className="flex w-fit items-center gap-1 text-sm text-fg-muted hover:text-fg"
      >
        <ChevronLeft className="size-4 rtl:-scale-x-100" aria-hidden />{' '}
        {detail.data?.name ?? t('bulk.template', 'Template')}
      </Link>
      <h1 className="text-2xl font-semibold">
        {detail.data
          ? t('bulk.titleNamed', 'Generate {name} from a spreadsheet', { name: detail.data.name })
          : t('bulk.title', 'Generate from a spreadsheet')}
      </h1>
      {versions.data && numbers.length === 0 && (
        <Alert>
          {t(
            'bulk.publishTheTemplateFirst',
            'Publish the template first: bulk generation uses a published version.',
          )}
        </Alert>
      )}
      {numbers.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>{t('bulk.spreadsheet', 'Spreadsheet')}</CardTitle>
            <CardDescription>
              {t(
                'bulk.csvTsvOrExcel',
                'CSV, TSV or Excel (.xlsx), up to 10 MB. The first row names the columns.',
              )}
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 md:grid-cols-3">
            <div className="grid gap-1 md:col-span-2">
              <Label htmlFor="bulk-file">{t('bulk.file', 'File')}</Label>
              <Input
                id="bulk-file"
                type="file"
                accept=".csv,.tsv,.txt,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                onChange={(e) => {
                  const f = e.target.files?.[0] ?? null;
                  setFile(f);
                  setRead(null);
                  if (f) reading.mutate({ f, choice: {} });
                }}
              />
            </div>
            <div className="grid gap-1">
              <Label htmlFor="bulk-version">{t('bulk.version', 'Version')}</Label>
              <NativeSelect
                id="bulk-version"
                value={version ?? ''}
                onChange={(e) => {
                  setChosen(Number(e.target.value));
                  setRead(null);
                  if (file) setTimeout(() => reading.mutate({ f: file, choice: {} }));
                }}
              >
                {numbers.map((n) => (
                  <option key={n} value={n}>
                    Version {n}
                    {detail.data?.environments.production === n ? ' (production)' : ''}
                    {detail.data?.environments.staging === n ? ' (staging)' : ''}
                  </option>
                ))}
              </NativeSelect>
            </div>
            {reading.isPending && (
              <p className="text-sm text-fg-muted">{t('bulk.reading', 'Reading…')}</p>
            )}
            {reading.error && (
              <Alert variant="danger" className="md:col-span-3">
                {failure(reading.error)}
              </Alert>
            )}
          </CardContent>
        </Card>
      )}
      {read && (
        <>
          <Card>
            <CardHeader>
              <CardTitle>{t('bulk.columns', 'Columns')}</CardTitle>
              <CardDescription>
                {t('bulk.rowsGiveDocuments', '{rows} rows give {count} documents.', {
                  rows: number(read.rows),
                  count: number(read.records.length),
                })}
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4">
              <div className="flex flex-wrap gap-4">
                {read.sheets.length > 1 && (
                  <div className="grid gap-1">
                    <Label htmlFor="bulk-sheet">{t('bulk.sheet', 'Sheet')}</Label>
                    <NativeSelect
                      id="bulk-sheet"
                      value={read.sheet ?? ''}
                      onChange={(e) =>
                        reread({ sheet: e.target.value, mapping: undefined, groupBy: undefined })
                      }
                    >
                      {read.sheets.map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </NativeSelect>
                  </div>
                )}
                <div className="grid gap-1">
                  <Label htmlFor="bulk-group">{t('bulk.oneDocumentPer', 'One document per')}</Label>
                  <NativeSelect
                    id="bulk-group"
                    value={read.groupBy ?? ''}
                    onChange={(e) =>
                      reread({
                        groupBy: e.target.value === '' ? undefined : Number(e.target.value),
                      })
                    }
                  >
                    <option value="">{t('bulk.row', 'Row')}</option>
                    {read.columns.map((c, i) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: columns may share a name.
                      <option key={i} value={i}>
                        Value of “{c || `Column ${i + 1}`}”
                      </option>
                    ))}
                  </NativeSelect>
                </div>
              </div>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t('bulk.column', 'Column')}</TableHead>
                      <TableHead>{t('bulk.fillsTheField', 'Fills the field')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {read.columns.map((column, i) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: columns may share a name.
                      <TableRow key={i}>
                        <TableCell>
                          {column || t('bulk.columnN', 'Column {n}', { n: i + 1 })}
                        </TableCell>
                        <TableCell>
                          <NativeSelect
                            aria-label={t('bulk.fieldFor', 'Field for {column}', {
                              column: column || t('bulk.columnLower', 'column {n}', { n: i + 1 }),
                            })}
                            value={read.mapping[i] ?? ''}
                            onChange={(e) => {
                              const mapping = [...read.mapping];
                              mapping[i] = e.target.value || null;
                              reread({ mapping });
                            }}
                          >
                            <option value="">{t('bulk.leaveOut', 'Leave out')}</option>
                            {read.fields.map((f) => (
                              <option key={f.path} value={f.path}>
                                {f.path}
                              </option>
                            ))}
                          </NativeSelect>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                Check
                {read.problems.length === 0 ? (
                  <Badge variant="success">{t('bulk.noProblems', 'No problems')}</Badge>
                ) : (
                  <Badge variant="warning">
                    {read.more ? t('bulk.over100', 'Over 100') : read.problems.length} problems
                  </Badge>
                )}
              </CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3">
              {read.problems.length > 0 && (
                <ul className="grid gap-1 text-sm">
                  {read.problems.slice(0, 20).map((p, i) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: problems have no id.
                    <li key={i}>
                      {p.path
                        ? t('bulk.problemAt', 'Document {n}, {path}: {message}', {
                            n: p.record + 1,
                            path: p.path,
                            message: p.message,
                          })
                        : t('bulk.problem', 'Document {n}: {message}', {
                            n: p.record + 1,
                            message: p.message,
                          })}
                    </li>
                  ))}
                </ul>
              )}
              {read.records[0] && (
                <details>
                  <summary className="cursor-pointer text-sm">
                    {t('bulk.theFirstDocumentS', "The first document's data")}
                  </summary>
                  <pre className="mt-2 max-h-64 overflow-auto rounded-md bg-surface-muted p-3 text-sm">
                    {JSON.stringify(read.records[0], null, 2)}
                  </pre>
                </details>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>{t('bulk.generate', 'Generate')}</CardTitle>
              <CardDescription>
                {t(
                  'bulk.oneCreditPerPage',
                  'One credit per page. Documents with problems stop the job before anything is charged.',
                )}
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 md:grid-cols-3">
              <div className="grid gap-1">
                <Label htmlFor="bulk-output">{t('bulk.output', 'Output')}</Label>
                <NativeSelect
                  id="bulk-output"
                  value={output}
                  onChange={(e) => setOutput(e.target.value as 'zip' | 'merged')}
                >
                  <option value="zip">{t('bulk.aZipOnePdf', 'A zip, one PDF per document')}</option>
                  <option value="merged">
                    {t('bulk.onePdfWithEvery', 'One PDF with every document')}
                  </option>
                </NativeSelect>
              </div>
              {output === 'zip' && (
                <div className="grid gap-1">
                  <Label htmlFor="bulk-name">{t('bulk.nameEachPdfBy', 'Name each PDF by')}</Label>
                  <NativeSelect
                    id="bulk-name"
                    value={nameField}
                    onChange={(e) => setNameField(e.target.value)}
                  >
                    <option value="">{t('bulk.itsNumberInThe', 'Its number in the list')}</option>
                    {topFields.map((f) => (
                      <option key={f.path} value={f.path}>
                        {f.path}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
              )}
              <div className="md:col-span-3">
                <SendTo workspaceId={workspaceId} value={deliverTo} onChange={setDeliverTo} />
              </div>
              <div className="flex items-end">
                <Button
                  onClick={() => start.mutate()}
                  disabled={
                    start.isPending || read.records.length === 0 || read.problems.length > 0
                  }
                >
                  <FileSpreadsheet aria-hidden />{' '}
                  {t('bulk.generateDocuments', 'Generate {count} documents', {
                    count: number(read.records.length),
                  })}
                </Button>
              </div>
              {start.error && (
                <Alert variant="danger" className="md:col-span-3">
                  {failure(start.error)}
                </Alert>
              )}
              {job.data && (
                <Alert
                  role="status"
                  variant={
                    job.data.status === 'failed'
                      ? 'danger'
                      : job.data.status === 'succeeded'
                        ? 'success'
                        : 'info'
                  }
                  className="flex flex-wrap items-center justify-between gap-3 md:col-span-3"
                >
                  <span>
                    {job.data.status === 'succeeded'
                      ? t('bulk.done', 'Done: {records} documents, {pages} pages.', {
                          records: number(job.data.records),
                          pages: number(job.data.pages ?? 0),
                        })
                      : job.data.status === 'failed'
                        ? t('bulk.failed', 'The job failed: {message}', {
                            message:
                              job.data.error?.message ?? t('bulk.unknownError', 'unknown error'),
                          })
                        : t('bulk.generating', 'Generating… {done} of {records}', {
                            done: number(job.data.done),
                            records: number(job.data.records),
                          })}
                  </span>
                  {job.data.url && (
                    <Button asChild size="sm">
                      <a href={job.data.url} download={job.data.fileName}>
                        <Download aria-hidden />{' '}
                        {t('bulk.download', 'Download {fileName}', { fileName: job.data.fileName })}
                      </a>
                    </Button>
                  )}
                </Alert>
              )}
              {job.data?.status === 'succeeded' && job.data.deliverTo.length > 0 && (
                <div className="md:col-span-3">
                  <Deliveries workspaceId={workspaceId} jobId={job.data.id} />
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

export const Route = createLazyRoute('/w/$workspaceId/templates/$templateId/bulk')({
  component: BulkPage,
});

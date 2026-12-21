// The form-fill page (build item 4.12, docs/design/data.md "Form-fill pages", adr/0163): a form drawn from
// a published version's data schema, checked as it is typed, with the first page drawn by the studio's
// engine, and a PDF made by the api (one credit per page). The version is production's, else staging's,
// else the latest.
import { type DataSchemaNode, emptyRecord, formFromSchema, type JsonValue } from '@pageloom/core';
import { Alert, Button, Label, NativeSelect } from '@pageloom/ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import { createLazyRoute, Link, useParams } from '@tanstack/react-router';
import { ChevronLeft, Download, Eraser, FileText, Sparkles } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useFontFamilies } from '../editor/font-catalog';
import { getEngine } from '../engine/shared';
import { FormFill, formProblems } from '../fill/form-fill';
import { SendForSigning, signatureFields } from '../fill/send-for-signing';
import { t } from '../i18n';
import { ApiError, assets, download, templates, type VersionDetail } from '../lib/api';

/** CSS pixels per point of the drawn page (an A4 page is about 357 px wide). */
const PREVIEW_SCALE = 0.6;

const failure = (error: unknown) =>
  error instanceof ApiError ? error.message : t('fill.somethingWentWrong', 'Something went wrong.');

/** Which version the page fills first: production's, else staging's, else the newest. */
export function firstVersion(
  environments: { staging: number | null; production: number | null },
  numbers: readonly number[],
): number | null {
  return (
    environments.production ??
    environments.staging ??
    (numbers.length ? Math.max(...numbers) : null)
  );
}

function Preview({
  version,
  data,
  valid,
}: {
  version: VersionDetail;
  data: JsonValue;
  valid: boolean;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState<{ pages: number; error: string | null; ready: boolean }>({
    pages: 0,
    error: null,
    ready: false,
  });
  useEffect(() => {
    if (!valid) return;
    let live = true;
    // Drawn a moment after typing stops, not on every key.
    const timer = setTimeout(() => {
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      getEngine()
        .thumbnail(version.template, data as never, 1, ratio * PREVIEW_SCALE)
        .then(({ bitmap, pages }) => {
          const canvas = ref.current;
          if (!live || !canvas) return;
          if (bitmap) {
            canvas.width = bitmap.width;
            canvas.height = bitmap.height;
            canvas.style.width = `${(bitmap.width / ratio).toFixed(1)}px`;
            canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
            bitmap.close();
          }
          setState({ pages, error: null, ready: Boolean(bitmap) });
        })
        .catch((error: unknown) => {
          if (live)
            setState((old) => ({
              ...old,
              error:
                error instanceof Error
                  ? error.message
                  : t('fill.thePageCouldNot', 'The page could not be drawn.'),
            }));
        });
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [version, data, valid]);
  return (
    <div className="grid gap-2">
      <div className="flex min-h-48 items-start justify-center overflow-hidden rounded-md border bg-white">
        <canvas
          ref={ref}
          data-testid="fill-preview"
          data-ready={state.ready || undefined}
          aria-label={t('fill.firstPageOfThe', 'First page of the document')}
          role="img"
          className={state.ready ? 'max-w-full' : 'invisible'}
        />
      </div>
      <p className="text-xs text-fg-muted" aria-live="polite">
        {!valid
          ? t('fill.thePageIsDrawn', 'The page is drawn once the form has no problems.')
          : state.error
            ? state.error
            : state.ready
              ? `${state.pages} ${state.pages === 1 ? 'page' : 'pages'}`
              : t('fill.drawing', 'Drawing…')}
      </p>
    </div>
  );
}

function FillForm({
  workspaceId,
  templateId,
  name,
  version,
}: {
  workspaceId: string;
  templateId: string;
  name: string;
  version: VersionDetail;
}) {
  const schema = version.template.dataSchema as DataSchemaNode | undefined;
  const form = useMemo(() => formFromSchema(schema), [schema]);
  const [data, setData] = useState<JsonValue>(() => emptyRecord(form));
  const [touched, setTouched] = useState(false);
  const problems = useMemo(() => formProblems(schema, data), [schema, data]);
  const signers = useMemo(() => signatureFields(version.template), [version.template]);
  const sample = version.template.sampleData as JsonValue | undefined;
  const make = useMutation({
    mutationFn: () =>
      templates.generate(workspaceId, templateId, {
        version: version.number,
        data,
        fileName: `${name}.pdf`,
      }),
    onSuccess: (blob) => download(blob, name),
  });
  const word = useMutation({
    mutationFn: () =>
      templates.docx(workspaceId, templateId, { version: version.number, data, fileName: name }),
    onSuccess: (blob) => download(blob, name, 'docx'),
  });
  const change = (next: JsonValue) => {
    setTouched(true);
    setData(next);
    make.reset();
    word.reset();
  };
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_auto]">
      <div className="grid content-start gap-6">
        <form
          className="grid content-start gap-4"
          aria-label={t('fill.dataFor', 'Data for {name}', { name })}
          onSubmit={(event) => {
            event.preventDefault();
            setTouched(true);
            if (problems.length === 0) make.mutate();
          }}
        >
          <div className="flex flex-wrap gap-2">
            {sample !== undefined && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => change(structuredClone(sample))}
              >
                <Sparkles /> {t('fill.fillWithSampleData', 'Fill with sample data')}
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setTouched(false);
                setData(emptyRecord(form));
                make.reset();
              }}
            >
              <Eraser /> {t('fill.clear', 'Clear')}
            </Button>
          </div>
          <FormFill form={form} value={data} onChange={change} problems={touched ? problems : []} />
          {touched && problems.length > 0 && (
            <p className="text-sm text-danger" role="status">
              {t(
                'fill.problems',
                '{count, plural, one {# problem to fix.} other {# problems to fix.}}',
                { count: problems.length },
              )}
            </p>
          )}
          {make.isError && <Alert variant="danger">{failure(make.error)}</Alert>}
          {word.isError && <Alert variant="danger">{failure(word.error)}</Alert>}
          {word.isSuccess && (
            <Alert variant="success">
              {t('fill.theWordFileIsDownloaded', 'The Word file is downloaded.')}
            </Alert>
          )}
          {make.isSuccess && (
            <Alert variant="success">
              {t('fill.thePdfIsDownloaded', 'The PDF is downloaded.')}
            </Alert>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={make.isPending}>
              <Download />{' '}
              {make.isPending
                ? t('fill.makingThePdf', 'Making the PDF…')
                : t('fill.createPdf', 'Create PDF')}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={word.isPending}
              onClick={() => {
                setTouched(true);
                if (problems.length === 0) word.mutate();
              }}
            >
              <FileText />{' '}
              {word.isPending
                ? t('fill.makingTheWordFile', 'Making the Word file…')
                : t('fill.createWordFile', 'Word file')}
            </Button>
          </div>
          <p className="text-xs text-fg-muted">
            {t('fill.costsOneCreditPer', 'Costs one credit per page.')}
          </p>
        </form>
        {signers.length > 0 && (
          <SendForSigning
            workspaceId={workspaceId}
            templateId={templateId}
            version={version.number}
            name={name}
            fields={signers}
            data={data}
            valid={problems.length === 0}
          />
        )}
      </div>
      <Preview version={version} data={data} valid={problems.length === 0} />
    </div>
  );
}

function FillPage() {
  const { workspaceId, templateId } = useParams({
    from: '/w/$workspaceId/templates/$templateId/fill',
  });
  useFontFamilies(workspaceId);
  useEffect(() => {
    getEngine().setAssets(assets.base(workspaceId));
  }, [workspaceId]);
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
  const number = chosen ?? (detail.data ? firstVersion(detail.data.environments, numbers) : null);
  const version = useQuery({
    queryKey: ['templates', workspaceId, 'version', templateId, number],
    queryFn: () => templates.version(workspaceId, templateId, number as number),
    enabled: number !== null,
  });

  const back = (
    <Link
      to="/w/$workspaceId/templates/$templateId"
      params={{ workspaceId, templateId }}
      className="flex w-fit items-center gap-1 text-sm text-fg-muted hover:text-fg"
    >
      <ChevronLeft className="size-4 rtl:-scale-x-100" aria-hidden />{' '}
      {detail.data?.name ?? t('fill.template', 'Template')}
    </Link>
  );
  if (detail.isError || versions.isError) {
    return (
      <div className="grid gap-4 p-6">
        {back}
        <Alert variant="danger">{failure(detail.error ?? versions.error)}</Alert>
      </div>
    );
  }
  if (!detail.data || !versions.data)
    return <p className="p-6 text-fg-muted">{t('fill.loading', 'Loading…')}</p>;
  const template = detail.data;
  const label = (n: number) =>
    n === template.environments.production
      ? `Version ${n} (production)`
      : n === template.environments.staging
        ? `Version ${n} (staging)`
        : `Version ${n}`;
  return (
    <div className="mx-auto grid max-w-6xl gap-5 p-6">
      {back}
      <div className="flex flex-wrap items-end gap-3">
        <h1 className="text-2xl font-semibold">
          {t('fill.fill', 'Fill {name}', { name: template.name })}
        </h1>
        <span className="ms-auto" />
        {numbers.length > 0 && number !== null && (
          <div className="grid gap-1.5">
            <Label htmlFor="fill-version">{t('fill.version', 'Version')}</Label>
            <NativeSelect
              id="fill-version"
              className="w-56"
              value={String(number)}
              onChange={(event) => setChosen(Number(event.target.value))}
            >
              {numbers.map((n) => (
                <option key={n} value={n}>
                  {label(n)}
                </option>
              ))}
            </NativeSelect>
          </div>
        )}
      </div>
      {numbers.length === 0 ? (
        <p className="text-fg-muted">
          {t(
            'fill.nothingPublishedYetPublish',
            'Nothing published yet. Publish the draft to fill it in: forms use a version that never changes.',
          )}
        </p>
      ) : version.isError ? (
        <Alert variant="danger">{failure(version.error)}</Alert>
      ) : !version.data ? (
        <p className="text-fg-muted">{t('fill.loading', 'Loading…')}</p>
      ) : (
        <FillForm
          key={version.data.number}
          workspaceId={workspaceId}
          templateId={templateId}
          name={template.name}
          version={version.data}
        />
      )}
    </div>
  );
}

export const Route = createLazyRoute('/w/$workspaceId/templates/$templateId/fill')({
  component: FillPage,
});

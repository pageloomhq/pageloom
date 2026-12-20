// The public form page (build item 4.12d, adr/0163): anyone with a form link fills the template's form
// and gets the PDF, without signing in. It shows only the form's name and fields; the data is checked
// here as it is typed and again by the api, which never charges for refused data.
import { type DataSchemaNode, emptyRecord, formFromSchema, type JsonValue } from '@pageloom/core';
import { Alert, Badge, Button } from '@pageloom/ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import { createLazyRoute, useParams } from '@tanstack/react-router';
import { Download } from 'lucide-react';
import { useMemo, useState } from 'react';
import { FormFill, type FormProblem, formProblems } from '../fill/form-fill';
import { t } from '../i18n';
import { ApiError, download, type PublicFormInfo, publicForms } from '../lib/api';

/** The problems the api listed for refused data, else none. */
export function apiProblems(error: unknown): FormProblem[] {
  if (!(error instanceof ApiError)) return [];
  const listed = error.details?.errors;
  if (!Array.isArray(listed)) return [];
  return (listed as { path?: string; message: string }[]).map((problem) => ({
    message: problem.message,
    ...(problem.path && problem.path !== '$' && { path: problem.path }),
  }));
}

function Filling({ token, info }: { token: string; info: PublicFormInfo }) {
  const schema = (info.dataSchema ?? undefined) as DataSchemaNode | undefined;
  const form = useMemo(() => formFromSchema(schema), [schema]);
  const [data, setData] = useState<JsonValue>(() => emptyRecord(form));
  const [touched, setTouched] = useState(false);
  const problems = useMemo(() => formProblems(schema, data), [schema, data]);
  const make = useMutation({
    mutationFn: () => publicForms.pdf(token, data),
    onSuccess: (blob) => download(blob, info.name),
  });
  const shown = touched ? (problems.length > 0 ? problems : apiProblems(make.error)) : [];
  return (
    <form
      className="grid gap-4"
      aria-label={info.name}
      onSubmit={(event) => {
        event.preventDefault();
        setTouched(true);
        if (problems.length === 0) make.mutate();
      }}
    >
      <FormFill
        form={form}
        value={data}
        onChange={(next) => {
          setTouched(true);
          setData(next);
          make.reset();
        }}
        problems={shown}
      />
      {touched && problems.length > 0 && (
        <p className="text-sm text-danger" role="status">
          {t(
            'publicForm.problems',
            '{count, plural, one {# problem to fix.} other {# problems to fix.}}',
            { count: problems.length },
          )}
        </p>
      )}
      {make.isError && (
        <Alert variant="danger">
          {make.error instanceof ApiError
            ? make.error.message
            : t('publicForm.thePdfCouldNot', 'The PDF could not be made.')}
        </Alert>
      )}
      {make.isSuccess && (
        <Alert variant="success">
          {t('publicForm.yourPdfIsDownloaded', 'Your PDF is downloaded.')}
        </Alert>
      )}
      <Button type="submit" className="justify-self-start" disabled={make.isPending}>
        <Download />{' '}
        {make.isPending
          ? t('publicForm.makingThePdf', 'Making the PDF…')
          : t('publicForm.getThePdf', 'Get the PDF')}
      </Button>
    </form>
  );
}

function PublicFormPage() {
  const { token } = useParams({ from: '/f/$token' });
  const info = useQuery({
    queryKey: ['public-form', token],
    queryFn: () => publicForms.get(token),
    retry: false,
  });
  return (
    <main className="min-h-dvh bg-bg">
      <div className="mx-auto grid max-w-2xl gap-5 p-6">
        {info.isError ? (
          <Alert variant="danger">
            {info.error instanceof ApiError && info.error.status === 404
              ? t(
                  'publicForm.thisFormLinkDoes',
                  'This form link does not work any more. Ask whoever sent it for a new one.',
                )
              : t('publicForm.theFormCouldNot', 'The form could not be loaded. Try again later.')}
          </Alert>
        ) : !info.data ? (
          <p className="text-fg-muted">{t('publicForm.loading', 'Loading…')}</p>
        ) : (
          <>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-semibold">{info.data.name}</h1>
              {info.data.test && (
                <Badge variant="outline">{t('publicForm.testForm', 'Test form')}</Badge>
              )}
            </div>
            <Filling token={token} info={info.data} />
          </>
        )}
        <p className="text-xs text-fg-muted">
          {t('publicForm.madeWithPageloom', 'Made with Pageloom.')}
        </p>
      </div>
    </main>
  );
}

export const Route = createLazyRoute('/f/$token')({ component: PublicFormPage });

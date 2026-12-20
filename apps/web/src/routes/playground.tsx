// The API playground (build item 4.13b, adr/0164): try any `/v1` operation from the API's own OpenAPI
// document, with the signed-in session or an API key kept for this page only, and copy it as curl.
// Calls are real: a live generation uses credits.
import { Alert, Badge, Button, cn, Input, Label, NativeSelect } from '@pageloom/ui';
import { useQuery } from '@tanstack/react-query';
import { createLazyRoute, useParams } from '@tanstack/react-router';
import { Copy, Send } from 'lucide-react';
import { useEffect, useId, useMemo, useState } from 'react';
import { t } from '../i18n';
import {
  curlOf,
  exampleOf,
  type OpenApiDocument,
  type Operation,
  operationsOf,
  urlOf,
} from '../playground/openapi';

interface Answer {
  status: number;
  ms: number;
  type: string;
  text?: string;
  pdf?: { url: string; size: number };
}

const METHOD_COLOUR: Record<string, string> = {
  GET: 'text-success',
  POST: 'text-primary',
  PUT: 'text-fg',
  PATCH: 'text-fg',
  DELETE: 'text-danger',
};

function pretty(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

function Request({
  op,
  workspaceId,
  doc,
}: {
  op: Operation;
  workspaceId: string;
  doc: OpenApiDocument;
}) {
  const id = useId();
  const [values, setValues] = useState<Record<string, string>>({ workspaceId });
  const [query, setQuery] = useState<Record<string, string>>({});
  const [body, setBody] = useState(() =>
    op.body ? JSON.stringify(exampleOf(op.body, doc), null, 2) : '',
  );
  const [auth, setAuth] = useState<'session' | 'key'>('session');
  const [key, setKey] = useState('');
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(
    () => () => {
      if (answer?.pdf) URL.revokeObjectURL(answer.pdf.url);
    },
    [answer],
  );
  const pathParams = op.parameters.filter((p) => p.in === 'path');
  const queryParams = op.parameters.filter((p) => p.in === 'query');
  const url = urlOf(op.path, values, query);

  const send = async () => {
    setProblem(null);
    if (op.body && body.trim()) {
      try {
        JSON.parse(body);
      } catch {
        setProblem(t('playground.bodyNotJson', 'The body is not valid JSON.'));
        return;
      }
    }
    setSending(true);
    const started = performance.now();
    try {
      const headers: Record<string, string> = {};
      if (op.body) headers['content-type'] = 'application/json';
      if (auth === 'key') headers.authorization = `Bearer ${key.trim()}`;
      const response = await fetch(url, {
        method: op.method,
        credentials: auth === 'key' ? 'omit' : 'same-origin',
        headers,
        ...(op.body && body.trim() && { body }),
      });
      const type = response.headers.get('content-type') ?? '';
      const ms = Math.round(performance.now() - started);
      if (type.includes('application/pdf')) {
        const blob = await response.blob();
        setAnswer({
          status: response.status,
          ms,
          type,
          pdf: { url: URL.createObjectURL(blob), size: blob.size },
        });
      } else {
        setAnswer({ status: response.status, ms, type, text: pretty(await response.text()) });
      }
    } catch (error) {
      setProblem(
        error instanceof Error ? error.message : t('playground.theCallFailed', 'The call failed.'),
      );
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="grid content-start gap-4">
      <div className="grid gap-1">
        <h2 className="flex flex-wrap items-center gap-2 font-mono text-sm">
          <span className={cn('font-semibold', METHOD_COLOUR[op.method])}>{op.method}</span>
          <span>{op.path}</span>
        </h2>
        {op.description && <p className="text-sm text-fg-muted">{op.description}</p>}
      </div>
      {(pathParams.length > 0 || queryParams.length > 0) && (
        <fieldset className="grid gap-2 sm:grid-cols-2">
          <legend className="mb-1 text-sm font-medium">
            {t('playground.parameters', 'Parameters')}
          </legend>
          {[...pathParams, ...queryParams].map((p) => {
            const inputId = `${id}-${p.in}-${p.name}`;
            const isPath = p.in === 'path';
            return (
              <div key={inputId} className="grid gap-1">
                <Label htmlFor={inputId}>
                  {p.name}
                  <span className="font-normal text-fg-muted">
                    {isPath ? ' (path)' : p.required ? ' (query)' : ' (query, optional)'}
                  </span>
                </Label>
                <Input
                  id={inputId}
                  className="font-mono text-sm"
                  value={(isPath ? values : query)[p.name] ?? ''}
                  onChange={(e) =>
                    (isPath ? setValues : setQuery)((old) => ({ ...old, [p.name]: e.target.value }))
                  }
                />
              </div>
            );
          })}
        </fieldset>
      )}
      {op.body && (
        <div className="grid gap-1">
          <Label htmlFor={`${id}-body`}>{t('playground.bodyJson', 'Body (JSON)')}</Label>
          <textarea
            id={`${id}-body`}
            spellCheck={false}
            rows={10}
            className="w-full rounded-md border bg-surface px-3 py-2 font-mono text-xs"
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
        </div>
      )}
      <div className="flex flex-wrap items-end gap-2">
        <div className="grid gap-1">
          <Label htmlFor={`${id}-auth`}>{t('playground.sendAs', 'Send as')}</Label>
          <NativeSelect
            id={`${id}-auth`}
            className="w-44"
            value={auth}
            onChange={(e) => setAuth(e.target.value as 'session' | 'key')}
          >
            <option value="session">{t('playground.meThisSession', 'Me (this session)')}</option>
            <option value="key">{t('playground.anApiKey', 'An API key')}</option>
          </NativeSelect>
        </div>
        {auth === 'key' && (
          <div className="grid min-w-64 flex-1 gap-1">
            <Label htmlFor={`${id}-key`}>
              {t('playground.apiKeyKeptOn', 'API key (kept on this page only)')}
            </Label>
            <Input
              id={`${id}-key`}
              type="password"
              autoComplete="off"
              placeholder={t('playground.skTest', 'sk_test_…')}
              className="font-mono text-sm"
              value={key}
              onChange={(e) => setKey(e.target.value)}
            />
          </div>
        )}
        <Button onClick={send} disabled={sending || (auth === 'key' && !key.trim())}>
          <Send /> {sending ? t('playground.sending', 'Sending…') : t('playground.send', 'Send')}
        </Button>
        <Button
          variant="outline"
          onClick={async () => {
            await navigator.clipboard.writeText(
              curlOf({
                method: op.method,
                url: `${window.location.origin}${url}`,
                body: op.body ? body : null,
              }),
            );
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          }}
        >
          <Copy />{' '}
          {copied ? t('playground.copied', 'Copied') : t('playground.copyAsCurl', 'Copy as curl')}
        </Button>
      </div>
      {problem && <Alert variant="danger">{problem}</Alert>}
      {answer && (
        <section
          aria-label={t('playground.response', 'Response')}
          className="grid gap-2"
          data-testid="playground-answer"
        >
          <p className="flex items-center gap-2 text-sm">
            <Badge
              variant={answer.status < 300 ? 'success' : answer.status < 500 ? 'outline' : 'danger'}
            >
              {answer.status}
            </Badge>
            <span className="text-fg-muted">
              {answer.ms} ms · {answer.type || 'no body'}
            </span>
          </p>
          {answer.pdf ? (
            <p className="text-sm">
              {t('playground.pdfSize', 'A PDF of {size} KB.', {
                size: (answer.pdf.size / 1024).toFixed(1),
              })}{' '}
              <a href={answer.pdf.url} target="_blank" rel="noreferrer" className="underline">
                {t('playground.openThePdf', 'Open the PDF')}
              </a>
            </p>
          ) : answer.text ? (
            <pre className="max-h-[28rem] overflow-auto rounded-md bg-surface-muted p-3 text-xs">
              {answer.text}
            </pre>
          ) : null}
        </section>
      )}
    </div>
  );
}

function PlaygroundPage() {
  const { workspaceId } = useParams({ from: '/w/$workspaceId/playground' });
  const doc = useQuery({
    queryKey: ['openapi'],
    queryFn: async () => {
      const response = await fetch('/docs/json');
      if (!response.ok)
        throw new Error(
          t('playground.referenceAnswered', 'The API reference answered {status}.', {
            status: response.status,
          }),
        );
      return (await response.json()) as OpenApiDocument;
    },
    staleTime: Number.POSITIVE_INFINITY,
  });
  const ops = useMemo(() => (doc.data ? operationsOf(doc.data) : []), [doc.data]);
  const [filter, setFilter] = useState('');
  const [chosen, setChosen] = useState<string | null>(null);
  const shown = ops.filter((op) =>
    `${op.id} ${op.tag} ${op.description}`.toLowerCase().includes(filter.trim().toLowerCase()),
  );
  const tags = [...new Set(shown.map((op) => op.tag))];
  const op = ops.find((o) => o.id === chosen) ?? null;

  return (
    <div className="grid h-full min-h-0 grid-cols-[20rem_1fr]">
      <nav
        aria-label={t('playground.operations', 'Operations')}
        className="flex min-h-0 flex-col gap-2 border-e p-3"
      >
        <Input
          aria-label={t('playground.findAnOperation', 'Find an operation')}
          placeholder={t('playground.findSuchAsGenerate', 'Find, such as generate')}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        <div className="min-h-0 overflow-auto">
          {doc.isError && <Alert variant="danger">{(doc.error as Error).message}</Alert>}
          {doc.isPending && (
            <p className="text-sm text-fg-muted">{t('playground.loading', 'Loading…')}</p>
          )}
          {tags.map((tag) => (
            <section key={tag} aria-label={tag} className="mb-2">
              <h2 className="px-1 py-1 text-xs font-semibold uppercase text-fg-muted">{tag}</h2>
              <ul>
                {shown
                  .filter((o) => o.tag === tag)
                  .map((o) => (
                    <li key={o.id}>
                      <button
                        type="button"
                        aria-current={o.id === chosen || undefined}
                        onClick={() => setChosen(o.id)}
                        className={cn(
                          'flex w-full gap-2 rounded-md px-1 py-1 text-start font-mono text-xs hover:bg-surface-muted',
                          o.id === chosen && 'bg-surface-muted',
                        )}
                      >
                        <span
                          className={cn('w-12 shrink-0 font-semibold', METHOD_COLOUR[o.method])}
                        >
                          {o.method}
                        </span>
                        <span className="break-all">
                          {o.path.replace('/v1/workspaces/{workspaceId}', '…')}
                        </span>
                      </button>
                    </li>
                  ))}
              </ul>
            </section>
          ))}
        </div>
      </nav>
      <div className="min-h-0 overflow-auto p-6">
        <h1 className="mb-1 text-2xl font-semibold">
          {t('playground.apiPlayground', 'API playground')}
        </h1>
        <p className="mb-4 max-w-3xl text-sm text-fg-muted">
          {t(
            'playground.callsAreRealGenerating',
            'Calls are real: generating with your session or a live key uses credits. A test key is free and marks every page TEST. Keys stay on this page and are never saved.',
          )}
        </p>
        {op && doc.data ? (
          <Request key={op.id} op={op} workspaceId={workspaceId} doc={doc.data} />
        ) : (
          <p className="text-fg-muted">
            {t('playground.chooseAnOperation', 'Choose an operation from the list.')}
          </p>
        )}
      </div>
    </div>
  );
}

export const Route = createLazyRoute('/w/$workspaceId/playground')({ component: PlaygroundPage });

// The import screen (build item 4.10; docs/design/html.md, "HTML import"): an HTML document (with its
// CSS), a pdfme template or a fillable PDF becomes a new draft template. The api converts it and
// reports what was lost or approximated (the fidelity report); placeholders become fields, pictures
// assets. The draft opens in the editor, where every block is editable.
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Label,
} from '@pageloom/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { createLazyRoute, Link, useParams } from '@tanstack/react-router';
import { FileUp } from 'lucide-react';
import { type FormEvent, useId, useState } from 'react';
import { ApiError, assets, type ImportResult, templates } from '../lib/api';

type Format = 'html' | 'pdfme' | 'pdf-form';

const FORMATS: { value: Format; label: string; hint: string; accept: string }[] = [
  {
    value: 'html',
    label: 'HTML',
    hint: 'A page with its CSS. {{placeholders}} become data fields, pictures go to the asset library.',
    accept: '.html,.htm,text/html',
  },
  {
    value: 'pdfme',
    label: 'pdfme template',
    hint: 'A pdfme template JSON file.',
    accept: '.json,application/json',
  },
  {
    value: 'pdf-form',
    label: 'Fillable PDF',
    hint: 'Its form fields become data fields; the pages become the background.',
    accept: '.pdf,application/pdf',
  },
];

interface Problem {
  code: string;
  message: string;
  path?: string;
}

/** The name a file gives: its name without the extension. */
export const nameOfFile = (file: string) =>
  file.replace(/\.[^.]+$/, '').slice(0, 200) || 'Imported';

/** The problems of a failed import: every one the api listed, else its message. */
export function importProblems(error: unknown): Problem[] {
  if (!(error instanceof ApiError)) return [{ code: 'error', message: 'The import failed.' }];
  const listed = error.details?.errors;
  if (Array.isArray(listed) && listed.length > 0) return listed as Problem[];
  return [{ code: error.code, message: error.message }];
}

function Report({ workspaceId, result }: { workspaceId: string; result: ImportResult }) {
  const { warnings, assets: stored } = result.report;
  return (
    <Card>
      <CardHeader>
        <CardTitle>“{result.name}” is ready to edit</CardTitle>
        <CardDescription>
          {warnings.length === 0
            ? 'Everything was imported as it was.'
            : `${warnings.length} ${warnings.length === 1 ? 'thing was' : 'things were'} lost or approximated.`}
          {stored.length > 0 &&
            ` ${stored.length} ${stored.length === 1 ? 'picture was' : 'pictures were'} added to the asset library.`}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        {warnings.length > 0 && (
          <ul aria-label="Fidelity report" className="grid gap-2 text-sm">
            {warnings.map((warning, index) => (
              <li
                // Warnings have no ID; their order is the report's.
                // biome-ignore lint/suspicious/noArrayIndexKey: a fixed list
                key={index}
                className="rounded-md border px-3 py-2"
              >
                <span className="font-mono text-xs text-fg-muted">{warning.code}</span>
                {warning.path && (
                  <span className="ml-2 font-mono text-xs text-fg-muted">{warning.path}</span>
                )}
                <p>{warning.message}</p>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap gap-2">
          <Button asChild>
            <Link
              to="/w/$workspaceId/templates/$templateId/edit"
              params={{ workspaceId, templateId: result.id }}
            >
              Open in the editor
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link
              to="/w/$workspaceId/templates/$templateId"
              params={{ workspaceId, templateId: result.id }}
            >
              See the template
            </Link>
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function ImportPage() {
  const { workspaceId } = useParams({ from: '/w/$workspaceId/templates/import' });
  const queryClient = useQueryClient();
  const ids = { name: useId(), html: useId(), css: useId(), file: useId(), format: useId() };
  const [format, setFormat] = useState<Format>('html');
  const [name, setName] = useState('');
  const [html, setHtml] = useState('');
  const [css, setCss] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const chosen = FORMATS.find((one) => one.value === format) as (typeof FORMATS)[number];

  const run = useMutation({
    mutationFn: async (): Promise<ImportResult> => {
      const title = name.trim() || (file ? nameOfFile(file.name) : 'Imported');
      if (format === 'html') {
        const text = file && !html.trim() ? await file.text() : html;
        return templates.import(workspaceId, {
          name: title,
          format,
          source: css.trim() ? { html: text, css } : text,
        });
      }
      if (!file) throw new ApiError(0, 'no_file', 'Choose a file first.');
      if (format === 'pdfme') {
        let source: unknown;
        try {
          source = JSON.parse(await file.text());
        } catch {
          throw new ApiError(0, 'not_json', 'The file is not JSON.');
        }
        return templates.import(workspaceId, { name: title, format, source });
      }
      const pdf = await assets.upload(workspaceId, file);
      return templates.import(workspaceId, { name: title, format, assetId: pdf.id });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['templates', workspaceId] });
      void queryClient.invalidateQueries({ queryKey: ['assets', workspaceId] });
    },
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    run.mutate();
  };
  const ready = format === 'html' ? Boolean(html.trim() || file) : Boolean(file);

  return (
    <div className="mx-auto grid max-w-3xl gap-6 p-6">
      <div>
        <h1 className="text-xl font-semibold">Import a template</h1>
        <p className="text-sm text-fg-muted">
          The import becomes a new draft. Nothing is published until you publish it.
        </p>
      </div>
      {run.data ? (
        <>
          <Report workspaceId={workspaceId} result={run.data} />
          <Button
            variant="outline"
            className="w-fit"
            onClick={() => {
              run.reset();
              setHtml('');
              setCss('');
              setFile(null);
              setName('');
            }}
          >
            Import another
          </Button>
        </>
      ) : (
        <form onSubmit={submit} className="grid gap-4">
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm font-medium">What are you importing?</legend>
            <div className="flex flex-wrap gap-4">
              {FORMATS.map((one) => (
                <label key={one.value} className="flex items-center gap-2 text-sm">
                  <input
                    type="radio"
                    name={ids.format}
                    value={one.value}
                    checked={format === one.value}
                    onChange={() => {
                      setFormat(one.value);
                      setFile(null);
                      run.reset();
                    }}
                  />
                  {one.label}
                </label>
              ))}
            </div>
            <p className="text-sm text-fg-muted">{chosen.hint}</p>
          </fieldset>
          <div className="grid gap-1.5">
            <Label htmlFor={ids.name}>Template name</Label>
            <Input
              id={ids.name}
              maxLength={200}
              placeholder={file ? nameOfFile(file.name) : 'Imported'}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor={ids.file}>
              {format === 'html' ? 'HTML file (or paste below)' : 'File'}
            </Label>
            <div className="flex items-center gap-2">
              <FileUp aria-hidden className="size-4 text-fg-muted" />
              <input
                id={ids.file}
                type="file"
                accept={chosen.accept}
                className="text-sm"
                onChange={(event) => setFile(event.target.files?.[0] ?? null)}
              />
            </div>
          </div>
          {format === 'html' && (
            <>
              <div className="grid gap-1.5">
                <Label htmlFor={ids.html}>HTML</Label>
                <textarea
                  id={ids.html}
                  rows={12}
                  spellCheck={false}
                  className="rounded-md border bg-surface p-2 font-mono text-sm"
                  placeholder="<h1>Invoice {{number}}</h1>"
                  value={html}
                  onChange={(event) => setHtml(event.target.value)}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor={ids.css}>CSS (optional)</Label>
                <textarea
                  id={ids.css}
                  rows={5}
                  spellCheck={false}
                  className="rounded-md border bg-surface p-2 font-mono text-sm"
                  value={css}
                  onChange={(event) => setCss(event.target.value)}
                />
              </div>
            </>
          )}
          {run.isError && (
            <Alert variant="danger">
              <p>The import failed:</p>
              <ul className="list-disc pl-5">
                {importProblems(run.error).map((problem) => (
                  <li key={`${problem.code}-${problem.path ?? ''}-${problem.message}`}>
                    {problem.message}
                    {problem.path && <span className="font-mono"> ({problem.path})</span>}
                  </li>
                ))}
              </ul>
            </Alert>
          )}
          <div className="flex gap-2">
            <Button type="submit" disabled={!ready || run.isPending}>
              {run.isPending ? 'Importing…' : 'Import'}
            </Button>
            <Button asChild variant="ghost">
              <Link to="/w/$workspaceId/templates" params={{ workspaceId }}>
                Cancel
              </Link>
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}

export const Route = createLazyRoute('/w/$workspaceId/templates/import')({
  component: ImportPage,
});

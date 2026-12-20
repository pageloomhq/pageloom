// Publish with regression diffs (build item 4.11, adr/0162): before a new version is made, each of the
// draft's sample data sets is laid out with the published version and with the draft. The dialog lists what
// changed, draws the changed pages side by side with their differences, flags breaking data schema changes
// (a tick is needed to publish them) and says what a newer engine changes. A lazy chunk.
import type { JsonValue } from '@pageloom/core';
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  cn,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Label,
} from '@pageloom/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState } from 'react';
import { useFontFamilies } from '../editor/font-catalog';
import type { ComparedPage } from '../engine/protocol';
import { getEngine } from '../engine/shared';
import { locale, t } from '../i18n';
import { ApiError, assets, type Regression, templates, type VersionSummary } from '../lib/api';

type SetResult = Regression['sets'][number];
type Note = SetResult['newWarnings'][number];

/** The most changed pages drawn for one data set; the rest are listed. */
export const MOST_DRAWN = 6;

const pageCount = (count: number) =>
  t('publishDialog.pageCount', '{count, plural, one {# page} other {# pages}}', { count });

/** Page numbers in words: "page 2", "pages 1, 3 and 4". */
export function pagesText(pages: number[]): string {
  if (pages.length === 1) return t('publishDialog.onePage', 'page {page}', { page: pages[0] ?? 0 });
  return t('publishDialog.manyPages', 'pages {list}', {
    list: new Intl.ListFormat(locale(), { type: 'conjunction' }).format(pages.map(String)),
  });
}

/** What a data set's comparison says in one line. */
export function setSummary(set: SetResult): string {
  if (set.after.errors.length > 0)
    return t('publishDialog.cannotLayOutDraft', 'Cannot be laid out with the draft');
  if (!set.before) return pageCount(set.after.pages);
  if (set.changedPages.length === 0) return t('publishDialog.noChanges', 'No changes');
  const count =
    set.before.pages === set.after.pages
      ? pageCount(set.after.pages)
      : `${pageCount(set.before.pages)} → ${pageCount(set.after.pages)}`;
  return t(
    'publishDialog.summary',
    '{count}; {pages} {changes, plural, one {changes} other {change}}',
    {
      count,
      pages: pagesText(set.changedPages),
      changes: set.changedPages.length,
    },
  );
}

/** Each problem that stopped a publish; the design check's point to the editor's Check panel. */
export function PublishProblems({ error }: { error: unknown }) {
  if (!(error instanceof ApiError) || error.code !== 'TEMPLATE_NOT_PUBLISHABLE') return null;
  const problems = (error.details?.errors ?? []) as { code: string; message: string }[];
  if (problems.length === 0) return null;
  const design = problems.some((problem) => problem.code.startsWith('design.'));
  return (
    <>
      <ul className="mt-1 list-disc ps-5" data-testid="publish-problems">
        {[...new Set(problems.map((problem) => problem.message))].map((message) => (
          <li key={message}>{message}</li>
        ))}
      </ul>
      {design && (
        <p className="mt-1">
          {t(
            'publishDialog.theCheckPanelIn',
            'The Check panel in the editor shows where each one is.',
          )}
        </p>
      )}
    </>
  );
}

function Notes({ notes, tone, label }: { notes: Note[]; tone: string; label: string }) {
  if (notes.length === 0) return null;
  return (
    <div className="grid gap-1">
      <p className="text-sm font-medium">{label}</p>
      <ul className={cn('list-disc ps-5 text-sm', tone)}>
        {notes.map((note) => (
          <li key={`${note.code}|${note.path ?? ''}|${note.message}`} data-code={note.code}>
            {note.message}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** One bitmap drawn on a canvas at its CSS size (the bitmap is drawn at the device's pixel ratio). */
export function Bitmap({
  bitmap,
  label,
  ratio,
}: {
  bitmap: ImageBitmap;
  label: string;
  ratio: number;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
  }, [bitmap]);
  return (
    <canvas
      ref={ref}
      role="img"
      aria-label={label}
      className="border bg-white shadow-sm"
      style={{ width: bitmap.width / ratio, height: bitmap.height / ratio }}
    />
  );
}

const PAGE_SCALE = 0.55;

/** The changed pages of one data set, drawn by the studio's engine. */
function VisualDiff({
  set,
  data,
  published,
  draft,
}: {
  set: SetResult;
  data: JsonValue;
  published: { template: unknown; profile: string };
  draft: unknown;
}) {
  const [view, setView] = useState<'side' | 'diff'>('side');
  const [drawn, setDrawn] = useState<ComparedPage[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  const pages = set.changedPages.slice(0, MOST_DRAWN);
  const key = pages.join(',');
  // biome-ignore lint/correctness/useExhaustiveDependencies: drawn once per set and page list
  useEffect(() => {
    let live = true;
    let result: ComparedPage[] = [];
    getEngine()
      .compare(
        { template: published.template, data, profile: published.profile },
        { template: draft, data },
        pages,
        PAGE_SCALE * ratio,
      )
      .then(
        (reply) => {
          result = reply.pages;
          if (live) setDrawn(reply.pages);
          else for (const page of reply.pages) close(page);
        },
        (error: Error) => live && setFailed(error.message),
      );
    return () => {
      live = false;
      for (const page of result) close(page);
    };
  }, [key]);
  if (failed)
    return (
      <Alert variant="danger">
        {t('publishDialog.thePagesCouldNot', 'The pages could not be drawn: {failed}', { failed })}
      </Alert>
    );
  if (!drawn) {
    return (
      <p role="status" className="text-sm text-fg-muted">
        {t('publishDialog.drawing', 'Drawing {pages}…', { pages: pagesText(pages) })}
      </p>
    );
  }
  return (
    <div className="grid gap-3" data-testid={`visual-diff-${set.id}`}>
      <fieldset className="flex items-center gap-3 text-sm">
        <legend className="sr-only">{t('publishDialog.show', 'Show')}</legend>
        {(
          [
            ['side', t('publishDialog.sideBySide', 'Side by side')],
            ['diff', t('publishDialog.differences', 'Differences')],
          ] as const
        ).map(([value, label]) => (
          <label key={value} className="flex items-center gap-1.5">
            <input
              type="radio"
              name={`view-${set.id}`}
              checked={view === value}
              onChange={() => setView(value)}
            />
            {label}
          </label>
        ))}
      </fieldset>
      {drawn.map((page) => (
        <figure key={page.page} className="grid gap-1.5" data-page={page.page}>
          <figcaption className="text-sm font-medium">
            {t('publishDialog.page', 'Page {page}', { page: page.page })}
            <span className="font-normal text-fg-muted">
              {page.before && page.after
                ? ` · ${t('publishDialog.differs', '{share}% of the page differs', { share: (page.share * 100).toFixed(page.share < 0.001 ? 2 : 1) })}`
                : page.after
                  ? ` · ${t('publishDialog.newInDraft', 'new in the draft')}`
                  : ` · ${t('publishDialog.goneFromDraft', 'gone from the draft')}`}
            </span>
          </figcaption>
          {view === 'diff' && page.diff ? (
            <Bitmap
              bitmap={page.diff}
              ratio={ratio}
              label={t(
                'publishDialog.diffLabel',
                'Page {page}: the draft with the differences marked in red',
                { page: page.page },
              )}
            />
          ) : (
            <div className="flex flex-wrap gap-3">
              {(
                [
                  [t('publishDialog.published', 'Published'), page.before],
                  [t('publishDialog.draft', 'Draft'), page.after],
                ] as const
              ).map(([label, bitmap]) => (
                <div key={label} className="grid gap-1">
                  <span className="text-xs text-fg-muted">{label}</span>
                  {bitmap ? (
                    <Bitmap
                      bitmap={bitmap}
                      ratio={ratio}
                      label={`Page ${page.page}, ${label.toLowerCase()}`}
                    />
                  ) : (
                    <span className="grid h-24 w-40 place-items-center border border-dashed text-xs text-fg-muted">
                      {t('publishDialog.noPage', 'No page {page}', { page: page.page })}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </figure>
      ))}
      {set.changedPages.length > MOST_DRAWN && (
        <p className="text-sm text-fg-muted">
          {t('publishDialog.alsoChanged', 'Also changed: {pages}.', {
            pages: pagesText(set.changedPages.slice(MOST_DRAWN)),
          })}
        </p>
      )}
    </div>
  );
}

export function close(page: ComparedPage) {
  page.before?.close();
  page.after?.close();
  page.diff?.close();
}

function SetCard({
  set,
  data,
  published,
  draft,
}: {
  set: SetResult;
  data: JsonValue | undefined;
  published: { template: unknown; profile: string } | undefined;
  draft: unknown;
}) {
  const [open, setOpen] = useState(false);
  const heading = useId();
  const changed = set.changedPages.length > 0;
  return (
    <section
      aria-labelledby={heading}
      className="grid gap-2 rounded-md border p-3"
      data-set={set.id}
    >
      <div className="flex flex-wrap items-center gap-2">
        <h4 id={heading} className="font-medium">
          {set.name}
        </h4>
        {set.after.errors.length > 0 ? (
          <Badge variant="danger">{t('publishDialog.fails', 'Fails')}</Badge>
        ) : set.before && changed ? (
          <Badge variant="warning">{t('publishDialog.changed', 'Changed')}</Badge>
        ) : set.before ? (
          <Badge variant="success">{t('publishDialog.same', 'Same')}</Badge>
        ) : null}
        <span className="text-sm text-fg-muted" data-testid="set-summary">
          {setSummary(set)}
        </span>
        {changed && data !== undefined && published && set.before?.errors.length === 0 && (
          <Button size="sm" variant="outline" className="ms-auto" onClick={() => setOpen(!open)}>
            {open
              ? t('publishDialog.hideThePages', 'Hide the pages')
              : t('publishDialog.showThePages', 'Show the pages')}
          </Button>
        )}
      </div>
      {set.after.errors.length > 0 && (
        <ul className="list-disc ps-5 text-sm text-danger">
          {set.after.errors.map((error) => (
            <li key={`${error.code}|${error.path ?? ''}|${error.message}`} data-code={error.code}>
              {error.message}
            </li>
          ))}
        </ul>
      )}
      {set.before && set.before.errors.length > 0 && (
        <p className="text-sm text-fg-muted">
          {t(
            'publishDialog.cannotLayOut',
            'The published version cannot lay this data set out: {message}',
            { message: set.before.errors[0]?.message ?? '' },
          )}
        </p>
      )}
      <Notes
        notes={set.newWarnings}
        tone=""
        label={t('publishDialog.newWarnings', 'New warnings')}
      />
      <Notes
        notes={set.goneWarnings}
        tone="text-fg-muted"
        label={t('publishDialog.warningsGone', 'Warnings gone')}
      />
      {open && data !== undefined && published && (
        <VisualDiff set={set} data={data} published={published} draft={draft} />
      )}
    </section>
  );
}

export interface PublishDialogProps {
  workspaceId: string;
  templateId: string;
  open: boolean;
  onOpenChange(open: boolean): void;
  onPublished?(version: VersionSummary): void;
}

export default function PublishDialog({
  workspaceId,
  templateId,
  open,
  onOpenChange,
  onPublished,
}: PublishDialogProps) {
  const queryClient = useQueryClient();
  const [accepted, setAccepted] = useState(false);
  const acceptId = useId();
  // The worker draws with the workspace's fonts and pictures.
  useFontFamilies(workspaceId);
  useEffect(() => {
    getEngine().setAssets(assets.base(workspaceId));
  }, [workspaceId]);
  const report = useQuery({
    queryKey: ['templates', workspaceId, 'regression', templateId],
    queryFn: () => templates.regression(workspaceId, templateId),
    enabled: open,
    gcTime: 0,
    staleTime: 0,
    refetchOnWindowFocus: false,
  });
  const draft = useQuery({
    queryKey: ['templates', workspaceId, 'publish-draft', templateId, report.data?.draftRevision],
    queryFn: () => templates.get(workspaceId, templateId),
    enabled: open && report.data !== undefined,
    gcTime: 0,
  });
  const against = report.data?.against?.number;
  const published = useQuery({
    queryKey: ['templates', workspaceId, 'version', templateId, against],
    queryFn: () => templates.version(workspaceId, templateId, against as number),
    enabled: open && against !== undefined,
    staleTime: Number.POSITIVE_INFINITY,
  });
  const publish = useMutation({
    mutationFn: () => templates.publish(workspaceId, templateId, accepted),
    onSuccess: (version) => {
      void queryClient.invalidateQueries({ queryKey: ['templates', workspaceId] });
      onPublished?.(version);
      onOpenChange(false);
    },
  });
  useEffect(() => {
    if (!open) {
      setAccepted(false);
      publish.reset();
    }
  }, [open, publish.reset]);

  const data = report.data;
  const breaking = data?.schema.breaking ?? false;
  const doc = draft.data?.draft as
    | { sampleData?: JsonValue; sampleSets?: { id: string; data: JsonValue }[] }
    | undefined;
  const dataOf = (id: string): JsonValue | undefined =>
    !doc
      ? undefined
      : id === 'sample'
        ? (doc.sampleData ?? {})
        : doc.sampleSets?.find((set) => set.id === id)?.data;
  const changedSets = (data?.sets ?? []).filter(
    (set) => set.changedPages.length > 0 || set.after.errors.length > 0,
  );
  const next = (against ?? 0) + 1;
  const refused =
    publish.error instanceof ApiError && publish.error.code === 'SCHEMA_BREAKING'
      ? t(
          'publishDialog.theDataSchemaChanged',
          'The data schema changed since this check. Close and publish again to see the changes.',
        )
      : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] max-w-4xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {t('publishDialog.publishVersion', 'Publish version {next}', { next })}
          </DialogTitle>
          <DialogDescription>
            {data && !data.against
              ? t(
                  'publishDialog.nothingIsPublishedYet',
                  'Nothing is published yet, so there is nothing to compare. Each sample data set is laid out once to check it.',
                )
              : t(
                  'publishDialog.eachSampleDataSet',
                  'Each sample data set is laid out with the published version and with this draft.',
                )}
          </DialogDescription>
        </DialogHeader>

        {report.isPending && (
          <p role="status" className="text-sm text-fg-muted">
            {t('publishDialog.layingOutEachSample', 'Laying out each sample data set…')}
          </p>
        )}
        {report.isError && (
          <Alert variant="danger">
            {t(
              'publishDialog.comparisonFailed',
              'The comparison failed: {message}. You can still publish.',
              { message: (report.error as Error).message },
            )}
          </Alert>
        )}

        {data && (
          <div className="grid gap-4" data-testid="regression">
            {data.against && (
              <p className="text-sm" data-testid="regression-summary">
                {changedSets.length === 0
                  ? t(
                      'publishDialog.comparedNone',
                      'Compared with version {version}: no changes in {sets, plural, one {# data set} other {# data sets}}.',
                      { version: data.against.number, sets: data.sets.length },
                    )
                  : t(
                      'publishDialog.comparedSome',
                      'Compared with version {version}: {changed} of {sets, plural, one {# data set} other {# data sets}} {changed, plural, one {changes} other {change}}.',
                      {
                        version: data.against.number,
                        sets: data.sets.length,
                        changed: changedSets.length,
                      },
                    )}
              </p>
            )}

            {data.engine.notes.length > 0 && (
              <section aria-labelledby="engine-notes" className="grid gap-1.5">
                <h3 id="engine-notes" className="font-medium">
                  {t('publishDialog.engineNotes', 'Engine notes')}
                </h3>
                <ul className="list-disc ps-5 text-sm" data-testid="engine-notes">
                  {data.engine.notes.map((note) => (
                    <li key={note}>{note}</li>
                  ))}
                </ul>
                {data.engine.sets.some((set) => set.changedPages.length > 0) && (
                  <p className="text-sm text-fg-muted">
                    {t('publishDialog.engineAlone', 'The newer engine alone changes {pages}.', {
                      pages: data.engine.sets
                        .filter((set) => set.changedPages.length > 0)
                        .map((set) =>
                          t('publishDialog.pagesOf', '{pages} of {name}', {
                            pages: pagesText(set.changedPages),
                            name: set.name,
                          }),
                        )
                        .join('; '),
                    })}
                  </p>
                )}
              </section>
            )}

            {data.schema.changes.length > 0 && (
              <section aria-labelledby="schema-changes" className="grid gap-1.5">
                <h3 id="schema-changes" className="font-medium">
                  {t('publishDialog.dataSchemaChanges', 'Data schema changes')}
                </h3>
                <ul className="grid gap-1 text-sm" data-testid="schema-changes">
                  {data.schema.changes.map((change) => (
                    <li
                      key={`${change.code}|${change.path}|${change.message}`}
                      className="flex items-start gap-2"
                    >
                      {change.breaking ? (
                        <Badge variant="danger">{t('publishDialog.breaking', 'Breaking')}</Badge>
                      ) : (
                        <Badge variant="outline">{t('publishDialog.safe', 'Safe')}</Badge>
                      )}
                      <span>{change.message}</span>
                    </li>
                  ))}
                </ul>
                {breaking && (
                  <div className="flex items-start gap-2 rounded-md bg-danger/10 p-2 text-sm">
                    <Checkbox
                      id={acceptId}
                      checked={accepted}
                      onCheckedChange={(value) => setAccepted(value === true)}
                      className="mt-0.5"
                    />
                    <Label htmlFor={acceptId} className="font-normal">
                      {t(
                        'publishDialog.iUnderstandThatData',
                        'I understand that data sent to the version in use may be refused by this one, so callers may need to change what they send before it is deployed.',
                      )}
                    </Label>
                  </div>
                )}
              </section>
            )}

            <section aria-labelledby="data-sets" className="grid gap-2">
              <h3 id="data-sets" className="font-medium">
                {t('publishDialog.dataSets', 'Data sets')}
              </h3>
              {data.sets.map((set) => (
                <SetCard
                  key={set.id}
                  set={set}
                  data={dataOf(set.id)}
                  published={
                    published.data && data.against
                      ? { template: published.data.template, profile: data.against.profile }
                      : undefined
                  }
                  draft={draft.data?.draft}
                />
              ))}
            </section>
          </div>
        )}

        {publish.isError && (
          <Alert variant="danger">
            {refused ??
              (publish.error instanceof ApiError
                ? publish.error.message
                : t('publishDialog.somethingWentWrong', 'Something went wrong.'))}
            <PublishProblems error={publish.error} />
          </Alert>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t('publishDialog.cancel', 'Cancel')}
          </Button>
          <Button
            onClick={() => publish.mutate()}
            disabled={publish.isPending || report.isPending || (breaking && !accepted)}
          >
            {t('publishDialog.publishVersion2', 'Publish version {next}', { next })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

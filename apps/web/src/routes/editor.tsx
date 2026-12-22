// The designer (build item 4.3, docs/design/editor.md): page in the middle, Add, Outline and Data on the
// left, Properties and page setup on the right. Document and design mode are two views of one template.
import type { TemplateDocument } from '@pageloom/core';
import { Badge, Button, cn } from '@pageloom/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createLazyRoute, Link, useParams } from '@tanstack/react-router';
import { ChevronLeft, Redo2, Undo2, ZoomIn, ZoomOut } from 'lucide-react';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import {
  Announcer,
  announce,
  blockKey,
  cycleRegion,
  focusToolbar,
  TextMirror,
  useRovingToolbar,
} from '../editor/a11y';
import { setPasteWorkspace } from '../editor/clipboard';
import { useDesignCheck } from '../editor/design-check';
import { nudgeKey } from '../editor/design-tools';
import { useEmbedding } from '../editor/embedding';
import { FindBar, openFind, openWordCount, WordCount } from '../editor/find-bar';
import { formatShortcut } from '../editor/format';
import { FormatBar } from '../editor/format-bar';
import { LeftPanel } from '../editor/left-panel';
import { LinkPasteDialog } from '../editor/link-paste';
import { useLivePeople } from '../editor/live-people';
import { Pages, useLayout } from '../editor/pages';
import { Popups } from '../editor/popups';
import { RightPanel, removeSelected } from '../editor/right-panel';
import { enterRunningHere, leaveRunning, useRunning } from '../editor/running';
import { RunningBar } from '../editor/running-bar';
import { SpellBar, SpellToggle } from '../editor/spell-bar';
import { type Mode, useEditor } from '../editor/store';
import { getEngine } from '../engine/shared';

const PublishDialog = lazy(() => import('./publish-dialog'));
const FormulaBlockDialog = lazy(() =>
  import('../editor/formula-editor').then((module) => ({ default: module.FormulaBlockDialog })),
);

import { FeedbackButton } from '../feedback-button';
import { t } from '../i18n';
import { ApiError, assets, templates } from '../lib/api';
import { sessionQuery, workspacesQuery } from '../lib/queries';

/** Saves this long after the last change. */
const SAVE_AFTER = 800;

function useAutosave(workspaceId: string, templateId: string) {
  const version = useEditor((state) => state.version);
  const save = useEditor((state) => state.save);
  const suggesting = useEditor((state) => state.suggesting);
  const saveHere = useEditor((state) => state.saveHere);
  const queryClient = useQueryClient();
  const embedding = useEmbedding();
  const busy = useRef(false);
  // Viewers cannot save the draft: their changes become a suggestion (adr/0184).
  const role = useQuery(workspacesQuery).data?.find((w) => w.id === workspaceId)?.role;
  useEffect(() => {
    useEditor.getState().setSuggesting(role === 'viewer');
  }, [role]);
  useEffect(() => {
    const state = useEditor.getState();
    if (
      suggesting ||
      !saveHere ||
      version === state.savedVersion ||
      busy.current ||
      save.state === 'conflict'
    )
      return;
    const timer = setTimeout(async () => {
      const { template, revision } = useEditor.getState();
      if (!template) return;
      busy.current = true;
      useEditor.getState().setSave({ state: 'saving' });
      try {
        const saved = await templates.saveDraft(workspaceId, templateId, template, revision);
        useEditor.getState().saved(saved.revision, version);
        embedding?.onSaved(saved.revision);
        void queryClient.invalidateQueries({ queryKey: ['templates', workspaceId] });
      } catch (error) {
        useEditor
          .getState()
          .setSave(
            error instanceof ApiError && error.code === 'DRAFT_CHANGED'
              ? { state: 'conflict' }
              : { state: 'failed', message: (error as Error).message },
          );
      } finally {
        busy.current = false;
      }
    }, SAVE_AFTER);
    return () => clearTimeout(timer);
  }, [version, save.state, suggesting, saveHere, workspaceId, templateId, queryClient, embedding]);

  // Warn before leaving with changes not yet saved.
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      const { version: now, savedVersion } = useEditor.getState();
      if (now !== savedVersion) event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);
}

/** Editing live with everyone else who has the template open (adr/0196); not when embedded. */
function useLive(workspaceId: string, templateId: string, ready: boolean) {
  const embedded = useEmbedding() !== null;
  const me = useQuery({ ...sessionQuery, enabled: !embedded }).data?.user;
  const role = useQuery({ ...workspacesQuery, enabled: !embedded }).data?.find(
    (w) => w.id === workspaceId,
  )?.role;
  useEffect(() => {
    if (embedded || !ready || !me || !role || typeof WebSocket === 'undefined') return;
    let stop: (() => void) | undefined;
    let gone = false;
    void import('../editor/live').then(({ startLive }) => {
      if (gone) return;
      stop = startLive({
        workspaceId,
        templateId,
        me: { id: me.id, name: me.name },
        canEdit: role !== 'viewer',
      });
    });
    return () => {
      gone = true;
      stop?.();
    };
  }, [embedded, ready, me, role, workspaceId, templateId]);
}

/** Everyone with the template open, as coloured initials. */
function LivePeople() {
  const people = useLivePeople((state) => state.people);
  if (people.length < 2) return null;
  return (
    <ul
      className="flex -space-x-1"
      aria-label={t('ed.editor.editingNow', '{count} people editing', { count: people.length })}
      data-testid="live-people"
    >
      {people.map((person) => (
        <li
          key={person.key}
          title={person.self ? t('ed.editor.you', 'You') : person.name}
          className="grid size-6 place-items-center rounded-full border-2 border-surface text-[10px] font-semibold text-white"
          style={{ background: person.color }}
        >
          {person.name.slice(0, 1).toUpperCase()}
        </li>
      ))}
    </ul>
  );
}

function SaveState() {
  const save = useEditor((state) => state.save);
  const dirty = useEditor((state) => state.version !== state.savedVersion);
  const suggesting = useEditor((state) => state.suggesting);
  if (suggesting) return <Badge variant="outline">{t('ed.editor.suggesting', 'Suggesting')}</Badge>;
  if (save.state === 'conflict')
    return <Badge variant="danger">{t('ed.editor.changedElsewhere', 'Changed elsewhere')}</Badge>;
  if (save.state === 'failed')
    return <Badge variant="danger">{t('ed.editor.notSaved', 'Not saved')}</Badge>;
  if (save.state === 'saving' || dirty)
    return <Badge variant="outline">{t('ed.editor.saving', 'Saving…')}</Badge>;
  return <Badge variant="outline">{t('ed.editor.saved', 'Saved')}</Badge>;
}

function useShortcuts() {
  const chord = useRef(0);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        target?.isContentEditable;
      const { undo, redo, zoomIn, zoomOut, select, selection } = useEditor.getState();
      const mod = event.ctrlKey || event.metaKey;
      // The page's own text input takes undo from here: its edits are the template's.
      const ours = target instanceof HTMLElement && target.dataset.editorInput !== undefined;
      const running = useRunning.getState().running !== null;
      if (chord.current && Date.now() - chord.current < 2000 && !mod) {
        // Ctrl+Alt+O, then H for the header or F for the footer.
        chord.current = 0;
        const key = event.key.toLowerCase();
        if (key === 'h' || key === 'f') {
          event.preventDefault();
          enterRunningHere(key === 'h' ? 'header' : 'footer');
          return;
        }
      }
      if (mod && event.altKey && event.key.toLowerCase() === 'o') {
        event.preventDefault();
        chord.current = Date.now();
      } else if (event.key === 'F6') {
        // Between the editor's regions: top bar, formatting, left panel, pages (the text), right panel.
        event.preventDefault();
        cycleRegion(event.shiftKey ? -1 : 1);
      } else if (mod && !event.altKey && event.key.toLowerCase() === 'f' && !event.shiftKey) {
        event.preventDefault();
        openFind(false);
      } else if (mod && !event.altKey && event.key.toLowerCase() === 'h' && !event.shiftKey) {
        event.preventDefault();
        openFind(true);
      } else if (mod && event.shiftKey && event.key.toLowerCase() === 'c' && !event.altKey) {
        event.preventDefault();
        openWordCount();
      } else if (event.key === 'F10' && event.altKey) {
        event.preventDefault();
        focusToolbar();
      } else if (mod && event.key.toLowerCase() === 'z' && (!typing || ours)) {
        event.preventDefault();
        if (event.shiftKey) {
          redo();
          announce(t('ed.editor.redone', 'Redone'));
        } else {
          undo();
          announce(t('ed.editor.undone', 'Undone'));
        }
      } else if (mod && event.key.toLowerCase() === 'y' && (!typing || ours)) {
        event.preventDefault();
        redo();
        announce(t('ed.editor.redone', 'Redone'));
      } else if ((!typing || ours) && !mod && !running && (nudgeKey(event) || blockKey(event))) {
        event.preventDefault();
      } else if (mod && (event.key === '=' || event.key === '+')) {
        event.preventDefault();
        zoomIn();
      } else if (mod && event.key === '-') {
        event.preventDefault();
        zoomOut();
      } else if (!typing && selection && formatShortcut(event)) {
        event.preventDefault();
      } else if (
        !typing &&
        !running &&
        selection &&
        (event.key === 'Delete' || event.key === 'Backspace')
      ) {
        event.preventDefault();
        removeSelected();
      } else if (!typing && event.key === 'Escape') {
        if (running) leaveRunning();
        else select(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

const MODES: { value: Mode; label: string }[] = [
  { value: 'document', label: t('ed.editor.document', 'Document') },
  { value: 'design', label: t('ed.editor.design', 'Design') },
];

/** Document or Design: a view only. A radio group (it switches the view, it has no panels of its own). */
function ModeSwitch({ mode, setMode }: { mode: Mode; setMode: (mode: Mode) => void }) {
  const onKey = (event: React.KeyboardEvent) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const at = MODES.findIndex((item) => item.value === mode);
    const next = MODES[(at + (event.key === 'ArrowRight' ? 1 : MODES.length - 1)) % MODES.length];
    if (!next) return;
    setMode(next.value);
    (
      event.currentTarget.querySelector(`[data-mode="${next.value}"]`) as HTMLElement | null
    )?.focus();
  };
  return (
    <div
      role="radiogroup"
      aria-label={t('ed.editor.editingMode', 'Editing mode')}
      className="inline-flex h-8 items-center gap-1 rounded-md bg-surface-muted p-1"
      onKeyDown={onKey}
    >
      {MODES.map((item) => (
        // biome-ignore lint/a11y/useSemanticElements: a segmented switch; ARIA radio buttons keep its look and arrow keys
        <button
          key={item.value}
          type="button"
          role="radio"
          aria-checked={mode === item.value}
          tabIndex={mode === item.value ? 0 : -1}
          data-mode={item.value}
          onClick={() => setMode(item.value)}
          className={cn(
            'inline-flex h-6 items-center rounded-sm px-2 text-sm font-medium text-fg-muted',
            mode === item.value && 'bg-surface text-fg shadow-sm',
          )}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}

function Toolbar({
  name,
  workspaceId,
  templateId,
}: {
  name: string;
  workspaceId: string;
  templateId: string;
}) {
  const mode = useEditor((state) => state.mode);
  const zoom = useEditor((state) => state.zoom);
  const canUndo = useEditor((state) => state.past.length > 0);
  const canRedo = useEditor((state) => state.future.length > 0);
  const { setMode, undo, redo, zoomIn, zoomOut } = useEditor.getState();
  const saved = useEditor((state) => state.save.state === 'saved');
  const [publishing, setPublishing] = useState(false);
  const [published, setPublished] = useState<number | null>(null);
  // Embedded, the partner's page owns navigation and publishing (adr/0194).
  const embedded = useEmbedding() !== null;
  return (
    <header
      className="flex items-center gap-2 border-b bg-surface px-3 py-1.5"
      data-region="editor-top"
    >
      {!embedded && (
        <Link
          to="/w/$workspaceId/templates/$templateId"
          params={{ workspaceId, templateId }}
          className="flex items-center gap-1 text-sm text-fg-muted hover:text-fg"
          aria-label={t('ed.editor.backToTheTemplate', 'Back to the template')}
        >
          <ChevronLeft className="size-4 rtl:-scale-x-100" aria-hidden />
        </Link>
      )}
      <h1 className="max-w-64 truncate font-medium">{name}</h1>
      <SaveState />
      <LivePeople />
      <span className="mx-1 h-5 w-px bg-border" />
      <Button
        variant="ghost"
        size="icon"
        aria-label={t('ed.editor.undo', 'Undo')}
        onClick={undo}
        disabled={!canUndo}
      >
        <Undo2 />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        aria-label={t('ed.editor.redo', 'Redo')}
        onClick={redo}
        disabled={!canRedo}
      >
        <Redo2 />
      </Button>
      <span className="flex-1" />
      <ModeSwitch mode={mode} setMode={setMode} />
      <span className="flex-1" />
      <SpellToggle />
      <WordCount />
      <Button
        variant="ghost"
        size="icon"
        aria-label={t('ed.editor.zoomOut', 'Zoom out')}
        onClick={zoomOut}
      >
        <ZoomOut />
      </Button>
      <span className="w-12 text-center text-sm tabular-nums" aria-live="polite">
        {Math.round(zoom * 100)} %
      </span>
      <Button
        variant="ghost"
        size="icon"
        aria-label={t('ed.editor.zoomIn', 'Zoom in')}
        onClick={zoomIn}
      >
        <ZoomIn />
      </Button>
      {!embedded && <FeedbackButton workspaceId={workspaceId} />}
      <span className="mx-1 h-5 w-px bg-border" />
      {published !== null && (
        <span className="text-sm text-fg-muted" data-testid="published-version">
          {t('ed.editor.versionPublished', 'Version {published} published', { published })}
        </span>
      )}
      {/* The comparison is of the saved draft, so it waits for the save. */}
      {!embedded && (
        <Button
          size="sm"
          onClick={() => setPublishing(true)}
          disabled={!saved}
          title={
            saved
              ? undefined
              : t('ed.editor.publishingWaitsUntilThe', 'Publishing waits until the draft is saved.')
          }
        >
          {t('ed.editor.publish', 'Publish')}
        </Button>
      )}
      {publishing && (
        <Suspense fallback={null}>
          <PublishDialog
            workspaceId={workspaceId}
            templateId={templateId}
            open={publishing}
            onOpenChange={setPublishing}
            onPublished={(version) => {
              setPublished(version.number);
              announce(
                t('ed.editor.publishedVersion', 'Published version {number}.', {
                  number: version.number,
                }),
              );
            }}
          />
        </Suspense>
      )}
    </header>
  );
}

function Problem() {
  const problem = useEditor((state) => state.problem);
  const save = useEditor((state) => state.save);
  if (save.state === 'conflict') {
    return (
      <div
        role="alert"
        className="flex items-center gap-3 border-b bg-warning/15 px-3 py-2 text-sm"
      >
        {t(
          'ed.editor.someoneElseSavedThis',
          'Someone else saved this draft since you opened it. Your latest changes are not saved.',
        )}
        <Button size="sm" variant="outline" onClick={() => window.location.reload()}>
          {t('ed.editor.loadTheirVersion', 'Load their version')}
        </Button>
      </div>
    );
  }
  if (save.state === 'failed') {
    return (
      <div role="alert" className="border-b bg-danger/10 px-3 py-2 text-sm">
        {t('ed.editor.savingFailed', 'Saving failed: {message}', { message: save.message })}
      </div>
    );
  }
  if (!problem) return null;
  return (
    <div role="status" className="border-b bg-warning/15 px-3 py-2 text-sm">
      {problem}
    </div>
  );
}

/** The designer for one template; the studio's route and the embedded page (adr/0194) both use it. */
export function TemplateEditor({
  workspaceId,
  templateId,
}: {
  workspaceId: string;
  templateId: string;
}) {
  const detail = useQuery({
    queryKey: ['templates', workspaceId, templateId],
    queryFn: () => templates.get(workspaceId, templateId),
    staleTime: Number.POSITIVE_INFINITY,
    refetchOnWindowFocus: false,
  });
  const loadedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!detail.data || loadedFor.current === templateId) return;
    loadedFor.current = templateId;
    useRunning.setState({ running: null });
    useEditor.getState().load(detail.data.draft as TemplateDocument, detail.data.draftRevision);
  }, [detail.data, templateId]);
  const ready = useEditor((state) => state.template !== null) && loadedFor.current === templateId;
  const section = useEditor((state) => state.section);
  const formulaBlock = useEditor((state) => state.formulaBlock);
  const sectionIndex = useEditor((state) =>
    Math.max(0, state.template?.sections.findIndex((s) => s.id === section) ?? 0),
  );
  // Pictures in the template load from the workspace's assets.
  useEffect(() => {
    getEngine().setAssets(assets.base(workspaceId));
    setPasteWorkspace(workspaceId);
    return () => setPasteWorkspace(null);
  }, [workspaceId]);
  const { layout, error } = useLayout();
  useAutosave(workspaceId, templateId);
  useLive(workspaceId, templateId, ready);
  useDesignCheck(workspaceId);
  useShortcuts();
  useRovingToolbar();

  if (detail.isError) {
    return (
      <p role="alert" className="p-6 text-danger">
        The template could not be opened: {(detail.error as Error).message}
      </p>
    );
  }
  if (!detail.data || !ready)
    return (
      <p className="p-6 text-fg-muted">
        {t('ed.editor.openingTheTemplate', 'Opening the template…')}
      </p>
    );
  const page = layout?.pages.find((p) => p.section === sectionIndex) ?? null;
  return (
    <div className="flex h-dvh flex-col">
      <Toolbar name={detail.data.name} workspaceId={workspaceId} templateId={templateId} />
      <FormatBar workspaceId={workspaceId} />
      <RunningBar />
      <Problem />
      <Popups />
      <LinkPasteDialog workspaceId={workspaceId} />
      {formulaBlock && (
        <Suspense fallback={null}>
          <FormulaBlockDialog />
        </Suspense>
      )}
      <Announcer />
      <TextMirror />
      <div className="grid min-h-0 flex-1 grid-cols-[16rem_1fr_18rem]">
        <LeftPanel />
        <main
          className="relative flex min-h-0 min-w-0 flex-col"
          data-region="Pages"
          aria-label={t('ed.editor.pages', 'Pages')}
        >
          <FindBar />
          <SpellBar />
          <Pages layout={layout} error={error} />
        </main>
        <RightPanel
          pageSize={page ? { width: page.width, height: page.height } : null}
          pages={layout?.pages ?? []}
          workspaceId={workspaceId}
          templateId={templateId}
        />
      </div>
    </div>
  );
}

function Editor() {
  const { workspaceId, templateId } = useParams({ strict: false }) as {
    workspaceId: string;
    templateId: string;
  };
  return <TemplateEditor workspaceId={workspaceId} templateId={templateId} />;
}

export const Route = createLazyRoute('/w/$workspaceId/templates/$templateId/edit')({
  component: Editor,
});

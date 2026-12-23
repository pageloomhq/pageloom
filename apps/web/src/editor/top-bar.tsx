// The editor's top: the template's name with its save state, the menus, the view switch, round buttons for
// the tools beside the page, and Publish. Under it, beside the format bar, undo, redo and zoom.
import {
  Badge,
  Button,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@pageloom/ui';
import { Link } from '@tanstack/react-router';
import {
  ChevronDown,
  CloudCheck,
  CloudUpload,
  FileText,
  type LucideIcon,
  MessageSquarePlus,
  MessagesSquare,
  Redo2,
  Send,
  Sparkles,
  Undo2,
} from 'lucide-react';
import { lazy, Suspense, useState } from 'react';
import { FeedbackButton } from '../feedback-button';
import { t } from '../i18n';
import { announce } from './a11y';
import { useEmbedding } from './embedding';
import { useLivePeople } from './live-people';
import { SpellToggle } from './spell-bar';
import { type Mode, type RightTab, useEditor, ZOOMS } from './store';
import { fitWidth } from './use-zoom';

const PublishDialog = lazy(() => import('../routes/publish-dialog'));
const MenuBar = lazy(() => import('./menu-bar'));

const ROUND = 'size-9 rounded-full border bg-surface';

/** Everyone with the template open, as coloured initials. */
function LivePeople() {
  const people = useLivePeople((state) => state.people);
  if (people.length < 2) return null;
  return (
    <ul
      className="flex -space-x-2"
      aria-label={t('ed.editor.editingNow', '{count} people editing', { count: people.length })}
      data-testid="live-people"
    >
      {people.map((person) => (
        <li
          key={person.key}
          title={person.self ? t('ed.editor.you', 'You') : person.name}
          className="grid size-9 place-items-center rounded-full border-2 border-surface text-sm font-semibold text-white"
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
  const quiet = (Icon: LucideIcon, text: string) => (
    <span className="inline-flex shrink-0 items-center gap-1.5 text-xs text-fg-muted">
      <Icon className="size-4" aria-hidden />
      <span>{text}</span>
    </span>
  );
  if (suggesting) return quiet(MessageSquarePlus, t('ed.editor.suggesting', 'Suggesting'));
  if (save.state === 'conflict')
    return <Badge variant="danger">{t('ed.editor.changedElsewhere', 'Changed elsewhere')}</Badge>;
  if (save.state === 'failed')
    return <Badge variant="danger">{t('ed.editor.notSaved', 'Not saved')}</Badge>;
  if (save.state === 'saving' || dirty) return quiet(CloudUpload, t('ed.editor.saving', 'Saving…'));
  return quiet(CloudCheck, t('ed.editor.saved', 'Saved'));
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
      className="inline-flex h-9 items-center gap-1 rounded-full bg-fg/6 p-1"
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
            'inline-flex h-7 items-center rounded-full px-3 text-sm font-medium text-fg-muted transition-colors duration-(--pl-duration-fast) hover:text-fg',
            mode === item.value && 'bg-surface text-fg shadow-sm',
          )}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}

/** Opens a tab of the right panel; pressed while it is the one on show. */
function PanelButton({
  tab,
  label,
  icon: Icon,
}: {
  tab: RightTab;
  label: string;
  icon: LucideIcon;
}) {
  const open = useEditor((state) => state.rightTab === tab);
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={label}
      title={label}
      aria-pressed={open}
      className={cn(ROUND, open && 'border-primary/40 bg-primary/10 text-primary')}
      onClick={() => useEditor.getState().setRightTab(open ? 'properties' : tab)}
    >
      <Icon />
    </Button>
  );
}

export function TopBar({
  name,
  workspaceId,
  templateId,
}: {
  name: string;
  workspaceId: string;
  templateId: string;
}) {
  const mode = useEditor((state) => state.mode);
  const setMode = useEditor((state) => state.setMode);
  const saved = useEditor((state) => state.save.state === 'saved');
  const [publishing, setPublishing] = useState(false);
  const [published, setPublished] = useState<number | null>(null);
  // Embedded, the partner's page owns navigation and publishing (adr/0194).
  const embedded = useEmbedding() !== null;
  return (
    <header className="flex items-center gap-3 px-4 py-2" data-region="editor-top">
      {!embedded && (
        <Link
          to="/w/$workspaceId/templates/$templateId"
          params={{ workspaceId, templateId }}
          className="grid h-11 w-9 shrink-0 place-items-center rounded-md bg-primary text-primary-fg transition-colors duration-(--pl-duration-fast) hover:bg-primary/90"
          aria-label={t('ed.editor.backToTheTemplate', 'Back to the template')}
          title={t('ed.editor.backToTheTemplate', 'Back to the template')}
        >
          <FileText className="size-5" aria-hidden />
        </Link>
      )}
      <div className="min-w-0">
        <div className="flex h-7 items-center gap-3">
          <h1 className="max-w-96 truncate text-lg font-semibold tracking-tight">{name}</h1>
          <SaveState />
        </div>
        {/* The menus' height is kept while they load. */}
        <div className="h-6">
          <Suspense fallback={null}>
            <MenuBar
              workspaceId={workspaceId}
              templateId={templateId}
              saved={saved}
              onPublish={() => setPublishing(true)}
            />
          </Suspense>
        </div>
      </div>
      <span className="flex-1" />
      <ModeSwitch mode={mode} setMode={setMode} />
      <span className="flex-1" />
      {published !== null && (
        <span className="text-sm text-fg-muted" data-testid="published-version">
          {t('ed.editor.versionPublished', 'Version {published} published', { published })}
        </span>
      )}
      <LivePeople />
      <SpellToggle className={ROUND} />
      {!embedded && (
        <>
          <PanelButton
            tab="assistant"
            label={t('ed.rightPanel.assistant', 'Assistant')}
            icon={Sparkles}
          />
          <PanelButton
            tab="comments"
            label={t('ed.rightPanel.review', 'Review')}
            icon={MessagesSquare}
          />
          <FeedbackButton workspaceId={workspaceId} className={ROUND} />
          {/* The comparison is of the saved draft, so it waits for the save. */}
          <Button
            className="h-9 rounded-full px-5"
            onClick={() => setPublishing(true)}
            disabled={!saved}
            title={
              saved
                ? undefined
                : t(
                    'ed.editor.publishingWaitsUntilThe',
                    'Publishing waits until the draft is saved.',
                  )
            }
          >
            <Send className="rtl:-scale-x-100" aria-hidden /> {t('ed.editor.publish', 'Publish')}
          </Button>
        </>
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

/** Undo, redo and the zoom, at the start of the format bar's row. */
export function HistoryTools() {
  const zoom = useEditor((state) => state.zoom);
  const canUndo = useEditor((state) => state.past.length > 0);
  const canRedo = useEditor((state) => state.future.length > 0);
  const { undo, redo, setZoom } = useEditor.getState();
  const percent = (value: number) => `${Math.round(value * 100)}%`;
  return (
    <div className="flex shrink-0 items-center gap-0.5">
      <Button
        variant="ghost"
        size="icon"
        className="size-7"
        aria-label={t('ed.editor.undo', 'Undo')}
        title={t('ed.editor.undo', 'Undo')}
        onClick={undo}
        disabled={!canUndo}
      >
        <Undo2 />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        className="size-7"
        aria-label={t('ed.editor.redo', 'Redo')}
        title={t('ed.editor.redo', 'Redo')}
        onClick={redo}
        disabled={!canRedo}
      >
        <Redo2 />
      </Button>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="sm" className="mx-1 gap-1 rounded-full tabular-nums">
            <span className="sr-only">{t('ed.menu.zoom', 'Zoom:')} </span>
            {percent(zoom)}
            <ChevronDown aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent className="min-w-28">
          <DropdownMenuRadioGroup
            value={String(zoom)}
            onValueChange={(value) => setZoom(Number(value))}
          >
            {ZOOMS.map((value) => (
              <DropdownMenuRadioItem key={value} value={String(value)}>
                {percent(value)}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => fitWidth()}>
            {t('ed.menu.fitWidth', 'Fit width')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <span className="mx-1 h-5 w-px bg-border" aria-hidden />
    </div>
  );
}

import {
  Alert,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
} from '@pageloom/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams, useSearch } from '@tanstack/react-router';
import { FileUp, Folder, FolderOpen, LayoutGrid, Pencil, Plus, Rows3, Search } from 'lucide-react';
import { type FormEvent, lazy, Suspense, useEffect, useRef, useState } from 'react';
import { t } from '../i18n';
import { ApiError, type TemplateSummary, templates } from '../lib/api';
import { folderTree, parseTags } from '../lib/format';

const StarterGallery = lazy(() => import('./starter-gallery'));
const TemplateList = lazy(() => import('./template-list'));
const Onboarding = lazy(() => import('./onboarding'));

/** Name, folder and tags of a new template or one being changed. */
function TemplateForm({
  initial,
  submitLabel,
  pending,
  error,
  onSubmit,
  nameHint,
}: {
  initial: { name: string; folder: string; tags: string[] };
  submitLabel: string;
  pending: boolean;
  error: unknown;
  onSubmit(value: { name: string; folder: string; tags: string[] }): void;
  /** A name to fill in while the user has not typed one of their own (a starter's). */
  nameHint?: string;
}) {
  const [name, setName] = useState(initial.name);
  const lastHint = useRef(nameHint ?? '');
  useEffect(() => {
    if (nameHint === undefined) return;
    setName((current) => (current === '' || current === lastHint.current ? nameHint : current));
    lastHint.current = nameHint;
  }, [nameHint]);
  const [folder, setFolder] = useState(initial.folder);
  const [tags, setTags] = useState(initial.tags.join(', '));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSubmit({
      name: name.trim(),
      folder: folder
        .split('/')
        .map((part) => part.trim())
        .filter(Boolean)
        .join('/'),
      tags: parseTags(tags),
    });
  };
  return (
    <form className="grid gap-3" onSubmit={submit}>
      <div className="grid gap-1.5">
        <Label htmlFor="template-name">{t('templates.name', 'Name')}</Label>
        <Input
          id="template-name"
          required
          maxLength={200}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="template-folder">{t('templates.folder', 'Folder')}</Label>
        <Input
          id="template-folder"
          placeholder={t('templates.financeInvoices', 'Finance/Invoices')}
          aria-describedby="folder-hint"
          value={folder}
          onChange={(e) => setFolder(e.target.value)}
        />
        <p id="folder-hint" className="text-xs text-fg-muted">
          {t(
            'templates.leaveEmptyForThe',
            'Leave empty for the top. Use / for folders inside folders.',
          )}
        </p>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="template-tags">{t('templates.tags', 'Tags')}</Label>
        <Input
          id="template-tags"
          placeholder={t('templates.billingEu', 'billing, eu')}
          aria-describedby="tags-hint"
          value={tags}
          onChange={(e) => setTags(e.target.value)}
        />
        <p id="tags-hint" className="text-xs text-fg-muted">
          {t('templates.separateTagsWithCommas', 'Separate tags with commas.')}
        </p>
      </div>
      {error ? (
        <Alert variant="danger">
          {error instanceof ApiError
            ? error.message
            : t('templates.somethingWentWrong', 'Something went wrong.')}
        </Alert>
      ) : null}
      <DialogFooter>
        <Button type="submit" disabled={pending}>
          {submitLabel}
        </Button>
      </DialogFooter>
    </form>
  );
}

function NewTemplateDialog({ workspaceId, folder }: { workspaceId: string; folder: string }) {
  const [open, setOpen] = useState(false);
  /** `''` for a blank page. */
  const [starter, setStarter] = useState('');
  const [nameHint, setNameHint] = useState('');
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const create = useMutation({
    mutationFn: (input: { name: string; folder: string; tags: string[] }) =>
      templates.create(workspaceId, { ...input, ...(starter && { starter }) }),
    onSuccess: async (created) => {
      await queryClient.invalidateQueries({ queryKey: ['templates', workspaceId] });
      setOpen(false);
      // A starter is ready to change, so it opens in the designer.
      if (starter) {
        await navigate({
          to: '/w/$workspaceId/templates/$templateId/edit',
          params: { workspaceId, templateId: created.id },
        });
        return;
      }
      await navigate({
        to: '/w/$workspaceId/templates/$templateId',
        params: { workspaceId, templateId: created.id },
      });
    },
  });
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setStarter('');
          setNameHint('');
        }
      }}
    >
      <Button onClick={() => setOpen(true)}>
        <Plus /> {t('templates.newTemplate', 'New template')}
      </Button>
      <DialogContent className="max-h-[92dvh] max-w-4xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t('templates.newTemplate', 'New template')}</DialogTitle>
          <DialogDescription>
            {t(
              'templates.startFromABlank',
              'Start from a blank A4 page or from a starter with sample data you can change.',
            )}
          </DialogDescription>
        </DialogHeader>
        <Suspense
          fallback={
            <p className="text-sm text-fg-muted">
              {t('templates.loadingStarters', 'Loading starters…')}
            </p>
          }
        >
          <StarterGallery
            value={starter}
            onChange={(id, name) => {
              setStarter(id);
              setNameHint(name);
            }}
          />
        </Suspense>
        <TemplateForm
          initial={{ name: '', folder, tags: [] }}
          nameHint={nameHint}
          submitLabel={
            starter
              ? t('templates.createAndOpen', 'Create and open')
              : t('templates.create', 'Create')
          }
          pending={create.isPending}
          error={create.error}
          onSubmit={(value) => create.mutate(value)}
        />
      </DialogContent>
    </Dialog>
  );
}

export function EditTemplateDialog({
  workspaceId,
  template,
}: {
  workspaceId: string;
  template: TemplateSummary;
}) {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  const update = useMutation({
    mutationFn: (input: { name: string; folder: string; tags: string[] }) =>
      templates.update(workspaceId, template.id, input),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['templates', workspaceId] });
      setOpen(false);
    },
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button
        variant="ghost"
        size="icon"
        aria-label={t('templates.renameOrMove', 'Rename or move {name}', { name: template.name })}
        onClick={() => setOpen(true)}
      >
        <Pencil />
      </Button>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('templates.edit', 'Edit “{name}”', { name: template.name })}</DialogTitle>
          <DialogDescription>
            {t(
              'templates.renameItMoveIt',
              'Rename it, move it to another folder or change its tags.',
            )}
          </DialogDescription>
        </DialogHeader>
        <TemplateForm
          initial={template}
          submitLabel="Save"
          pending={update.isPending}
          error={update.error}
          onSubmit={(value) => update.mutate(value)}
        />
      </DialogContent>
    </Dialog>
  );
}

/** How this browser shows the list: cards unless rows were chosen. */
const VIEW_KEY = 'pageloom.templates';

function useView() {
  const [rows, setRows] = useState(() => {
    try {
      return localStorage.getItem(VIEW_KEY) === 'rows';
    } catch {
      return false;
    }
  });
  const toggle = () => {
    try {
      localStorage.setItem(VIEW_KEY, rows ? 'cards' : 'rows');
    } catch {
      // Chosen again next time.
    }
    setRows(!rows);
  };
  return { rows, toggle };
}

type Filters = { q?: string; folder?: string; tag?: string };

/** The filters without empty ones, so the address stays short. */
function clean(filters: Record<string, string | undefined>): Filters {
  const out: Filters = {};
  for (const key of ['q', 'folder', 'tag'] as const) {
    const value = filters[key];
    if (value) out[key] = value;
  }
  return out;
}

export function TemplatesPage() {
  const { workspaceId } = useParams({ from: '/w/$workspaceId' });
  const search = useSearch({ from: '/w/$workspaceId/templates' });
  const navigate = useNavigate({ from: '/w/$workspaceId/templates' });
  const { rows, toggle } = useView();
  const [text, setText] = useState(search.q ?? '');
  // Search as the person types, a moment after they stop.
  useEffect(() => {
    const timer = setTimeout(() => {
      if ((search.q ?? '') !== text)
        navigate({ search: (prev) => clean({ ...prev, q: text }), replace: true });
    }, 250);
    return () => clearTimeout(timer);
  }, [text, search.q, navigate]);

  const all = useQuery({
    queryKey: ['templates', workspaceId],
    queryFn: () => templates.list(workspaceId),
  });
  const filtered = useQuery({
    queryKey: ['templates', workspaceId, search],
    queryFn: () => templates.list(workspaceId, search),
    placeholderData: (previous) => previous,
  });
  const folders = folderTree((all.data ?? []).map((template) => template.folder));
  const tags = [...new Set((all.data ?? []).flatMap((template) => template.tags))].sort();
  const pick = (next: { folder?: string | undefined; tag?: string | undefined }) =>
    navigate({ search: (prev) => clean({ ...prev, ...next }) });

  return (
    <div className="grid h-full grid-cols-[13rem_1fr]">
      <aside
        aria-label={t('templates.foldersAndTags', 'Folders and tags')}
        className="border-e bg-surface p-3"
      >
        <h2 className="mb-1 px-2 text-xs font-semibold text-fg-muted uppercase">
          {t('templates.folders', 'Folders')}
        </h2>
        <ul className="grid gap-0.5">
          <li>
            <button
              type="button"
              aria-current={search.folder === undefined ? 'true' : undefined}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-start transition-colors duration-(--pl-duration-fast) hover:bg-surface-muted aria-[current]:bg-primary/10 aria-[current]:font-medium aria-[current]:text-primary"
              onClick={() => pick({ folder: undefined })}
            >
              <FolderOpen className="size-4" aria-hidden />{' '}
              {t('templates.allTemplates', 'All templates')}
            </button>
          </li>
          {folders.map((folder) => {
            const depth = folder.split('/').length - 1;
            return (
              <li key={folder}>
                <button
                  type="button"
                  aria-current={search.folder === folder ? 'true' : undefined}
                  className="flex w-full items-center gap-2 truncate rounded-md py-1.5 pe-2 text-start transition-colors duration-(--pl-duration-fast) hover:bg-surface-muted aria-[current]:bg-primary/10 aria-[current]:font-medium aria-[current]:text-primary"
                  style={{ paddingInlineStart: `${0.5 + depth}rem` }}
                  onClick={() => pick({ folder })}
                >
                  <Folder className="size-4 shrink-0" aria-hidden />
                  <span className="truncate">{folder.split('/').at(-1)}</span>
                </button>
              </li>
            );
          })}
        </ul>
        {tags.length > 0 && (
          <>
            <h2 className="mt-4 mb-1 px-2 text-xs font-semibold text-fg-muted uppercase">
              {t('templates.tags', 'Tags')}
            </h2>
            <div className="flex flex-wrap gap-1 px-2">
              {tags.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  aria-pressed={search.tag === tag}
                  className="rounded-full border px-2 py-0.5 text-xs transition-colors duration-(--pl-duration-fast) hover:bg-surface-muted aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-fg"
                  onClick={() => pick({ tag: search.tag === tag ? undefined : tag })}
                >
                  {tag}
                </button>
              ))}
            </div>
          </>
        )}
      </aside>
      <section className="grid content-start gap-4 p-6" aria-labelledby="templates-title">
        <div className="flex items-center gap-3">
          <h1 id="templates-title" className="text-2xl font-semibold">
            {search.folder
              ? search.folder.split('/').join(' / ')
              : t('templates.templates', 'Templates')}
          </h1>
          <span className="ms-auto" />
          <div className="relative w-64">
            <Search
              aria-hidden
              className="pointer-events-none absolute top-1/2 start-2 size-4 -translate-y-1/2 text-fg-muted"
            />
            <Input
              aria-label={t('templates.searchTemplatesByName', 'Search templates by name')}
              placeholder={t('templates.searchByName', 'Search by name')}
              className="ps-8"
              value={text}
              onChange={(event) => setText(event.target.value)}
            />
          </div>
          <Button
            variant="outline"
            size="icon"
            aria-label={
              rows
                ? t('templates.showCards', 'Show as cards')
                : t('templates.showRows', 'Show as a list')
            }
            title={
              rows
                ? t('templates.showCards', 'Show as cards')
                : t('templates.showRows', 'Show as a list')
            }
            onClick={toggle}
          >
            {rows ? <LayoutGrid /> : <Rows3 />}
          </Button>
          <Button asChild variant="outline">
            <Link to="/w/$workspaceId/templates/import" params={{ workspaceId }}>
              <FileUp /> {t('templates.import', 'Import')}
            </Link>
          </Button>
          <NewTemplateDialog workspaceId={workspaceId} folder={search.folder ?? ''} />
        </div>
        {all.data && (
          <Suspense fallback={null}>
            <Onboarding workspaceId={workspaceId} templates={all.data} />
          </Suspense>
        )}
        {filtered.isError ? (
          <Alert variant="danger">
            {t('templates.loadFailed', 'The templates could not be loaded: {message}', {
              message: (filtered.error as Error).message,
            })}
          </Alert>
        ) : filtered.data && filtered.data.length === 0 ? (
          <div className="rounded-lg border border-dashed p-10 text-center text-fg-muted">
            {search.q || search.folder || search.tag
              ? t('templates.noTemplateMatches', 'No template matches.')
              : t('templates.noTemplatesYetCreate', 'No templates yet. Create the first one.')}
          </div>
        ) : (
          <Suspense fallback={null}>
            <TemplateList
              workspaceId={workspaceId}
              list={filtered.data ?? []}
              rows={rows}
              busy={filtered.isFetching}
              actions={(template) => (
                <EditTemplateDialog workspaceId={workspaceId} template={template} />
              )}
            />
          </Suspense>
        )}
      </section>
    </div>
  );
}

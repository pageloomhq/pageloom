// Suggested changes (build item 5.9b, adr/0184). Viewers always suggest; editors may choose to. A
// suggestion is the whole draft as changed here, made from the draft revision it was loaded at. Those
// who may write content see what it changes, block by block, and accept or reject it.
import type { TemplateDocument } from '@pageloom/core';
import { Badge, Button } from '@pageloom/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, X } from 'lucide-react';
import { useState } from 'react';
import { t } from '../i18n';
import { ApiError, type Suggestion, type SuggestionChange, templates } from '../lib/api';
import { sessionQuery, workspacesQuery } from '../lib/queries';
import { useEditor } from './store';
import { typeLabel } from './tree';

const suggestionsKey = (workspaceId: string, templateId: string) => [
  'suggestions',
  workspaceId,
  templateId,
];

/** Puts the server's draft back in the editor, dropping changes kept here. */
async function reload(workspaceId: string, templateId: string) {
  const detail = await templates.get(workspaceId, templateId);
  useEditor.getState().load(detail.draft as TemplateDocument, detail.draftRevision);
}

function problemOf(error: unknown): string {
  if (error instanceof ApiError && error.code === 'SUGGESTION_STALE') {
    return t(
      'ed.suggest.stale',
      'The template was saved since these changes started, so they cannot be suggested or accepted. Start again from the latest draft.',
    );
  }
  if (error instanceof ApiError && error.code === 'NO_CHANGES') {
    return t('ed.suggest.noChanges', 'There is nothing to suggest yet.');
  }
  return (error as Error).message;
}

export function SuggestionsSection({
  workspaceId,
  templateId,
}: {
  workspaceId: string;
  templateId: string;
}) {
  const client = useQueryClient();
  const key = suggestionsKey(workspaceId, templateId);
  const list = useQuery({
    queryKey: key,
    queryFn: () => templates.suggestions(workspaceId, templateId),
  });
  const me = useQuery(sessionQuery).data?.user.id;
  const role = useQuery(workspacesQuery).data?.find((w) => w.id === workspaceId)?.role;
  const writer = role === 'owner' || role === 'admin' || role === 'editor';
  const suggesting = useEditor((state) => state.suggesting);
  const changed = useEditor((state) => state.version !== state.savedVersion);
  const [summary, setSummary] = useState('');
  const [showClosed, setShowClosed] = useState(false);
  const refresh = () => client.invalidateQueries({ queryKey: key });

  const send = useMutation({
    mutationFn: () => {
      const { template, revision } = useEditor.getState();
      return templates.suggest(workspaceId, templateId, {
        template,
        baseRevision: revision,
        summary: summary.trim(),
      });
    },
    onSuccess: async () => {
      setSummary('');
      await reload(workspaceId, templateId);
      refresh();
    },
  });

  const all = list.data ?? [];
  const shown = all.filter((s) => showClosed || s.status === 'open');
  const closed = all.length - all.filter((s) => s.status === 'open').length;

  return (
    <section
      aria-label={t('ed.suggest.suggestions', 'Suggestions')}
      className="grid gap-2 border-b p-3"
    >
      <h3 className="text-sm font-medium">{t('ed.suggest.suggestions', 'Suggestions')}</h3>
      {writer ? (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={suggesting}
            onChange={(event) => useEditor.getState().setSuggesting(event.target.checked)}
          />
          {t('ed.suggest.suggestInstead', 'Suggest changes instead of saving them')}
        </label>
      ) : (
        <p className="text-sm text-fg-muted">
          {t(
            'ed.suggest.viewerNote',
            'Your changes are kept here until you send them as a suggestion.',
          )}
        </p>
      )}
      {suggesting && changed && (
        <form
          className="grid gap-1.5"
          onSubmit={(event) => {
            event.preventDefault();
            if (summary.trim()) send.mutate();
          }}
        >
          <input
            aria-label={t('ed.suggest.whatChanges', 'What your suggestion changes')}
            placeholder={t('ed.suggest.whatChanges', 'What your suggestion changes')}
            className="h-8 rounded-md border bg-surface px-2 text-sm"
            maxLength={500}
            value={summary}
            onChange={(event) => setSummary(event.target.value)}
          />
          <div className="flex justify-between gap-1">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => void reload(workspaceId, templateId)}
            >
              {t('ed.suggest.discard', 'Discard my changes')}
            </Button>
            <Button type="submit" size="sm" disabled={!summary.trim() || send.isPending}>
              {t('ed.suggest.send', 'Send suggestion')}
            </Button>
          </div>
          {send.isError && <p className="text-sm text-danger">{problemOf(send.error)}</p>}
        </form>
      )}
      {list.isSuccess && shown.length === 0 && (
        <p className="text-sm text-fg-muted">{t('ed.suggest.none', 'No open suggestions.')}</p>
      )}
      <ol className="grid gap-2" data-testid="suggestions">
        {shown.map((suggestion) => (
          <Item
            key={suggestion.id}
            suggestion={suggestion}
            mine={suggestion.authorId === me}
            writer={writer}
            workspaceId={workspaceId}
            templateId={templateId}
            onChange={refresh}
          />
        ))}
      </ol>
      {closed > 0 && (
        <Button variant="ghost" size="sm" onClick={() => setShowClosed(!showClosed)}>
          {showClosed
            ? t('ed.suggest.hideClosed', 'Hide decided')
            : t('ed.suggest.showClosed', 'Show decided ({count})', { count: closed })}
        </Button>
      )}
    </section>
  );
}

function statusText(status: Suggestion['status']): string {
  if (status === 'accepted') return t('ed.suggest.accepted', 'Accepted');
  if (status === 'rejected') return t('ed.suggest.rejected', 'Rejected');
  if (status === 'withdrawn') return t('ed.suggest.withdrawn', 'Withdrawn');
  return t('ed.suggest.open', 'Open');
}

function Item({
  suggestion,
  mine,
  writer,
  workspaceId,
  templateId,
  onChange,
}: {
  suggestion: Suggestion;
  mine: boolean;
  writer: boolean;
  workspaceId: string;
  templateId: string;
  onChange: () => void;
}) {
  const [open, setOpen] = useState(false);
  const detail = useQuery({
    queryKey: ['suggestion', workspaceId, suggestion.id],
    queryFn: () => templates.suggestion(workspaceId, suggestion.id),
    enabled: open,
  });
  const decide = useMutation({
    mutationFn: (decision: 'accept' | 'reject' | 'withdraw') =>
      decision === 'withdraw'
        ? templates.withdrawSuggestion(workspaceId, suggestion.id)
        : templates.decideSuggestion(workspaceId, suggestion.id, decision),
    onSuccess: async (_, decision) => {
      if (decision === 'accept') await reload(workspaceId, templateId);
      onChange();
    },
  });
  const isOpen = suggestion.status === 'open';

  return (
    <li className="grid gap-1.5 rounded-md border p-2 text-sm">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="break-words font-medium">{suggestion.summary}</p>
          <p className="text-xs text-fg-muted">
            {suggestion.authorName ?? t('ed.comments.someone', 'Someone')}
          </p>
        </div>
        <div className="flex shrink-0 gap-1">
          {suggestion.stale && (
            <Badge variant="outline">{t('ed.suggest.outOfDate', 'Out of date')}</Badge>
          )}
          {!isOpen && <Badge variant="outline">{statusText(suggestion.status)}</Badge>}
        </div>
      </div>
      <Button size="sm" variant="ghost" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open
          ? t('ed.suggest.hideChanges', 'Hide changes')
          : t('ed.suggest.showChanges', 'Show changes')}
      </Button>
      {open && detail.data && <Changes changes={detail.data.changes} />}
      {isOpen && (
        <div className="flex flex-wrap justify-end gap-1">
          {mine && (
            <Button size="sm" variant="ghost" onClick={() => decide.mutate('withdraw')}>
              {t('ed.suggest.withdraw', 'Withdraw')}
            </Button>
          )}
          {writer && (
            <>
              <Button
                size="sm"
                variant="outline"
                disabled={decide.isPending}
                onClick={() => decide.mutate('reject')}
              >
                <X aria-hidden /> {t('ed.suggest.reject', 'Reject')}
              </Button>
              <Button
                size="sm"
                disabled={decide.isPending || suggestion.stale}
                onClick={() => decide.mutate('accept')}
              >
                <Check aria-hidden /> {t('ed.suggest.accept', 'Accept')}
              </Button>
            </>
          )}
        </div>
      )}
      {decide.isError && <p className="text-sm text-danger">{problemOf(decide.error)}</p>}
    </li>
  );
}

function changeLabel(change: SuggestionChange): string {
  if (change.kind === 'settings') {
    return t('ed.suggest.settingsChanged', 'Settings changed: {area}', {
      area: change.area ?? '',
    });
  }
  const type = typeLabel(change.t ?? '');
  if (change.kind === 'added') return t('ed.suggest.added', 'Added {type}', { type });
  if (change.kind === 'removed') return t('ed.suggest.removed', 'Removed {type}', { type });
  if (change.kind === 'moved') return t('ed.suggest.moved', 'Moved {type}', { type });
  return t('ed.suggest.changed', 'Changed {type}', { type });
}

function Changes({ changes }: { changes: SuggestionChange[] }) {
  if (changes.length === 0) {
    return (
      <p className="text-fg-muted">
        {t('ed.suggest.nothingNow', 'Nothing differs from the draft now.')}
      </p>
    );
  }
  return (
    <ul className="grid gap-1" data-testid="suggestion-changes">
      {changes.map((change, index) => (
        <li
          // biome-ignore lint/suspicious/noArrayIndexKey: the list is fixed for this answer.
          key={index}
          className="grid gap-0.5"
        >
          <button
            type="button"
            className="text-start text-xs font-medium underline-offset-2 hover:underline disabled:no-underline"
            disabled={!change.blockId || change.kind === 'removed'}
            onClick={() => change.blockId && useEditor.getState().select(change.blockId)}
          >
            {changeLabel(change)}
          </button>
          {change.before !== undefined && change.before !== '' && (
            <del className="break-words text-danger">{change.before}</del>
          )}
          {change.after !== undefined && change.after !== '' && (
            <ins className="break-words text-success no-underline">{change.after}</ins>
          )}
        </li>
      ))}
    </ul>
  );
}

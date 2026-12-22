// The comments tab (build item 5.9a, adr/0183): threads on the template, a block or a range of its
// text. Any member comments; only the author edits or deletes; a thread's author or an editor
// resolves it. Picking a thread selects its block.
import { Button, cn } from '@pageloom/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CircleCheck, MessageSquare, PencilLine, RotateCcw, Trash2 } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { t } from '../i18n';
import { type NewComment, type TemplateComment, templates } from '../lib/api';
import { dateTime, timeAgo } from '../lib/format';
import { sessionQuery, workspacesQuery } from '../lib/queries';
import { useEditor } from './store';
import { SuggestionsSection } from './suggestions-panel';
import { selectedText } from './typing';

const MOST_TEXT = 4000;

const commentsKey = (workspaceId: string, templateId: string) => [
  'comments',
  workspaceId,
  templateId,
];

/** What a new thread hangs on: the text selection inside one block, else the selected block. */
function anchor(): Omit<NewComment, 'body'> {
  const { text, selection } = useEditor.getState();
  if (text && text.anchor.block === text.focus.block && text.anchor.offset !== text.focus.offset) {
    const start = Math.min(text.anchor.offset, text.focus.offset);
    const end = Math.max(text.anchor.offset, text.focus.offset);
    const quote = selectedText().slice(0, 500);
    return { blockId: text.anchor.block, start, end, ...(quote && { quote }) };
  }
  return selection ? { blockId: selection } : {};
}

export function CommentsPanel({
  workspaceId,
  templateId,
}: {
  workspaceId: string;
  templateId: string;
}) {
  const client = useQueryClient();
  const key = commentsKey(workspaceId, templateId);
  const list = useQuery({
    queryKey: key,
    queryFn: () => templates.comments(workspaceId, templateId),
  });
  const me = useQuery(sessionQuery).data?.user.id;
  const role = useQuery(workspacesQuery).data?.find((w) => w.id === workspaceId)?.role;
  const editor = role === 'owner' || role === 'admin' || role === 'editor';
  const [text, setText] = useState('');
  const [showResolved, setShowResolved] = useState(false);
  const refresh = () => client.invalidateQueries({ queryKey: key });

  const add = useMutation({
    mutationFn: (body: NewComment) => templates.comment(workspaceId, templateId, body),
    onSuccess: refresh,
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const body = text.trim();
    if (!body) return;
    add.mutate({ body, ...anchor() }, { onSuccess: () => setText('') });
  };

  const comments = list.data ?? [];
  const threads = comments.filter((c) => c.threadId === null);
  const shown = threads.filter((c) => showResolved || !c.resolvedAt);
  const resolvedCount = threads.filter((c) => c.resolvedAt).length;

  return (
    <>
      <SuggestionsSection workspaceId={workspaceId} templateId={templateId} />
      <section
        aria-label={t('ed.comments.comments', 'Comments')}
        className="grid grid-cols-1 gap-3 p-3"
      >
        <h3 className="font-semibold">{t('ed.comments.comments', 'Comments')}</h3>
        <form onSubmit={submit} className="grid gap-1.5">
          <textarea
            aria-label={t('ed.comments.newComment', 'New comment')}
            placeholder={t(
              'ed.comments.commentOnTheSelection',
              'Comment on the selected text or block',
            )}
            className="h-16 w-full resize-y rounded-md border bg-surface p-2 text-sm"
            maxLength={MOST_TEXT}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
          <div className="flex justify-end">
            <Button type="submit" size="sm" disabled={!text.trim() || add.isPending}>
              <MessageSquare aria-hidden /> {t('ed.comments.comment', 'Comment')}
            </Button>
          </div>
          {add.isError && <p className="text-sm text-danger">{(add.error as Error).message}</p>}
        </form>
        {list.isPending && (
          <p className="text-sm text-fg-muted">{t('ed.comments.loading', 'Loading comments…')}</p>
        )}
        {list.isSuccess && shown.length === 0 && (
          <p className="text-sm text-fg-muted">
            {t('ed.comments.noComments', 'No open comments.')}
          </p>
        )}
        <ol className="grid grid-cols-1 gap-3" data-testid="comment-threads">
          {shown.map((thread) => (
            <Thread
              key={thread.id}
              thread={thread}
              replies={comments.filter((c) => c.threadId === thread.id)}
              me={me}
              editor={editor}
              workspaceId={workspaceId}
              templateId={templateId}
              onChange={refresh}
            />
          ))}
        </ol>
        {resolvedCount > 0 && (
          <Button variant="ghost" size="sm" onClick={() => setShowResolved(!showResolved)}>
            {showResolved
              ? t('ed.comments.hideResolved', 'Hide resolved')
              : t('ed.comments.showResolved', 'Show resolved ({count})', { count: resolvedCount })}
          </Button>
        )}
      </section>
    </>
  );
}

function Thread({
  thread,
  replies,
  me,
  editor,
  workspaceId,
  templateId,
  onChange,
}: {
  thread: TemplateComment;
  replies: TemplateComment[];
  me: string | undefined;
  editor: boolean;
  workspaceId: string;
  templateId: string;
  onChange: () => void;
}) {
  const [reply, setReply] = useState('');
  const resolve = useMutation({
    mutationFn: (resolved: boolean) => templates.resolveComment(workspaceId, thread.id, resolved),
    onSuccess: onChange,
  });
  const answer = useMutation({
    mutationFn: (body: string) =>
      templates.comment(workspaceId, templateId, { body, threadId: thread.id }),
    onSuccess: () => {
      setReply('');
      onChange();
    },
  });
  const canResolve = editor || thread.authorId === me;

  return (
    <li
      className={cn(
        'grid grid-cols-1 gap-2 rounded-lg border bg-surface p-3 text-sm shadow-sm',
        thread.resolvedAt && 'opacity-70',
      )}
    >
      {thread.blockId && (
        <button
          type="button"
          className="truncate border-s-2 border-primary/40 ps-2 text-start text-xs text-fg-muted underline-offset-2 hover:underline"
          onClick={() => useEditor.getState().select(thread.blockId)}
        >
          {thread.quote
            ? `“${thread.quote}”`
            : t('ed.comments.onBlock', 'On block {id}', { id: thread.blockId })}
        </button>
      )}
      <Entry comment={thread} me={me} workspaceId={workspaceId} onChange={onChange} />
      {replies.map((r) => (
        <div key={r.id} className="ms-3 border-s ps-2">
          <Entry comment={r} me={me} workspaceId={workspaceId} onChange={onChange} />
        </div>
      ))}
      {!thread.resolvedAt && (
        <form
          className="flex items-center gap-1"
          onSubmit={(event) => {
            event.preventDefault();
            if (reply.trim()) answer.mutate(reply.trim());
          }}
        >
          <input
            aria-label={t('ed.comments.reply', 'Reply')}
            placeholder={t('ed.comments.reply', 'Reply')}
            className="h-8 min-w-0 flex-1 rounded-full border bg-surface px-3 text-sm"
            maxLength={MOST_TEXT}
            value={reply}
            onChange={(event) => setReply(event.target.value)}
          />
          <Button type="submit" size="sm" variant="outline" disabled={!reply.trim()}>
            {t('ed.comments.send', 'Send')}
          </Button>
          {canResolve && (
            <Button
              variant="ghost"
              size="icon"
              className="size-7 rounded-full"
              aria-label={t('ed.comments.resolve', 'Resolve')}
              title={t('ed.comments.resolve', 'Resolve')}
              disabled={resolve.isPending}
              onClick={() => resolve.mutate(true)}
            >
              <CircleCheck />
            </Button>
          )}
        </form>
      )}
      {canResolve && thread.resolvedAt && (
        <div className="flex justify-end">
          <Button
            size="sm"
            variant="ghost"
            disabled={resolve.isPending}
            onClick={() => resolve.mutate(false)}
          >
            <RotateCcw aria-hidden /> {t('ed.comments.reopen', 'Reopen')}
          </Button>
        </div>
      )}
    </li>
  );
}

function Entry({
  comment,
  me,
  workspaceId,
  onChange,
}: {
  comment: TemplateComment;
  me: string | undefined;
  workspaceId: string;
  onChange: () => void;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (body: string) => templates.editComment(workspaceId, comment.id, body),
    onSuccess: () => {
      setEditing(null);
      onChange();
    },
  });
  const remove = useMutation({
    mutationFn: () => templates.deleteComment(workspaceId, comment.id),
    onSuccess: onChange,
  });
  const mine = comment.authorId === me && !comment.deletedAt;
  const author = comment.authorName ?? t('ed.comments.someone', 'Someone');

  if (comment.deletedAt) {
    return <p className="text-fg-muted italic">{t('ed.comments.deleted', 'Comment deleted')}</p>;
  }
  return (
    <div className="grid gap-1.5">
      <div className="flex items-center gap-2">
        <span
          aria-hidden
          className="grid size-8 shrink-0 place-items-center rounded-full bg-primary/10 text-sm font-semibold text-primary"
        >
          {author.slice(0, 1).toUpperCase()}
        </span>
        <div className="min-w-0">
          <p className="truncate font-semibold leading-tight">{author}</p>
          <p className="text-xs text-fg-muted">
            <time dateTime={comment.createdAt} title={dateTime(comment.createdAt)}>
              {timeAgo(comment.createdAt)}
            </time>
            {comment.editedAt && ` · ${t('ed.comments.edited', 'edited')}`}
          </p>
        </div>
        {mine && editing === null && (
          <div className="ms-auto flex">
            <Button
              size="icon"
              variant="ghost"
              className="size-7 rounded-full"
              aria-label={t('ed.comments.edit', 'Edit')}
              title={t('ed.comments.edit', 'Edit')}
              onClick={() => setEditing(comment.body)}
            >
              <PencilLine />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              className="size-7 rounded-full text-danger"
              aria-label={t('ed.comments.deleteComment', 'Delete comment')}
              title={t('ed.comments.deleteComment', 'Delete comment')}
              disabled={remove.isPending}
              onClick={() => remove.mutate()}
            >
              <Trash2 />
            </Button>
          </div>
        )}
      </div>
      {editing === null ? (
        <p className="whitespace-pre-wrap break-words">{comment.body}</p>
      ) : (
        <form
          className="grid gap-1"
          onSubmit={(event) => {
            event.preventDefault();
            if (editing.trim()) save.mutate(editing.trim());
          }}
        >
          <textarea
            aria-label={t('ed.comments.editComment', 'Edit comment')}
            className="h-16 w-full rounded-md border bg-surface p-2 text-sm"
            maxLength={MOST_TEXT}
            value={editing}
            onChange={(event) => setEditing(event.target.value)}
          />
          <div className="flex justify-end gap-1">
            <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(null)}>
              {t('ed.comments.cancel', 'Cancel')}
            </Button>
            <Button type="submit" size="sm" disabled={!editing.trim() || save.isPending}>
              {t('ed.comments.save', 'Save')}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}

export default CommentsPanel;

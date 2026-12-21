// Publishing approvals on the template page (build item 5.10a, adr/0185): the rule (owners and
// admins), asking for review of the draft as it is, and approving or rejecting requests.
import { Badge, Button, Label, NativeSelect } from '@pageloom/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, X } from 'lucide-react';
import { useId, useState } from 'react';
import { t } from '../i18n';
import { ApiError, approvals, type PublishRequest, workspaces } from '../lib/api';
import { timeAgo } from '../lib/format';
import { sessionQuery, workspacesQuery } from '../lib/queries';

const failure = (error: unknown) =>
  error instanceof ApiError
    ? error.message
    : t('template.somethingWentWrong', 'Something went wrong.');

function statusText(request: PublishRequest): string {
  if (request.stale) return t('approvals.outOfDate', 'Out of date');
  switch (request.status) {
    case 'approved':
      return t('approvals.approved', 'Approved');
    case 'rejected':
      return t('approvals.rejected', 'Rejected');
    case 'withdrawn':
      return t('approvals.withdrawn', 'Withdrawn');
    case 'published':
      return t('approvals.publishedAs', 'Published as version {number}', {
        number: request.version ?? 0,
      });
    default:
      return t('approvals.waiting', 'Waiting for review');
  }
}

export function Approvals({
  workspaceId,
  templateId,
}: {
  workspaceId: string;
  templateId: string;
}) {
  const client = useQueryClient();
  const ruleKey = ['approval-rule', workspaceId, templateId];
  const requestsKey = ['publish-requests', workspaceId, templateId];
  const rule = useQuery({
    queryKey: ruleKey,
    queryFn: () => approvals.rule(workspaceId, templateId),
  });
  const requests = useQuery({
    queryKey: requestsKey,
    queryFn: () => approvals.requests(workspaceId, templateId),
  });
  const role = useQuery(workspacesQuery).data?.find((w) => w.id === workspaceId)?.role;
  const admin = role === 'owner' || role === 'admin';
  const writer = admin || role === 'editor';
  const [note, setNote] = useState('');
  const [editing, setEditing] = useState(false);
  const refresh = () => {
    void client.invalidateQueries({ queryKey: requestsKey });
    void client.invalidateQueries({ queryKey: ['templates', workspaceId] });
  };
  const ask = useMutation({
    mutationFn: () => approvals.request(workspaceId, templateId, note.trim()),
    onSuccess: () => {
      setNote('');
      refresh();
    },
  });

  const required = rule.data?.required ?? 0;
  const list = requests.data ?? [];
  if (!admin && required === 0 && list.length === 0) return null;

  return (
    <section aria-labelledby="approvals" className="grid gap-3">
      <h2 id="approvals" className="text-lg font-semibold">
        {t('approvals.approvals', 'Approvals')}
      </h2>
      <p className="text-sm text-fg-muted">
        {required === 0
          ? t('approvals.off', 'Publishing needs no approval.')
          : t(
              'approvals.needs',
              'Publishing needs {count, plural, one {# approval} other {# approvals}}.',
              {
                count: required,
              },
            )}
      </p>
      {admin && !editing && (
        <Button
          variant="outline"
          size="sm"
          className="justify-self-start"
          onClick={() => setEditing(true)}
        >
          {t('approvals.change', 'Change approvals')}
        </Button>
      )}
      {admin && editing && rule.data && (
        <RuleForm
          workspaceId={workspaceId}
          templateId={templateId}
          initial={rule.data}
          onDone={() => {
            setEditing(false);
            void client.invalidateQueries({ queryKey: ruleKey });
            refresh();
          }}
        />
      )}
      {required > 0 && writer && (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            ask.mutate();
          }}
        >
          <input
            aria-label={t('approvals.noteForReviewers', 'Note for the reviewers')}
            placeholder={t('approvals.noteForReviewers', 'Note for the reviewers')}
            className="h-9 min-w-0 flex-1 rounded-md border bg-surface px-2 text-sm"
            maxLength={500}
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
          <Button type="submit" disabled={ask.isPending}>
            {t('approvals.askForReview', 'Ask for review of the draft')}
          </Button>
        </form>
      )}
      {ask.isError && <p className="text-sm text-danger">{failure(ask.error)}</p>}
      {list.length > 0 && (
        <ol className="grid gap-2" data-testid="publish-requests">
          {list.map((request) => (
            <RequestItem
              key={request.id}
              request={request}
              workspaceId={workspaceId}
              onChange={refresh}
            />
          ))}
        </ol>
      )}
    </section>
  );
}

function RuleForm({
  workspaceId,
  templateId,
  initial,
  onDone,
}: {
  workspaceId: string;
  templateId: string;
  initial: { required: number; approvers: string[] };
  onDone: () => void;
}) {
  const members = useQuery({
    queryKey: ['members', workspaceId],
    queryFn: () => workspaces.members(workspaceId),
  });
  const [required, setRequired] = useState(initial.required);
  const [approvers, setApprovers] = useState(new Set(initial.approvers));
  const requiredId = useId();
  const save = useMutation({
    mutationFn: () =>
      approvals.setRule(workspaceId, templateId, { required, approvers: [...approvers] }),
    onSuccess: onDone,
  });
  return (
    <form
      className="grid gap-2 rounded-md border p-3"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate();
      }}
    >
      <div className="grid gap-1">
        <Label htmlFor={requiredId}>{t('approvals.howMany', 'Approvals needed')}</Label>
        <NativeSelect
          id={requiredId}
          value={String(required)}
          onChange={(event) => setRequired(Number(event.target.value))}
        >
          {[0, 1, 2, 3, 4, 5].map((n) => (
            <option key={n} value={n}>
              {n === 0 ? t('approvals.none', 'None') : n}
            </option>
          ))}
        </NativeSelect>
      </div>
      {required > 0 && (
        <fieldset className="grid gap-1">
          <legend className="text-sm font-medium">
            {t('approvals.whoApproves', 'Who may approve (none ticked: anyone who may edit)')}
          </legend>
          {(members.data ?? [])
            // Approving is for roles that edit templates; viewers comment and suggest.
            .filter((member) => member.role !== 'viewer')
            .map((member) => (
              <label key={member.userId} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={approvers.has(member.userId)}
                  onChange={(event) => {
                    const next = new Set(approvers);
                    if (event.target.checked) next.add(member.userId);
                    else next.delete(member.userId);
                    setApprovers(next);
                  }}
                />
                {member.name} <span className="text-fg-muted">({member.role})</span>
              </label>
            ))}
        </fieldset>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onDone}>
          {t('approvals.cancel', 'Cancel')}
        </Button>
        <Button type="submit" disabled={save.isPending}>
          {t('approvals.save', 'Save')}
        </Button>
      </div>
      {save.isError && <p className="text-sm text-danger">{failure(save.error)}</p>}
    </form>
  );
}

function RequestItem({
  request,
  workspaceId,
  onChange,
}: {
  request: PublishRequest;
  workspaceId: string;
  onChange: () => void;
}) {
  const me = useQuery(sessionQuery).data?.user.id;
  const [comment, setComment] = useState('');
  const review = useMutation({
    mutationFn: (decision: 'approve' | 'reject') =>
      approvals.review(workspaceId, request.id, decision, comment.trim()),
    onSuccess: () => {
      setComment('');
      onChange();
    },
  });
  const withdraw = useMutation({
    mutationFn: () => approvals.withdraw(workspaceId, request.id),
    onSuccess: onChange,
  });
  const open = request.status === 'open' && !request.stale;
  const mine = request.requestedBy === me;
  const answered = request.reviews.some((r) => r.reviewerId === me);
  const approvalsGiven = request.reviews.filter((r) => r.decision === 'approve').length;

  return (
    <li className="grid gap-2 rounded-md border p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">
          {t('approvals.revision', 'Draft revision {revision}', { revision: request.revision })}
        </span>
        <Badge variant={request.status === 'approved' && !request.stale ? 'success' : 'outline'}>
          {statusText(request)}
        </Badge>
        <span className="text-fg-muted">
          {t('approvals.askedBy', '{name}, {when}', {
            name: request.requesterName ?? t('ed.comments.someone', 'Someone'),
            when: timeAgo(request.createdAt),
          })}
        </span>
        {request.status === 'open' && (
          <span className="text-fg-muted">
            {t('approvals.progress', '{given} of {required} approvals', {
              given: approvalsGiven,
              required: request.required,
            })}
          </span>
        )}
      </div>
      {request.note && <p className="whitespace-pre-wrap break-words">{request.note}</p>}
      {request.reviews.length > 0 && (
        <ul className="grid gap-1">
          {request.reviews.map((r) => (
            <li key={`${r.reviewerId}-${r.createdAt}`} className="flex gap-2">
              {r.decision === 'approve' ? (
                <Check className="size-4 text-success" aria-hidden />
              ) : (
                <X className="size-4 text-danger" aria-hidden />
              )}
              <span>
                {r.decision === 'approve'
                  ? t('approvals.approvedBy', '{name} approved', { name: r.reviewerName ?? '' })
                  : t('approvals.rejectedBy', '{name} rejected', { name: r.reviewerName ?? '' })}
                {r.comment && `: ${r.comment}`}
              </span>
            </li>
          ))}
        </ul>
      )}
      {open && !mine && !answered && (
        <div className="flex flex-wrap items-center gap-2">
          <input
            aria-label={t('approvals.comment', 'Comment (optional)')}
            placeholder={t('approvals.comment', 'Comment (optional)')}
            className="h-8 min-w-0 flex-1 rounded-md border bg-surface px-2 text-sm"
            maxLength={1000}
            value={comment}
            onChange={(event) => setComment(event.target.value)}
          />
          <Button
            size="sm"
            variant="outline"
            disabled={review.isPending}
            onClick={() => review.mutate('reject')}
          >
            <X aria-hidden /> {t('approvals.reject', 'Reject')}
          </Button>
          <Button size="sm" disabled={review.isPending} onClick={() => review.mutate('approve')}>
            <Check aria-hidden /> {t('approvals.approve', 'Approve')}
          </Button>
        </div>
      )}
      {mine && (request.status === 'open' || request.status === 'approved') && (
        <Button
          size="sm"
          variant="ghost"
          className="justify-self-start"
          disabled={withdraw.isPending}
          onClick={() => withdraw.mutate()}
        >
          {t('approvals.withdraw', 'Withdraw request')}
        </Button>
      )}
      {(review.isError || withdraw.isError) && (
        <p className="text-danger">{failure(review.error ?? withdraw.error)}</p>
      )}
    </li>
  );
}

// Beta invites on the admin page (adr/0234): staff invite addresses, copy a link that was just
// made, send one again or take it back.
import {
  Alert,
  Badge,
  Button,
  Input,
  Label,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@pageloom/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Send } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { t } from '../i18n';
import { ApiError, type BetaInvite, invites, type SentInvite } from '../lib/api';
import { timeAgo } from '../lib/format';
import { parseEmails } from './invite-emails';

const failure = (error: unknown) =>
  error instanceof ApiError
    ? error.message
    : t('admin.somethingWentWrong', 'Something went wrong.');

const statusName = (status: BetaInvite['status']) =>
  ({
    pending: t('invites.pending', 'Waiting'),
    accepted: t('invites.accepted', 'Joined'),
    expired: t('invites.expired', 'Expired'),
    revoked: t('invites.revoked', 'Taken back'),
  })[status];

/** Links shown once, right after they are made. */
function NewLinks({ sent }: { sent: readonly SentInvite[] }) {
  const [copied, setCopied] = useState<string | null>(null);
  return (
    <ul className="grid gap-1 text-sm" data-testid="invite-links">
      {sent.map(({ invite, link, mailed }) => (
        <li key={link} className="flex flex-wrap items-center gap-2">
          <span>
            {mailed
              ? t('invites.sentTo', 'Sent to {email}.', { email: invite.email })
              : t('invites.notMailed', 'The mail to {email} was not accepted. Pass on the link.', {
                  email: invite.email,
                })}
          </span>
          <Button
            size="sm"
            variant="outline"
            {...(copied !== link && {
              'aria-label': t('invites.copyLinkFor', 'Copy link for {email}', {
                email: invite.email,
              }),
            })}
            onClick={async () => {
              await navigator.clipboard.writeText(link);
              setCopied(link);
            }}
          >
            <Copy />{' '}
            {copied === link ? t('invites.copied', 'Copied') : t('invites.copyLink', 'Copy link')}
          </Button>
        </li>
      ))}
    </ul>
  );
}

export function BetaInvites() {
  const queryClient = useQueryClient();
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const [sent, setSent] = useState<SentInvite[]>([]);
  const list = useQuery({ queryKey: ['admin', 'invites'], queryFn: invites.list });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['admin', 'invites'] });
  const emails = parseEmails(text);
  const create = useMutation({
    mutationFn: () => invites.create(emails, note.trim()),
    onSuccess: (made) => {
      setSent(made.sent);
      setText('');
      setNote('');
      return refresh();
    },
  });
  const resend = useMutation({
    mutationFn: invites.resend,
    onSuccess: (made) => {
      setSent([made]);
      return refresh();
    },
  });
  const revoke = useMutation({ mutationFn: invites.revoke, onSuccess: refresh });
  const busy = resend.isPending || revoke.isPending;
  const problem = list.error ?? create.error ?? resend.error ?? revoke.error;
  const rows = list.data ?? [];
  const submit = (event: FormEvent) => {
    event.preventDefault();
    create.mutate();
  };
  return (
    <section aria-labelledby="invites" className="grid gap-3" data-testid="beta-invites">
      <h2 id="invites" className="text-lg font-semibold">
        {t('invites.title', 'Beta invites')}
      </h2>
      <form className="grid items-end gap-2 md:grid-cols-[2fr_1fr_auto]" onSubmit={submit}>
        <div className="grid gap-1.5">
          <Label htmlFor="invite-emails">
            {t('invites.emails', 'Emails, separated by commas or lines')}
          </Label>
          <textarea
            id="invite-emails"
            rows={2}
            className="rounded-md border bg-surface p-2 text-sm"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="invite-note">{t('invites.note', 'Note for staff (optional)')}</Label>
          <Input
            id="invite-note"
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>
        <Button
          type="submit"
          disabled={emails.length === 0 || emails.length > 50 || create.isPending}
        >
          <Send className="rtl:-scale-x-100" /> {t('invites.send', 'Send invites')}
        </Button>
      </form>
      {problem && <Alert variant="danger">{failure(problem)}</Alert>}
      {(create.data?.skipped ?? []).map(({ email, reason }) => (
        <p key={email} className="text-sm text-fg-muted">
          {reason === 'has_account'
            ? t('invites.hasAccount', '{email} already has an account.', { email })
            : t('invites.alreadyInvited', '{email} already has an open invite.', { email })}
        </p>
      ))}
      {sent.length > 0 && <NewLinks sent={sent} />}
      {list.isSuccess && rows.length === 0 && (
        <p className="text-sm text-fg-muted">{t('invites.none', 'Nobody is invited yet.')}</p>
      )}
      {rows.length > 0 && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('admin.email', 'Email')}</TableHead>
              <TableHead>{t('admin.status', 'Status')}</TableHead>
              <TableHead>{t('invites.sent', 'Sent')}</TableHead>
              <TableHead>{t('invites.noteColumn', 'Note')}</TableHead>
              <TableHead>
                <span className="sr-only">{t('admin.actions', 'Actions')}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.id}>
                <TableCell>{row.email}</TableCell>
                <TableCell>
                  <Badge variant={row.status === 'accepted' ? 'success' : 'outline'}>
                    {statusName(row.status)}
                  </Badge>
                </TableCell>
                <TableCell>{timeAgo(row.sentAt)}</TableCell>
                <TableCell className="max-w-xs break-words">{row.note}</TableCell>
                <TableCell>
                  {row.status !== 'accepted' && (
                    <span className="flex justify-end gap-1">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        aria-label={t('invites.sendAgainTo', 'Send again to {email}', {
                          email: row.email,
                        })}
                        onClick={() => resend.mutate(row.id)}
                      >
                        {t('invites.sendAgain', 'Send again')}
                      </Button>
                      {row.status === 'pending' && (
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busy}
                          aria-label={t('invites.takeBackFrom', 'Take back the invite of {email}', {
                            email: row.email,
                          })}
                          onClick={() => revoke.mutate(row.id)}
                        >
                          {t('invites.takeBack', 'Take back')}
                        </Button>
                      )}
                    </span>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </section>
  );
}

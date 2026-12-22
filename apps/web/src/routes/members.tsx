// A workspace's people (adr/0237): everyone sees them; owners and admins invite, change roles and
// remove. The api holds the rules, such as keeping the last owner; the page shows what it says.
import {
  Alert,
  Badge,
  Button,
  Input,
  Label,
  NativeSelect,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@pageloom/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createLazyRoute, useNavigate, useParams, useRouteContext } from '@tanstack/react-router';
import { Send } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { t } from '../i18n';
import { ApiError, team, type WorkspaceMember, workspaces } from '../lib/api';
import { workspacesQuery } from '../lib/queries';
import { roleName } from './role-name';

const ROLES = ['viewer', 'editor', 'admin', 'owner'] as const;

const failure = (error: unknown) =>
  error instanceof ApiError
    ? error.message
    : t('admin.somethingWentWrong', 'Something went wrong.');

function RoleOptions({ owner }: { owner: boolean }) {
  // Only an owner makes owners.
  return ROLES.filter((role) => owner || role !== 'owner').map((role) => (
    <option key={role} value={role}>
      {roleName(role)}
    </option>
  ));
}

function MembersPage() {
  const { workspaceId } = useParams({ from: '/w/$workspaceId/members' });
  const { session } = useRouteContext({ from: '/w/$workspaceId' });
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const mine = useQuery(workspacesQuery).data?.find((w) => w.id === workspaceId)?.role;
  const owner = mine === 'owner';
  const manages = owner || mine === 'admin';
  const members = useQuery({
    queryKey: ['members', workspaceId],
    queryFn: () => workspaces.members(workspaceId),
  });
  const invitations = useQuery({
    queryKey: ['members', workspaceId, 'invitations'],
    queryFn: () => team.invitations(workspaceId),
    enabled: manages,
  });
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('editor');
  const [leaving, setLeaving] = useState<string | null>(null);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['members', workspaceId] });
  const invite = useMutation({
    mutationFn: (to: { email: string; role: string; again?: boolean }) =>
      team.invite(workspaceId, to.email, to.role, to.again),
    onSuccess: (_, to) => {
      if (!to.again) setEmail('');
      return refresh();
    },
  });
  const cancel = useMutation({ mutationFn: team.cancel, onSuccess: refresh });
  const change = useMutation({
    mutationFn: (to: { id: string; role: string }) => team.setRole(workspaceId, to.id, to.role),
    onSettled: refresh,
  });
  const remove = useMutation({
    mutationFn: async (member: WorkspaceMember) => {
      if (member.userId !== session.user.id) return team.remove(workspaceId, member.id);
      await team.leave(workspaceId);
      await queryClient.invalidateQueries({ queryKey: ['workspaces'] });
      await navigate({ to: '/' });
    },
    onSettled: () => setLeaving(null),
    onSuccess: refresh,
  });
  const problem =
    members.error ??
    invitations.error ??
    invite.error ??
    cancel.error ??
    change.error ??
    remove.error;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    invite.mutate({ email: email.trim(), role });
  };
  const removal = (member: WorkspaceMember) => {
    const me = member.userId === session.user.id;
    if (!me && (!manages || (member.role === 'owner' && !owner))) return null;
    if (leaving === member.id) {
      return (
        <Button
          size="sm"
          variant="danger"
          disabled={remove.isPending}
          onClick={() => remove.mutate(member)}
        >
          {me
            ? t('members.leaveSure', 'Yes, leave')
            : t('members.removeSure', 'Yes, remove {name}', { name: member.name })}
        </Button>
      );
    }
    return (
      <Button
        size="sm"
        variant="ghost"
        onClick={() => setLeaving(member.id)}
        {...(!me && {
          'aria-label': t('members.removeName', 'Remove {name}', { name: member.name }),
        })}
      >
        {me ? t('members.leave', 'Leave') : t('members.remove', 'Remove')}
      </Button>
    );
  };
  return (
    <div className="mx-auto grid max-w-4xl gap-6 p-6">
      <div>
        <h1 className="text-2xl font-semibold">{t('nav.members', 'Members')}</h1>
        <p className="text-sm text-fg-muted">
          {t(
            'members.roles',
            'Viewers read and comment. Editors change and publish templates. Admins also release to production and manage people. Owners can do everything.',
          )}
        </p>
      </div>
      {problem && <Alert variant="danger">{failure(problem)}</Alert>}
      {manages && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={submit}>
          <div className="grid min-w-64 flex-1 gap-1.5">
            <Label htmlFor="member-email">{t('auth.email', 'Email')}</Label>
            <Input
              id="member-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="member-role">{t('members.role', 'Role')}</Label>
            <NativeSelect
              id="member-role"
              className="w-32"
              value={role}
              onChange={(e) => setRole(e.target.value)}
            >
              <RoleOptions owner={owner} />
            </NativeSelect>
          </div>
          <Button type="submit" disabled={invite.isPending}>
            <Send className="rtl:-scale-x-100" /> {t('members.invite', 'Invite')}
          </Button>
        </form>
      )}
      {invite.isSuccess && (
        <p role="status" className="text-sm">
          {t('members.invited', 'Invitation sent to {email}.', { email: invite.data.email })}
        </p>
      )}
      {(invitations.data ?? []).length > 0 && (
        <section aria-labelledby="invited" className="grid gap-2">
          <h2 id="invited" className="text-lg font-semibold">
            {t('members.waiting', 'Invited')}
          </h2>
          <ul className="grid gap-1" data-testid="invitations">
            {(invitations.data ?? []).map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-2 text-sm">
                <span>{i.email}</span>
                <Badge variant="outline">{roleName(i.role)}</Badge>
                <span className="ms-auto" />
                <Button
                  size="sm"
                  variant="outline"
                  disabled={invite.isPending}
                  aria-label={t('invites.sendAgainTo', 'Send again to {email}', { email: i.email })}
                  onClick={() => invite.mutate({ email: i.email, role: i.role, again: true })}
                >
                  {t('invites.sendAgain', 'Send again')}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={cancel.isPending}
                  aria-label={t('invites.takeBackFrom', 'Take back the invite of {email}', {
                    email: i.email,
                  })}
                  onClick={() => cancel.mutate(i.id)}
                >
                  {t('invites.takeBack', 'Take back')}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t('admin.name', 'Name')}</TableHead>
            <TableHead>{t('admin.email', 'Email')}</TableHead>
            <TableHead>{t('members.role', 'Role')}</TableHead>
            <TableHead>
              <span className="sr-only">{t('admin.actions', 'Actions')}</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {(members.data ?? []).map((member) => (
            <TableRow key={member.id}>
              <TableCell>
                {member.name}{' '}
                {member.userId === session.user.id && <Badge>{t('members.you', 'You')}</Badge>}
              </TableCell>
              <TableCell>{member.email}</TableCell>
              <TableCell>
                {manages &&
                member.userId !== session.user.id &&
                (owner || member.role !== 'owner') ? (
                  <NativeSelect
                    className="w-32"
                    aria-label={t('members.roleOf', 'Role of {name}', { name: member.name })}
                    value={member.role}
                    disabled={change.isPending}
                    onChange={(e) => change.mutate({ id: member.id, role: e.target.value })}
                  >
                    <RoleOptions owner={owner} />
                  </NativeSelect>
                ) : (
                  roleName(member.role)
                )}
              </TableCell>
              <TableCell className="text-end">{removal(member)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

export const Route = createLazyRoute('/w/$workspaceId/members')({ component: MembersPage });

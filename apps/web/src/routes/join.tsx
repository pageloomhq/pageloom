// Joining a workspace from an invitation's mail (adr/0237): the address is confirmed first, because
// the link alone does not prove that its mailbox is yours.
import { Alert, Button } from '@pageloom/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createLazyRoute,
  Link,
  useNavigate,
  useParams,
  useRouteContext,
} from '@tanstack/react-router';
import { t } from '../i18n';
import { ApiError, team } from '../lib/api';
import { AuthFrame, message } from './auth-frame';
import { roleName } from './role-name';

function JoinPage() {
  const { invitationId } = useParams({ from: '/join/$invitationId' });
  const { session } = useRouteContext({ from: '/join/$invitationId' });
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const invitation = useQuery({
    queryKey: ['invitation', invitationId],
    queryFn: () => team.invitation(invitationId),
    retry: false,
  });
  const accept = useMutation({
    mutationFn: () => team.accept(invitationId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['workspaces'] });
      await navigate({
        to: '/w/$workspaceId/templates',
        params: { workspaceId: invitation.data?.organizationId ?? '' },
      });
    },
  });
  const verify = useMutation({
    mutationFn: () => team.sendVerification(session.user.email, window.location.pathname),
  });
  if (invitation.isPending) return null;
  const unproven =
    invitation.error instanceof ApiError &&
    invitation.error.code === 'EMAIL_VERIFICATION_REQUIRED_FOR_INVITATION';
  if (unproven) {
    return (
      <AuthFrame
        title={t('join.confirmTitle', 'Confirm your email first')}
        description={t(
          'join.confirmDescription',
          'We send a link to {email}. Opening it brings you back here.',
          { email: session.user.email },
        )}
      >
        <div className="grid gap-3">
          {verify.isError && <Alert variant="danger">{message(verify.error)}</Alert>}
          {verify.isSuccess && (
            <p role="status" className="text-sm">
              {t('join.sent', 'Sent. Check your mailbox.')}
            </p>
          )}
          <Button onClick={() => verify.mutate()} disabled={verify.isPending}>
            {t('join.sendLink', 'Send the link')}
          </Button>
        </div>
      </AuthFrame>
    );
  }
  if (!invitation.data) {
    return (
      <AuthFrame
        title={t('join.brokenTitle', 'This invitation cannot be opened')}
        description={t(
          'join.brokenDescription',
          'It may be used, cancelled or expired, or meant for another address. You are signed in as {email}.',
          { email: session.user.email },
        )}
      >
        <Link to="/" className="text-sm text-primary underline underline-offset-4">
          {t('admin.goToYourWorkspace', 'Go to your workspace')}
        </Link>
      </AuthFrame>
    );
  }
  const { organizationName, inviterEmail, role } = invitation.data;
  return (
    <AuthFrame
      title={t('join.title', 'Join {workspace}', { workspace: organizationName })}
      description={t('join.description', '{inviter} invites you. Your role: {role}.', {
        inviter: inviterEmail,
        role: roleName(role),
      })}
    >
      <div className="grid gap-3">
        {accept.isError && <Alert variant="danger">{message(accept.error)}</Alert>}
        <Button onClick={() => accept.mutate()} disabled={accept.isPending}>
          {t('join.accept', 'Join the workspace')}
        </Button>
      </div>
    </AuthFrame>
  );
}

export const Route = createLazyRoute('/join/$invitationId')({ component: JoinPage });
